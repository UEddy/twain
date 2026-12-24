// Everything Twain does on Elysium. No contract of ours: each call goes to Montra's composite contracts,
// Uniswap's routers, or Multicall3. Runs in the browser and, unchanged, in Node for the proof script.
import {
  createPublicClient, decodeFunctionResult, defineChain, encodeAbiParameters, encodeFunctionData, erc20Abi, http,
  parseAbi, parseAbiParameters, type Address, type Hex, type PublicClient,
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

export const MIN_UNITS = 1_000_000n;
/** A new composite locks 0.001 of its first share for good, so the striker receives 0.999 of a coin. */
export const FIRST_COIN = 999n * 10n ** 15n;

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
const multicallAbi = parseAbi([
  'struct Call3Value { address target; bool allowFailure; uint256 value; bytes callData; }',
  'struct Result { bool success; bytes returnData; }',
  'function aggregate3Value(Call3Value[] calls) payable returns (Result[] returnData)',
]);
const routerAbi = parseAbi(['function execute(bytes commands, bytes[] inputs, uint256 deadline) payable']);
const quoterAbi = parseAbi([
  'struct PathKey { address intermediateCurrency; uint24 fee; int24 tickSpacing; address hooks; bytes hookData; }',
  'struct Exact { address exactCurrency; PathKey[] path; uint128 exactAmount; }',
  'function quoteExactOutput(Exact params) returns (uint256 amountIn, uint256 gasEstimate)',
  'function quoteExactInput(Exact params) returns (uint256 amountOut, uint256 gasEstimate)',
]);

export type Hop = { kind: string; currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address };
export type Asset = {
  address: Address; symbol: string; name: string; decimals: number; usd: number | null;
  rewardAsset: Address | null; launch: boolean; blocked: unknown; route: { hops: Hop[] } | null; imageUrl?: string | null;
};
export type Leg = { address: Address; units: bigint; hops: Hop[]; claims: boolean; floor: boolean; cost: bigint; max: bigint };

export const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const rising = (a: { address: string }, b: { address: string }) => (BigInt(a.address) < BigInt(b.address) ? -1 : 1);

/** Quoter paths. Exact output names each pool by the currency it starts from, exact input by the one it reaches. */
export function path(hops: Hop[], direction: 'in' | 'out') {
  let at: string = NATIVE;
  return hops.map((h) => {
    const next = same(h.currency0, at) ? h.currency1 : h.currency0;
    const named = direction === 'out' ? at : next;
    at = next;
    return { intermediateCurrency: named as Address, fee: h.fee, tickSpacing: h.tickSpacing, hooks: h.hooks, hookData: '0x' as Hex };
  });
}

/** The recipe for a coin of two halves: the two coins, plus a speck of whatever token pays their holder rewards. */
export function recipe(a: Asset, b: Asset, quote: (addr: Address) => Asset | undefined) {
  type Pick = { asset: Asset; claims: boolean; floor: boolean };
  const picks: Pick[] = [a, b].map((asset) => ({ asset, claims: asset.launch && asset.rewardAsset !== null, floor: false }));
  for (const { asset, claims } of [...picks]) {
    if (!claims) continue;
    const pays = same(asset.rewardAsset!, NATIVE) ? ADDR.whype : asset.rewardAsset!;
    if (picks.some((p) => same(p.asset.address, pays))) continue;
    const held = quote(pays);
    if (!held) throw new Error(`${asset.symbol} pays its holders in a token Twain can't hold yet.`);
    picks.push({ asset: held, claims: false, floor: true });
  }
  return picks.sort((x, y) => rising(x.asset, y.asset));
}
export const claimMask = (legs: { claims: boolean }[]) => legs.reduce((m, l, i) => (l.claims ? m | (1n << BigInt(i)) : m), 0n);

/** Size the first coin: half the HYPE into each side, then price exactly those amounts. */
export async function plan(picks: ReturnType<typeof recipe>, spend: bigint, slipBps = 300n, pub = client): Promise<Leg[]> {
  return Promise.all(picks.map(async ({ asset, claims, floor }) => {
    const hops = asset.route?.hops ?? [];
    const wrapped = same(asset.address, ADDR.whype);
    if (!wrapped && !hops.length) throw new Error(`No route from HYPE to ${asset.symbol} right now.`);
    let units = MIN_UNITS;
    if (!floor) {
      units = wrapped ? spend / 2n : (await pub.simulateContract({
        address: ADDR.quoter, abi: quoterAbi, functionName: 'quoteExactInput',
        args: [{ exactCurrency: NATIVE, path: path(hops, 'in'), exactAmount: spend / 2n }],
      })).result[0];
    }
    if (units < MIN_UNITS) throw new Error(`That's too little HYPE to hold any ${asset.symbol}. Raise the amount.`);
    const cost = wrapped ? units : (await pub.simulateContract({
      address: ADDR.quoter, abi: quoterAbi, functionName: 'quoteExactOutput',
      args: [{ exactCurrency: asset.address, path: path(hops, 'out'), exactAmount: units }],
    })).result[0];
    return { address: asset.address, units, hops, claims, floor, cost, max: wrapped ? cost : (cost * (10_000n + slipBps)) / 10_000n + 10n ** 9n };
  }));
}

const bytes = (xs: number[]) => `0x${xs.map((x) => x.toString(16).padStart(2, '0')).join('')}` as Hex;
const PATH = '(address intermediateCurrency, uint24 fee, int24 tickSpacing, address hooks, bytes hookData)[]';

/** One Universal Router call that buys the exact amount of each leg for `holder` and returns the change to `payer`. */
function buyExact(legs: Leg[], holder: Address, payer: Address, deadline: bigint): Hex {
  const commands: number[] = [];
  const inputs: Hex[] = [];
  const swaps = legs.filter((l) => l.hops.length);
  for (const l of legs.filter((x) => !x.hops.length)) {
    commands.push(0x0b); // WRAP_ETH
    inputs.push(encodeAbiParameters(parseAbiParameters('address, uint256'), [holder, l.units]));
  }
  if (swaps.length) {
    const swapOut = parseAbiParameters(`(address currencyOut, ${PATH} path, uint256[] minHopPriceX36, uint128 amountOut, uint128 amountInMaximum)`);
    const actions = [
      ...swaps.map((l) => [0x09, encodeAbiParameters(swapOut, [{ currencyOut: l.address, path: path(l.hops, 'out'), minHopPriceX36: [], amountOut: l.units, amountInMaximum: l.max }])] as const),
      [0x0b, encodeAbiParameters(parseAbiParameters('address, uint256, bool'), [NATIVE, 0n, false])] as const, // SETTLE
      ...swaps.map((l) => [0x0e, encodeAbiParameters(parseAbiParameters('address, address, uint256'), [l.address, holder, l.units])] as const), // TAKE
    ];
    commands.push(0x10); // V4_SWAP
    inputs.push(encodeAbiParameters(parseAbiParameters('bytes, bytes[]'), [bytes(actions.map((x) => x[0])), actions.map((x) => x[1])]));
  }
  commands.push(0x04); // SWEEP
  inputs.push(encodeAbiParameters(parseAbiParameters('address, address, uint256'), [NATIVE, payer, 0n]));
  return encodeFunctionData({ abi: routerAbi, functionName: 'execute', args: [bytes(commands), inputs, deadline] });
}

export type Tx = { to: Address; data: Hex; value: bigint };
type Override = { address: Address; balance: bigint }[];
/** Ten minutes from the chain's own clock, because a phone's can be wrong. */
const soon = async (pub: PublicClient) => (await pub.getBlock()).timestamp + 600n;

/**
 * Strike a new coin in one signature. All or nothing: buy both sides, approve the factory for exactly those amounts,
 * create the composite, hand the coin to `to` (the striker, or whoever it's a present for), and check it arrived.
 */
export async function strikeTx(user: Address, name: string, symbol: string, legs: Leg[], pub = client, stateOverride?: Override, to: Address = user): Promise<Tx & { composite: Address }> {
  const deadline = await soon(pub);
  const value = legs.reduce((s, l) => s + l.max, 0n);
  const call = (target: Address, callData: Hex, v = 0n) => ({ target, allowFailure: false, value: v, callData });
  const pack = (calls: ReturnType<typeof call>[]) => encodeFunctionData({ abi: multicallAbi, functionName: 'aggregate3Value', args: [calls] });
  const make = [
    call(ADDR.universalRouter, buyExact(legs, ADDR.multicall3, user, deadline), value),
    ...legs.map((l) => call(l.address, encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [ADDR.factory, l.units] }))),
    call(ADDR.factory, encodeFunctionData({ abi: factoryAbi, functionName: 'create', args: [name, symbol, legs.map((l) => l.address), legs.map((l) => l.units), claimMask(legs)] })),
  ];
  // The factory only names the new coin when it runs, so run it once to learn the address.
  const dry = await pub.call({ account: user, to: ADDR.multicall3, data: pack(make), value, stateOverride });
  const results = decodeFunctionResult({ abi: multicallAbi, functionName: 'aggregate3Value', data: dry.data! });
  const composite = decodeFunctionResult({ abi: factoryAbi, functionName: 'create', data: results[results.length - 1]!.returnData });
  const arrived = encodeFunctionData({ abi: routerAbi, functionName: 'execute', args: ['0x0e', [encodeAbiParameters(parseAbiParameters('address, address, uint256'), [to, composite, FIRST_COIN])], deadline] });
  const data = pack([...make, call(composite, encodeFunctionData({ abi: compositeAbi, functionName: 'transfer', args: [to, FIRST_COIN] })), call(ADDR.universalRouter, arrived)]);
  await pub.call({ account: user, to: ADDR.multicall3, data, value, stateOverride });
  return { to: ADDR.multicall3, data, value, composite };
}

