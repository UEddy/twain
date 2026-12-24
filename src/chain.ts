// Everything Twain does on Elysium. No contract of ours: each call goes to Montra's composite contracts,
// Uniswap's routers, or Multicall3. Runs in the browser and, unchanged, in Node for the proof script.
import {
  createPublicClient, decodeFunctionResult, defineChain, encodeFunctionData, erc20Abi, http,
  parseAbi, type Address, type Hex, type PublicClient,
} from 'viem';

export const NATIVE = '0x0000000000000000000000000000000000000000' as Address;
export const ADDR = {
  factory: '0x8263E6DA770ee872c48A57E934Fc633f519205ab',
  zap: '0x8D92c4691A737840C7555Fc00FbbB84df5190490',
  whype: '0xbA876237B0F021A6c6D852d6c26E107997cC5E81',
  universalRouter: '0xa13f7611115752deb2b13813bdde16a5073e4b45',
  quoter: '0x379f556c5a748bd7cc9baf0f7a344094ac1814f5',
  multicall3: '0xcA11bde05977b3631167028862bE2a173976CA11',
} as const satisfies Record<string, Address>;

export const elysium = defineChain({
  id: 99901,
  name: 'Elysium',
  nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.montramarkets.xyz'] } },
  blockExplorers: { default: { name: 'Kinetiq Explorer', url: 'https://elysium.kinetiq.xyz' } },
  contracts: { multicall3: { address: ADDR.multicall3 } },
});
export const client: PublicClient = createPublicClient({ chain: elysium, transport: http() });
/** Elysium's own public RPC: what wallets are given, and where calls with a pretend balance run (Montra's doesn't serve them). */
export const PUBLIC_RPC = 'https://rpc.elysium.kinetiq.xyz';
export const pretend: PublicClient = createPublicClient({ chain: elysium, transport: http(PUBLIC_RPC) });

const ERR = [
  'error Inexact(address asset)', 'error BadShares()', 'error SupplyCap()', 'error OverMax(address asset, uint256 amount, uint256 max)',
  'error UnderMin(address asset, uint256 amount, uint256 min)', 'error BadAssets()', 'error BelowFloor(address asset)',
  'error RewardNotHeld(address leg, address reward)', 'error Expired(uint256 deadline)', 'error BadRoute(uint256 index)',
  'error PartialFill(uint256 index)', 'error Slipped(uint256 index, uint256 amount, uint256 bound)', 'error Short(uint256 sent, uint256 needed)',
] as const;
export const factoryAbi = parseAbi([
  'function create(string name, string symbol, address[] assets, uint256[] units, uint256 claimMask) returns (address composite)',
  'function isComposite(address composite) view returns (bool)',
  'function count() view returns (uint256)',
  'event CompositeCreated(address indexed composite, address indexed creator, uint256 index, address[] assets, uint256[] balances, uint256 claimMask, string name, string symbol)',
  ...ERR,
]);
export const compositeAbi = parseAbi([
  'function redeem(uint256 shares, address to, uint256 skipMask, uint256[] minOut) returns (uint256[] amountsOut)',
  'function harvest(uint256 mask)',
  'function claimMask() view returns (uint256)',
  'function assets() view returns (address[])',
  'function previewRedeem(uint256 shares) view returns (uint256[] amountsOut)',
  'function balanceOf(address owner) view returns (uint256)',
  'function transfer(address to, uint256 amount) returns (bool)',
  ...ERR,
]);
export const zapAbi = parseAbi([
  'struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }',
  'struct Buy { address composite; uint256 shares; PoolKey[][] routes; uint256[] maxSpend; address to; uint256 deadline; }',
  'struct Sell { address composite; uint256 shares; uint256 skipMask; uint256[] minAssets; PoolKey[][] routes; uint256[] minOut; address to; uint256 deadline; }',
  'function zapIn(Buy b) payable returns (uint256[] spent)',
  'function zapOut(Sell s) returns (uint256[] amounts, uint256[] out)',
  ...ERR,
]);
export const multicallAbi = parseAbi([
  'struct Call3Value { address target; bool allowFailure; uint256 value; bytes callData; }',
  'struct Result { bool success; bytes returnData; }',
  'function aggregate3Value(Call3Value[] calls) payable returns (Result[] returnData)',
]);
export const quoterAbi = parseAbi([
  'struct PathKey { address intermediateCurrency; uint24 fee; int24 tickSpacing; address hooks; bytes hookData; }',
  'struct Exact { address exactCurrency; PathKey[] path; uint128 exactAmount; }',
  'function quoteExactInput(Exact params) returns (uint256 amountOut, uint256 gasEstimate)',
]);

export type Hop = { kind: string; currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address };
export type Asset = {
  address: Address; symbol: string; name: string; decimals: number; usd: number | null;
  rewardAsset: Address | null; launch: boolean; blocked: unknown; route: { hops: Hop[] } | null; imageUrl?: string | null;
};

export const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The quoter names each pool in an exact-input path by the currency it reaches. */
export function path(hops: Hop[], from: Address) {
  let at: string = from;
  return hops.map((h) => {
    const next = same(h.currency0, at) ? h.currency1 : h.currency0;
    at = next;
    return { intermediateCurrency: next, fee: h.fee, tickSpacing: h.tickSpacing, hooks: h.hooks, hookData: '0x' as Hex };
  });
}

export type Tx = { to: Address; data: Hex; value: bigint };
export type Override = { address: Address; balance: bigint }[];
/** Ten minutes from the chain's own clock, because a phone's can be wrong. */
export const soon = async (pub: PublicClient) => (await pub.getBlock()).timestamp + 600n;

