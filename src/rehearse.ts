// The whole trip with no wallet, on live Elysium: real holders' coins go in, an hour of pay arrives, one transaction turns
// it into the basket for all of them, and their coins come back out. Nothing is signed, sent or spent.
import { decodeFunctionResult, encodeFunctionData, erc20Abi, parseEther, type Address } from 'viem';
import { ADDR, NATIVE, pretend, rehearseBlocks, same, type Tx } from './chain.ts';
import { holdersOf, type Coin } from './api.ts';
import { TWAIN, approve, buy, collect, deployTxs, deposit, distribute, isLive, look, pay, pricesOf, rising, twainAbi, waitFor, withdraw } from './vault.ts';

const PASSERBY = '0x7c1a000000000000000000000000000000007c1a' as Address;
export type Paid = { coin: Coin; who: Address; put: bigint; got: bigint; whole: boolean };
export type Rehearsal = {
  people: Paid[]; coins: Coin[]; amount: bigint; shares: bigint; gas: bigint; gasPrice: bigint; block: bigint;
  /** How long the asking price took to fall to something the market could meet. */
  waited: number;
};
type Call = Tx & { from: Address };
type Holder = { coin: Coin; who: Address; put: bigint };

const balanceOf = (token: Address, who: Address): Tx => ({ to: token, value: 0n, data: encodeFunctionData({ abi: erc20Abi, functionName: 'balanceOf', args: [who] }) });

/** The three largest ordinary wallets in each coin. Contracts and pools are left out. */
async function holders(coins: Coin[]): Promise<Holder[]> {
  const lists = await Promise.all(coins.map(async (coin) => {
    const rows = (await holdersOf(coin.address)).slice(0, 12).map((r) => ({ who: (r.address ?? r.holder)!, listed: BigInt(r.balance ?? r.amount ?? 0) }));
    const code = await Promise.all(rows.map((r) => pretend.getCode({ address: r.who })));
    const people = rows.filter((_, i) => !code[i] || code[i] === '0x').slice(0, 3);
    const held = await pretend.multicall({ contracts: people.map((p) => ({ address: coin.address, abi: erc20Abi, functionName: 'balanceOf', args: [p.who] }) as const) });
    return people.flatMap((p, i) => (held[i]!.status === 'success' && (held[i]!.result as bigint) > 0n ? [{ coin, who: p.who, put: held[i]!.result as bigint }] : []));
  }));
  return lists.flat();
}

/** Everything up to the moment before the payout. */
async function setUp(coins: Coin[], basket: Address) {
  const [people, live, head] = await Promise.all([holders(coins), isLive(), pretend.getBlock()]);
  if (!people.length) throw new Error('Montra listed no ordinary wallets holding this coin. Try another.');
  const everyone = [...new Set([PASSERBY, ...people.map((p) => p.who.toLowerCase())])] as Address[];
  const opening: Call[] = [
    ...(live ? [] : deployTxs().map((t) => ({ from: PASSERBY, ...t }))),
    ...people.flatMap((p) => [{ from: p.who, ...approve(p.coin.address, p.put) }, { from: p.who, ...deposit(p.coin.address, basket, p.put) }]),
    ...coins.map((c) => ({ from: PASSERBY, ...distribute(c.address) })),
  ];
  const first = { lent: everyone.map((address) => ({ address, balance: parseEther('10') })), calls: opening };
  const later = head.timestamp + 3700n;
  const pays = coins[0]!.quote.native ? NATIVE : coins[0]!.quote.address;
  // Reading each pot also starts the price clock.
  const count = { time: later, calls: [...coins.map((c) => ({ from: PASSERBY, ...look(PASSERBY, c.address, basket) })), { from: PASSERBY, ...pricesOf(pays, basket) }] };
  const [start, seen] = await rehearseBlocks([first, count], head.number);
  // `distribute` has nothing to do when a coin is already streaming, and says so by failing. Anything else must work.
  const bad = start!.calls.findIndex((c, i) => i < opening.length - coins.length && c.status !== 'success');
  if (bad >= 0) throw new Error('One of these coins refused a step. Try another.');
  const pots = coins.map((_, i) => (seen!.calls[i]!.status === 'success' ? decodeFunctionResult({ abi: twainAbi, functionName: 'look', data: seen!.calls[i]!.data })[3] : 0n));
  const [last, , since] = decodeFunctionResult({ abi: twainAbi, functionName: 'prices', data: seen!.calls[coins.length]!.data });
  const amount = pots.reduce((a, b) => a + b, 0n);
  if (!amount) throw new Error('These coins paid nothing in the hour we ran. Try a busier one.');
  if (!since) throw new Error('An hour of pay from these coins is too little to share out yet. Try a busier one.');
  const order = await buy(pays, basket, amount, PASSERBY, 2n ** 60n);
  const met = since + BigInt(waitFor(last, (order.rate * 998n) / 1000n));
  const at = met > later ? met : later + 1n;
  return { people, first, count, amount, order, at, later, head, list: rising(coins.map((c) => c.address)) };
}