/** Strike more of a coin that already exists, through Montra's own zap. */
export async function restrikeTx(user: Address, composite: Address, routes: Hop[][], shares: bigint, budget: bigint, to: Address = user, pub = pretend): Promise<Tx & { spent: bigint }> {
  const keys = poolKeys(routes);
  const deadline = await soon(pub);
  const buy = (maxSpend: bigint[]) => ({ composite, shares, routes: keys, maxSpend, to, deadline });
  const probe = buy(routes.map(() => budget));
  const dry = await pub.call({ account: user, to: ADDR.zap, value: budget * BigInt(routes.length), stateOverride: [{ address: user, balance: budget * 100n }], data: encodeFunctionData({ abi: zapAbi, functionName: 'zapIn', args: [probe] }) });
  const spent = decodeFunctionResult({ abi: zapAbi, functionName: 'zapIn', data: dry.data! });
  const max = spent.map((s) => (s * 103n) / 100n + 10n ** 9n);
  const value = max.reduce((a, b) => a + b, 0n);
  return { to: ADDR.zap, value, spent: spent.reduce((a, b) => a + b, 0n), data: encodeFunctionData({ abi: zapAbi, functionName: 'zapIn', args: [buy(max)] }) };
}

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
const poolKeys = (routes: Hop[][]) => routes.map((r) => r.map(({ currency0, currency1, fee, tickSpacing, hooks }) => ({ currency0, currency1, fee, tickSpacing, hooks })));
type Sale = { user: Address; composite: Address; shares: bigint; routes: Hop[][]; held: readonly bigint[]; minOut?: bigint[]; deadline: bigint };
export const saleCall = ({ user, composite, shares, routes, held, minOut, deadline }: Sale): Tx => ({
  to: ADDR.zap, value: 0n,
  data: encodeFunctionData({ abi: zapAbi, functionName: 'zapOut', args: [{ composite, shares, skipMask: 0n, minAssets: held.map((x) => (x * 999n) / 1000n), routes: poolKeys(routes), minOut: minOut ?? routes.map(() => 0n), to: user, deadline }] }),
});
/** Let Montra's zap take exactly this much of the coin, and no more. */
export const allowSale = (composite: Address, shares: bigint): Tx => ({ to: composite, value: 0n, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [ADDR.zap, shares] }) });
export const readSale = (data: Hex) => decodeFunctionResult({ abi: zapAbi, functionName: 'zapOut', data })[1];
type Ran = { calls: { status: string; data: Hex; gasUsed: bigint }[]; number: bigint };
/** Run calls one after another in a single simulated block. Throws if any of them fails. */
export async function rehearseCalls(user: Address, txs: Tx[], stateOverrides?: Override): Promise<Ran> {
  const [block] = await pretend.simulateBlocks({ blocks: [{ stateOverrides, calls: txs.map((t) => ({ account: user, ...t })) }] } as never) as unknown as Ran[];
  if (block!.calls.some((c) => c.status !== 'success')) throw new Error('Elysium refused a step of this one. Try another pair.');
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