/**
 * Split a coin back into what it holds. Montra's redeem has no fee and no pause, but it doesn't collect holder rewards
 * still waiting outside the coin. When there are some, `first` collects them so the split pays them out too.
 */
export async function splitTx(user: Address, composite: Address, shares: bigint, pub = client): Promise<{ first: Tx | null; split: Tx; out: readonly bigint[] }> {
  const preview = encodeFunctionData({ abi: compositeAbi, functionName: 'previewRedeem', args: [shares] });
  const read = (d: Hex) => decodeFunctionResult({ abi: compositeAbi, functionName: 'previewRedeem', data: d });
  const mask = await pub.readContract({ address: composite, abi: compositeAbi, functionName: 'claimMask' });
  const now = read((await pub.call({ to: composite, data: preview })).data!);
  let out = now;
  let first: Tx | null = null;
  if (mask) {
    const harvest = encodeFunctionData({ abi: compositeAbi, functionName: 'harvest', args: [mask] });
    const calls = [harvest, preview].map((callData) => ({ target: composite, allowFailure: false, value: 0n, callData }));
    const after = await pub.call({ to: ADDR.multicall3, data: encodeFunctionData({ abi: multicallAbi, functionName: 'aggregate3Value', args: [calls] }) }).catch(() => null);
    if (after?.data) {
      const full = read(decodeFunctionResult({ abi: multicallAbi, functionName: 'aggregate3Value', data: after.data })[1]!.returnData);
      // Worth a second signature only when it adds more than a thousandth to something the split pays.
      if (full.some((x, i) => x > now[i]! + now[i]! / 1000n + 10n ** 12n)) [out, first] = [full, { to: composite, value: 0n, data: harvest }];
    }
  }
  const split = { to: composite, value: 0n, data: encodeFunctionData({ abi: compositeAbi, functionName: 'redeem', args: [shares, user, 0n, now.map((x) => (x * 999n) / 1000n)] }) };
  return { first, split, out };
}

/** The zap reads a route from HYPE to the coin in both directions, and walks it backwards itself to sell. The wrapped token has none. */
export const poolKeys = (routes: Hop[][]) => routes.map((r) => r.map(({ currency0, currency1, fee, tickSpacing, hooks }) => ({ currency0, currency1, fee, tickSpacing, hooks })));
type Sale = { user: Address; composite: Address; shares: bigint; routes: Hop[][]; held: readonly bigint[]; minOut?: bigint[]; deadline: bigint };
export const saleCall = ({ user, composite, shares, routes, held, minOut, deadline }: Sale): Tx => ({
  to: ADDR.zap, value: 0n,
  data: encodeFunctionData({ abi: zapAbi, functionName: 'zapOut', args: [{ composite, shares, skipMask: 0n, minAssets: held.map((x) => (x * 999n) / 1000n), routes: poolKeys(routes), minOut: minOut ?? routes.map(() => 0n), to: user, deadline }] }),
});
/** Let Montra's zap take exactly this much of the coin, and no more. */
export const allowSale = (composite: Address, shares: bigint): Tx => ({ to: composite, value: 0n, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [ADDR.zap, shares] }) });
export const readSale = (data: Hex) => decodeFunctionResult({ abi: zapAbi, functionName: 'zapOut', data })[1];
export type Ran = { calls: { status: string; data: Hex; gasUsed: bigint }[]; number: bigint };
/** Run calls one after another in simulated blocks on live Elysium. Nothing is signed or sent. */
export async function rehearseBlocks(blocks: { time?: bigint; lent?: Override; calls: (Tx & { from: Address })[] }[], blockNumber: bigint): Promise<Ran[]> {
  return await pretend.simulateBlocks({ blockNumber, blocks: blocks.map((b) => ({ blockOverrides: b.time ? { time: b.time } : undefined, stateOverrides: b.lent, calls: b.calls.map(({ from, ...t }) => ({ account: from, ...t })) })) } as never) as unknown as Ran[];
}
async function rehearseCalls(user: Address, txs: Tx[]): Promise<Ran> {
  const [block] = await rehearseBlocks([{ calls: txs.map((t) => ({ from: user, ...t })) }], await pretend.getBlockNumber());
  if (block!.calls.some((c) => c.status !== 'success')) throw new Error('Elysium refused a step of this sale.');
  return block!;
}

/** What splitting straight into HYPE would pay now, side by side, before anything is approved. */
export async function saleQuote(user: Address, composite: Address, shares: bigint, routes: Hop[][], first: Tx | null, held: readonly bigint[]) {
  const steps = [...(first ? [first] : []), allowSale(composite, shares), saleCall({ user, composite, shares, routes, held: held.map(() => 0n), deadline: await soon(pretend) })];
  return readSale((await rehearseCalls(user, steps)).calls[steps.length - 1]!.data);
}
/** Split a coin straight into HYPE, through Montra's zap. Needs `allowSale` first. Each side is held to 3% of the price it saw. */
export async function saleTx(user: Address, composite: Address, shares: bigint, routes: Hop[][], pub = client): Promise<Tx & { out: readonly bigint[] }> {
  const deadline = await soon(pub);
  const held = await pub.readContract({ address: composite, abi: compositeAbi, functionName: 'previewRedeem', args: [shares] });
  const sale = { user, composite, shares, routes, held, deadline };
  const { data } = await pub.call({ account: user, ...saleCall(sale) });
  const out = readSale(data!);
  return { ...saleCall({ ...sale, minOut: out.map((x) => (x * 97n) / 100n) }), out };
}
