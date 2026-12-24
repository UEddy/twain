// Proof, on live Elysium state and without spending anything: strike a pair, then split it, and count what came back.
// The striker is an empty address given a pretend HYPE balance for the length of one eth_call.
//   node scripts/prove.ts BLOB CHAMELEON 0.05     one pair
//   node scripts/prove.ts --sweep 40              that many different random pairs from today's 50 busiest coins
import { createPublicClient, decodeFunctionResult, encodeFunctionData, erc20Abi, formatEther, http, parseAbi, parseEther, type Address } from 'viem';
import { FIRST_COIN, compositeAbi, elysium, plan, recipe, same, strikeTx } from '../src/chain.ts';
import { asset, quotes, topCoins, type Coin } from '../src/api.ts';

// Elysium's own public RPC: Montra's does not serve simulated balances.
const client = createPublicClient({ chain: elysium, transport: http('https://rpc.elysium.kinetiq.xyz') });
const user = '0x7c1a000000000000000000000000000000007c1a' as Address;
const rich = [{ address: user, balance: parseEther('1000') }];
const read = (d: `0x${string}`) => decodeFunctionResult({ abi: parseAbi(['function f() view returns (uint256)']), data: d });
const coins = await topCoins(50);
const Q = await quotes();

async function prove(a: Coin, b: Coin, hype: string) {
  const [A, B] = await Promise.all([asset(a.address, a.symbol), asset(b.address, b.symbol)]);
  if (!A || !B) throw new Error('no route data');
  const legs = await plan(recipe(A, B, (z) => Q.find((q) => same(q.address, z))), parseEther(hype), 300n, client);
  const tx = await strikeTx(user, 'Proof', 'PROOF', legs, client, rich);
  // Strike and split in one simulated block, so the split runs on the very coin the strike made.
  const bal = (t: Address) => ({ account: user, to: t, data: encodeFunctionData({ abi: erc20Abi, functionName: 'balanceOf', args: [user] }) });
  const redeem = encodeFunctionData({ abi: compositeAbi, functionName: 'redeem', args: [FIRST_COIN, user, 0n, legs.map(() => 0n)] });
  const sim = await client.simulateBlocks({ blocks: [{
    stateOverrides: rich,
    calls: [{ account: user, to: tx.to, data: tx.data, value: tx.value }, bal(tx.composite), { account: user, to: tx.composite, data: redeem }, ...legs.map((l) => bal(l.address))],
  }] } as never) as unknown as { calls: { status: string; data: `0x${string}`; gasUsed: bigint }[] }[];
  const calls = sim[0]!.calls;
  if (calls.some((c) => c.status !== 'success')) throw new Error('a step reverted');
  const sides = legs.flatMap((l, i) => (l.floor ? [] : [{ symbol: same(l.address, a.address) ? a.symbol : b.symbol, put: l.units, back: read(calls[3 + i]!.data) }]));
  return { sides, coin: read(calls[1]!.data), gas: calls[0]!.gasUsed, cost: legs.reduce((s, l) => s + l.cost, 0n) };
}
const pct = (s: { put: bigint; back: bigint }) => Number((s.back * 1_000_000n) / s.put) / 10_000;

const args = process.argv.slice(2);
if (args[0] === '--sweep') {
  const want = Number(args[1] ?? 40);
  const pairs = coins.flatMap((a, i) => coins.slice(i + 1).map((b) => [a, b] as const)).sort(() => Math.random() - 0.5).slice(0, want);
  let ok = 0, low = 100;
  const failed: string[] = [];
  const work = [...pairs];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let p = work.pop(); p; p = work.pop()) {
      try { const r = await prove(p[0], p[1], '0.05'); ok++; low = Math.min(low, ...r.sides.map(pct)); }
      catch (e) { failed.push(`${p[0].symbol} + ${p[1].symbol}: ${(e as Error).message.split('\n')[0]!.slice(0, 160)}`); }
    }
  }));
  console.log(`${ok} of ${pairs.length} random pairs struck and split. Least that came back of any side: ${low.toFixed(4)}%`);
  failed.forEach((f) => console.log('  failed', f));
} else {
  const [x = 'BLOB', y = 'CHAMELEON', hype = '0.05'] = args;
  const find = (s: string) => coins.find((c) => c.symbol.toLowerCase() === s.toLowerCase()) ?? (() => { throw new Error(`${s} isn't in Montra's 50 busiest coins today`); })();
  const r = await prove(find(x), find(y), hype);
  console.log(`Struck ${x} + ${y} for ${formatEther(r.cost).slice(0, 8)} HYPE in one transaction, ${r.gas} gas. Coin received: ${formatEther(r.coin)}`);
  r.sides.forEach((s) => console.log(`  ${s.symbol}: put in ${formatEther(s.put)}, got back ${formatEther(s.back)} (${pct(s).toFixed(2)}%)`));
}
console.log(`Block ${await client.getBlockNumber()}`);
