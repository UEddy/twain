// Twain's own contracts: what to call, what they'd answer, and how big a basket a payout buys.
import { concat, decodeFunctionResult, encodeAbiParameters, encodeFunctionData, erc20Abi, parseAbi, parseAbiParameters, parseEther, type Address, type Hex } from 'viem';
import { ADDR, NATIVE, compositeAbi, factoryAbi, multicallAbi, path, poolKeys, pretend, quoterAbi, same, soon, zapAbi, type Hop, type Tx } from './chain.ts';
import { asset, get, type Composite } from './api.ts';
import deployment from './deployment.json' with { type: 'json' };

export const TWAIN = deployment.twain.address as Address;
export const PAYER = deployment.payer.address as Address;
/** Baskets that get shared payouts, and what those payouts can arrive in. */
export const SHARED = deployment.shared as Address[];
export const Q = 10n ** 36n;

export const twainAbi = parseAbi([
  'function deposit(address coin, address basket, uint256 amount)',
  'function withdraw(address coin, address basket, uint256 amount)',
  'function sell(address coin, address basket, uint128 amount, uint128 minOut, uint256 deadline) returns (uint256 got)',
  'function collect(address[] list, address basket) returns (uint256 shares)',
  'function take(address[] list, address basket, uint256 minShares, address filler, bytes data) returns (uint256 amount, uint256 shares)',
  'function pay(address[] list, address basket, uint256 shares, address filler, bytes data) returns (uint256 amount, uint256 got)',
  'function look(address who, address coin, address basket) returns (uint256 amount, uint256 unpaid, uint256 shares, uint256 potWaiting)',
  'function ask(address asset, address basket) view returns (uint256)',
  'function prices(address asset, address basket) view returns (uint256 last, uint64 filledAt, uint64 since)',
  'function least(address asset) view returns (uint256)',
  'event Deposited(address indexed who, address indexed coin, address indexed basket, uint256 amount)',
  'error Busy()', 'error NotAMontraCoin()', 'error NotAComposite()', 'error Nothing()', 'error WrongOrder()', 'error MixedAssets()',
  'error NoSharedPrice()', 'error TooSoon(uint256 waiting, uint256 least)', 'error BelowAsk(uint256 rate, uint256 ask)', 'error Short(uint256 got, uint256 wanted)', 'error SendFailed()',
]);
export const coinAbi = parseAbi([
  'function eligibleSupply() view returns (uint256)',
  'function distribute() returns (uint256)',
]);
const lensAbi = parseAbi(['function feeBreakdown(address hook, bytes32 poolId) view returns (uint24 total, uint24 lp, uint24 protocol, uint24 creator, uint256 effectiveTotal)']);
const LENS = '0xb4c202910c40c3a83f6c55683460790aaec487d4';
const HOOK = '0x6b1216a40b65c83e9c9e18a562c446697b8cf8ec';

const call = <const N extends Parameters<typeof encodeFunctionData<typeof twainAbi>>[0]['functionName']>(functionName: N, args: unknown): Tx =>
  ({ to: TWAIN, value: 0n, data: encodeFunctionData({ abi: twainAbi, functionName, args } as never) });
export const approve = (token: Address, amount: bigint): Tx => ({ to: token, value: 0n, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [TWAIN, amount] }) });
export const deposit = (coin: Address, basket: Address, amount: bigint) => call('deposit', [coin, basket, amount]);
export const withdraw = (coin: Address, basket: Address, amount: bigint) => call('withdraw', [coin, basket, amount]);
export const sell = (coin: Address, basket: Address, amount: bigint, minOut: bigint, deadline: bigint) => call('sell', [coin, basket, amount, minOut, deadline]);
export const collect = (coins: Address[], basket: Address) => call('collect', [coins, basket]);
export const look = (who: Address, coin: Address, basket: Address) => call('look', [who, coin, basket]);
export const pricesOf = (token: Address, basket: Address) => call('prices', [token, basket]);
export const take = (coins: Address[], basket: Address, buy: Buy | null) => call('take', [coins, basket, buy?.shares ?? 0n, buy ? PAYER : NATIVE, buy?.data ?? '0x']);
export const pay = (coins: Address[], basket: Address, buy: Buy) => call('pay', [rising(coins), basket, buy.shares, PAYER, buy.data]);
export const distribute = (coin: Address): Tx => ({ to: coin, value: 0n, data: encodeFunctionData({ abi: coinAbi, functionName: 'distribute' }) });
export const rising = (list: Address[]) => [...list].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));