export async function rehearse(coins: Coin[], basket: Address): Promise<Rehearsal> {
  const s = await setUp(coins, basket);
  const after: Call[] = s.people.flatMap((p) => [
    { from: p.who, ...collect([p.coin.address], basket) },
    { from: p.who, ...withdraw(p.coin.address, basket, p.put) },
    { from: p.who, ...balanceOf(p.coin.address, p.who) },
  ]);
  const [, , last] = await rehearseBlocks([s.first, s.count, { time: s.at, calls: [{ from: PASSERBY, ...pay(s.list, basket, s.order) }, ...after] }], s.head.number);
  if (last!.calls.some((c) => c.status !== 'success')) throw new Error('A price moved during the run. Try it again.');
  const [amount, shares] = decodeFunctionResult({ abi: twainAbi, functionName: 'pay', data: last!.calls[0]!.data });
  return {
    coins, amount, shares, gas: last!.calls[0]!.gasUsed, gasPrice: s.head.baseFeePerGas ?? 0n, block: s.head.number, waited: Number(s.at - s.later),
    people: s.people.map((p, i) => {
      const [got, , back] = last!.calls.slice(1 + i * 3, 4 + i * 3);
      return { ...p, got: decodeFunctionResult({ abi: twainAbi, functionName: 'collect', data: got!.data }), whole: decodeFunctionResult({ abi: erc20Abi, functionName: 'balanceOf', data: back!.data }) === p.put };
    }),
  };
}

/** The same start, then someone who'd like the money. Each of these has to be refused. */
export async function cheat(coins: Coin[], basket: Address): Promise<{ what: string; refused: boolean }[]> {
  const s = await setUp(coins, basket);
  const one = s.people[0]!;
  const tries: [string, Tx][] = [
    ['Pay everyone half the going price', pay(s.list, basket, { ...s.order, shares: s.order.shares / 2n })],
    ['Promise double, then deliver less', pay(s.list, basket, { ...s.order, shares: s.order.shares * 2n })],
    ['Count one coin’s pay twice', { to: TWAIN, value: 0n, data: encodeFunctionData({ abi: twainAbi, functionName: 'pay', args: [[s.list[0]!, s.list[0]!], basket, s.order.shares, NATIVE, '0x'] }) }],
    ['Take out somebody else’s coins', withdraw(one.coin.address, basket, one.put)],
    ['Put in a token Montra didn’t launch', deposit(ADDR.whype, basket, 1n)],
    ['Send the pay to something that isn’t a composite', deposit(one.coin.address, ADDR.whype, 1n)],
  ];
  const blocks = await rehearseBlocks([s.first, s.count, { time: s.at, calls: [...tries.map(([, t]) => ({ from: PASSERBY, ...t })), { from: PASSERBY, ...pay(s.list, basket, s.order) }] }], s.head.number);
  const ran = blocks[2]!.calls;
  // The honest payout at the end has to go through, or the refusals would prove nothing.
  if (ran.at(-1)!.status !== 'success') throw new Error('A price moved during the run. Try it again.');
  return tries.map(([what], i) => ({ what, refused: ran[i]!.status !== 'success' }));
}

/** The coin asked for, joined by busy ones that pay in the same token, so one transaction pays across several. */
export function crew(first: Coin, all: Coin[], worth: (c: Coin) => number, size = 5) {
  const pays = (c: Coin) => (c.quote.native ? NATIVE : c.quote.address);
  return [first, ...all.filter((c) => !same(c.address, first.address) && same(pays(c), pays(first)) && worth(c) > 2000)].slice(0, size);
}
