// Fix the two contracts' code and opening prices, and work out the addresses they will have. Run it after a contract
// change and before deploying it: the addresses depend on every byte here, so running it again means a new deployment.
//   cd contracts && forge build && cd .. && node scripts/freeze.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { concat, encodeAbiParameters, getContractAddress, keccak256, parseAbiParameters, parseUnits, toHex, type Address, type Hex } from 'viem';
import { get, quotes } from '../src/api.ts';
import { NATIVE, same } from '../src/chain.ts';

const DEPLOYER = '0x4e59b44847b379578588920cA78FbF26c0B4956C';
const BASKETS = ['ELON', 'MEGACAP', 'COMPUTE', 'BEDROCK'];
const ASSETS = ['HYPE', 'KNTQ', 'MONTRA'];
const LEAST_HYPE = 0.005;

const code = (name: string) => JSON.parse(readFileSync(new URL(`../contracts/out/${name}.sol/${name}.json`, import.meta.url), 'utf8')).bytecode.object as Hex;
const listed = await quotes();
const recommended = (await get<{ quotes: { address: Address; symbol: string; usd: number }[] }>('/quotes?tier=recommended&limit=60')).quotes;
const hype = recommended.find((q) => q.symbol === 'HYPE')!.usd;
const assets = ASSETS.map((s) => (s === 'HYPE' ? { address: NATIVE as Address, usd: hype } : { address: listed.find((q) => q.symbol === s)!.address, usd: listed.find((q) => q.symbol === s)!.usd! }));
const baskets = await Promise.all(BASKETS.map(async (s) => {
  const { address } = recommended.find((q) => q.symbol === s)!;
  const { value } = await get<{ value: { usd: number } }>(`/composites/${address}`);
  return { address, usd: value.usd };
}));
const fixed = (n: number, d: number) => parseUnits(n.toFixed(d) as `${number}`, d);
const leasts = assets.map((a) => fixed((LEAST_HYPE * hype) / a.usd, 18));
// Basket shares per unit of payout, times 1e36. Both sides have 18 decimals.
const rates = assets.flatMap((a) => baskets.map((b) => fixed(a.usd / b.usd, 18) * 10n ** 18n));
const args = encodeAbiParameters(parseAbiParameters('address[], uint256[], address[], uint256[]'), [assets.map((a) => a.address), leasts, baskets.map((b) => b.address), rates]);

const salt = toHex('twain', { size: 32 });
const place = (init: Hex) => ({ address: getContractAddress({ opcode: 'CREATE2', from: DEPLOYER, salt, bytecodeHash: keccak256(init) }), init });
const out = { deployer: DEPLOYER, salt, payer: place(code('Payer')), twain: place(concat([code('Twain'), args])), args, shared: baskets.map((b) => b.address), assets: assets.map((a) => a.address) };
writeFileSync(new URL('../src/deployment.json', import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
console.log('Twain', out.twain.address, 'Payer', out.payer.address);
assets.forEach((a, i) => console.log(ASSETS[i], 'least', leasts[i], baskets.map((_, j) => `${BASKETS[j]} ${Number(rates[i * baskets.length + j]!) / 1e36}`).join(', '), same(a.address, NATIVE) ? '(native)' : ''));