/** Both contracts, through the deterministic deployer, so their addresses are the ones this page already uses. */
export const deployTxs = (): Tx[] => [deployment.payer, deployment.twain].map(({ init }) => ({ to: deployment.deployer as Address, value: 0n, data: concat([deployment.salt as Hex, init as Hex]) }));
/** The same two calls behind one signature. */
export const deployTx = (): Tx => ({ to: ADDR.multicall3, value: 0n, data: encodeFunctionData({ abi: multicallAbi, functionName: 'aggregate3Value', args: [deployTxs().map((t) => ({ target: t.to, allowFailure: false, value: 0n, callData: t.data }))] }) });
let live: Promise<boolean> | null = null;
export const isLive = (again = false) => {
  if (again) live = null;
  return (live ??= pretend.getCode({ address: TWAIN }).then((c) => !!c && c !== '0x', () => { live = null; return false; }));
};

// ------------------------------------------------------------------ baskets
const planShape = parseAbiParameters([
  'Plan plan',
  'struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }',
  'struct Plan { PoolKey[] toHype; PoolKey[][] routes; uint256[] weights; address change; uint256 deadline; }',
]);
export type Buy = { shares: bigint; data: Hex; rate: bigint };
type Recipe = { value: { usd: number | null; hype: string | null } | null; recipe: { address: Address; route: { hops: Hop[] } | null }[] };
export const recipeOf = (basket: Address) => get<Recipe>(`/composites/${basket}`, 60_000);
/** Whether Montra has a route to everything inside. Without one nobody can buy the basket with a payout. */
export const canBuy = (b: Composite) => recipeOf(b.address).then((d) => !!Number(d.value?.hype) && d.recipe.every((l) => same(l.address, ADDR.whype) || !!l.route?.hops.length), () => false);

/** How many shares of a basket a payout buys right now, with the instructions Payer needs. Leaves 1.5% for prices to move. */
export async function buy(pays: Address, basket: Address, amount: bigint, change: Address, deadline?: bigint): Promise<Buy> {
  const native = same(pays, NATIVE);
  const [detail, held, info] = await Promise.all([
    recipeOf(basket),
    pretend.readContract({ address: basket, abi: compositeAbi, functionName: 'assets' }),
    native ? null : asset(pays, ''),
  ]);
  const back = [...(info?.route?.hops ?? [])].reverse();
  if (!native && !back.length) throw new Error('Montra has no route from this payout to HYPE right now.');
  const hype = native ? amount : (await pretend.simulateContract({ address: ADDR.quoter, abi: quoterAbi, functionName: 'quoteExactInput', args: [{ exactCurrency: pays, path: path(back, pays), exactAmount: amount }] })).result[0];
  const each = Number(detail.value?.hype);
  if (!each) throw new Error('Montra has no price for this basket right now.');
  const routes = poolKeys(held.map((x) => detail.recipe.find((l) => same(l.address, x))?.route?.hops ?? []));
  const until = deadline ?? (await soon(pretend));
  // Ask Montra's zap what a first guess costs, then size it to the HYPE there is.
  const cost = async (shares: bigint) => {
    const { data } = await pretend.call({
      account: PAYER, to: ADDR.zap, value: hype * BigInt(held.length) * 4n, stateOverride: [{ address: PAYER, balance: hype * 1000n + parseEther('1') }],
      data: encodeFunctionData({ abi: zapAbi, functionName: 'zapIn', args: [{ composite: basket, shares, routes, maxSpend: held.map(() => hype * 4n), to: PAYER, deadline: 2n ** 60n }] }),
    });
    return decodeFunctionResult({ abi: zapAbi, functionName: 'zapIn', data: data! });
  };
  const sum = (xs: readonly bigint[]) => xs.reduce((a, b) => a + b, 0n);
  let shares = (hype * 10n ** 18n) / parseEther(each.toFixed(18) as `${number}`);
  let spent = await cost(shares);
  shares = (shares * hype) / sum(spent);
  if (sum(spent) > hype * 2n || sum(spent) < hype / 2n) spent = await cost(shares);
  shares = (shares * 985n) / 1000n;
  return {
    shares, rate: (shares * Q) / amount,
    data: encodeAbiParameters(planShape, [{ toHype: poolKeys([back])[0]!, routes, weights: [...spent], change, deadline: until }]),
  };
}

/** Seconds after `since` before the asking price falls to `rate`. It starts 5% above the last price and halves every four days. */
export function waitFor(last: bigint, rate: bigint) {
  const HALF = 4 * 86_400;
  let ask = Number((last * 105n) / 100n) / 1e36;
  const want = Number(rate) / 1e36;
  if (want <= 0) return Infinity;
  let halves = 0;
  while (ask / 2 >= want) { ask /= 2; halves++; }
  return Math.ceil((halves + Math.max(0, 2 * (1 - want / ask))) * HALF);
}

// ------------------------------------------------------------------ what's in the vault
export type Place = { coin: Address; basket: Address };
export type Seat = Place & { amount: bigint; unpaid: bigint; shares: bigint; pot: bigint };
/** Read several people's places at once, with payouts up to this block. */
export async function looks(list: (Place & { who: Address })[]): Promise<Seat[]> {
  if (!list.length) return [];
  const { data } = await pretend.call({ to: ADDR.multicall3, data: encodeFunctionData({ abi: multicallAbi, functionName: 'aggregate3Value', args: [list.map((p) => { const t = look(p.who, p.coin, p.basket); return { target: t.to, allowFailure: true, value: 0n, callData: t.data }; })] }) });
  return decodeFunctionResult({ abi: multicallAbi, functionName: 'aggregate3Value', data: data! }).map((r, i) => {
    const [amount, unpaid, shares, pot] = r.success ? decodeFunctionResult({ abi: twainAbi, functionName: 'look', data: r.returnData }) : [0n, 0n, 0n, 0n];
    return { coin: list[i]!.coin, basket: list[i]!.basket, amount, unpaid, shares, pot };
  });
}
/** The least of each token worth sharing out at once. Zero means the vault only pays it person by person. */
export const leastOf = (tokens: Address[]) => pretend.multicall({ contracts: tokens.map((t) => ({ address: TWAIN, abi: twainAbi, functionName: 'least', args: [t] }) as const) }).then((r) => r.map((x) => (x.status === 'success' ? (x.result as bigint) : 0n)));
/** The price clock for one payout token and basket. `since` is 0 until somebody touches the vault with enough waiting. */
export const clock = (token: Address, basket: Address) => pretend.readContract({ address: TWAIN, abi: twainAbi, functionName: 'prices', args: [token, basket] }).then(([last, , since]) => ({ last, since: Number(since) }));
/** Looking at a pot in a real transaction counts what's waiting, which starts the clock. */
export const startClock = (who: Address, coins: Address[], basket: Address): Tx => ({ to: ADDR.multicall3, value: 0n, data: encodeFunctionData({ abi: multicallAbi, functionName: 'aggregate3Value', args: [coins.map((c) => { const t = look(who, c, basket); return { target: t.to, allowFailure: false, value: 0n, callData: t.data }; })] }) });
const SPAN = 900_000n;
const FROM = 30_700_000n; // just before this contract could have existed
type Deposit = Place & { who: Address };
let seen: { to: bigint; list: Deposit[] } = { to: FROM, list: [] };
/** Who has put what in, from the vault's own events. */
export async function deposits(): Promise<Deposit[]> {
  if (!(await isLive())) return [];
  const head = await pretend.getBlockNumber();
  const starts: bigint[] = [];
  for (let b = seen.to; b <= head; b += SPAN) starts.push(b);
  const logs = (await Promise.all(starts.map((b) => pretend.getContractEvents({ address: TWAIN, abi: twainAbi, eventName: 'Deposited', fromBlock: b, toBlock: b + SPAN - 1n > head ? head : b + SPAN - 1n })))).flat();
  const list = [...seen.list, ...logs.map((l) => ({ who: l.args.who!, coin: l.args.coin!, basket: l.args.basket! }))];
  seen = { to: head + 1n, list: list.filter((x, i) => list.findIndex((y) => same(x.who, y.who) && same(x.coin, y.coin) && same(x.basket, y.basket)) === i) };
  return seen.list;
}

/** What each coin earned its holders over the past day, for each $1,000 held, in dollars. */
export async function earning(coins: { address: Address; poolId?: Hex; volume24hUsd: number | null; priceUsd: number | null }[]): Promise<Map<string, { perThousand: number; heldUsd: number }>> {
  const out = new Map<string, { perThousand: number; heldUsd: number }>();
  const able = coins.filter((c) => c.poolId && c.priceUsd);
  if (!able.length) return out;
  const read = await pretend.multicall({ contracts: able.flatMap((c) => [{ address: c.address, abi: coinAbi, functionName: 'eligibleSupply' } as const, { address: LENS, abi: lensAbi, functionName: 'feeBreakdown', args: [HOOK, c.poolId!] } as const]) });
  able.forEach((c, i) => {
    const [supply, fee] = [read[i * 2], read[i * 2 + 1]];
    if (supply?.status !== 'success' || fee?.status !== 'success') return;
    const heldUsd = (Number(supply.result as bigint) / 1e18) * c.priceUsd!;
    const share = (fee.result as readonly [number, number, number, number, bigint])[3] / 1e6;
    if (heldUsd > 0) out.set(c.address.toLowerCase(), { heldUsd, perThousand: (((c.volume24hUsd ?? 0) * share) / heldUsd) * 1000 });
  });
  return out;
}
export const isComposite = (address: Address) => pretend.readContract({ address: ADDR.factory, abi: factoryAbi, functionName: 'isComposite', args: [address] });
