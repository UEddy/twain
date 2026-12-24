// The whole trip with no wallet: strike a coin, then split it, in one simulated block on live Elysium. The striker is an
// empty address lent a pretend balance for the length of the call. Nothing is signed, sent or spent.
import { decodeFunctionResult, encodeFunctionData, erc20Abi, parseEther, type Address } from 'viem';
import { FIRST_COIN, allowSale, compositeAbi, plan, pretend, readSale, recipe, rehearseCalls, saleCall, same, strikeTx, type Asset, type Tx } from './chain.ts';
import { asset, noSnipeFee, quotes, type Coin } from './api.ts';

export type Side = { symbol: string; decimals: number; put: bigint; back: bigint };
export type Rehearsal = {
  sides: [Side, Side]; cost: bigint; gas: bigint; coin: bigint; composite: Address; block: bigint;
  /** HYPE paid when the same coin is split straight into HYPE instead. */
  hype: bigint;
  /** The coins whose holder rewards this one is set up to collect. */
  earns: string[];
};
const STRIKER = '0x7c1a000000000000000000000000000000007c1a' as Address;

export async function rehearse(a: Coin, b: Coin, spend: string): Promise<Rehearsal> {
  const lent = [{ address: STRIKER, balance: parseEther('1000') }];
  const [A, B, Q] = await Promise.all([asset(a.address, a.symbol), asset(b.address, b.symbol), quotes(), noSnipeFee([a, b])]);
  if (!A || !B) throw new Error(`Montra has no route to ${A ? b.symbol : a.symbol} yet. Try another pair.`);
  const legs = await plan(recipe(A, B, (z) => Q.find((q) => same(q.address, z))), parseEther(spend as `${number}`), 300n, pretend);
  const tx = await strikeTx(STRIKER, 'Rehearsal', 'TWAIN', legs, pretend, lent);
  const strike: Tx = { to: tx.to, data: tx.data, value: tx.value };
  const holds = (token: Address): Tx => ({ to: token, value: 0n, data: encodeFunctionData({ abi: erc20Abi, functionName: 'balanceOf', args: [STRIKER] }) });
  const redeem: Tx = { to: tx.composite, value: 0n, data: encodeFunctionData({ abi: compositeAbi, functionName: 'redeem', args: [FIRST_COIN, STRIKER, 0n, legs.map(() => 0n)] }) };
  const sale = saleCall({ user: STRIKER, composite: tx.composite, shares: FIRST_COIN, routes: legs.map((l) => l.hops), held: legs.map(() => 0n), deadline: 2n ** 40n });
  // Two ways out of the same coin, each from a fresh strike.
  const [asCoins, asHype] = await Promise.all([
    rehearseCalls(STRIKER, [strike, holds(tx.composite), redeem, ...legs.map((l) => holds(l.address))], lent),
    rehearseCalls(STRIKER, [strike, allowSale(tx.composite, FIRST_COIN), sale], lent),
  ]);
  const read = (i: number) => decodeFunctionResult({ abi: erc20Abi, functionName: 'balanceOf', data: asCoins.calls[i]!.data });
  const side = (c: Asset): Side => {
    const i = legs.findIndex((l) => same(l.address, c.address));
    return { symbol: c.symbol, decimals: c.decimals, put: legs[i]!.units, back: read(3 + i) };
  };
  return {
    sides: [side(A), side(B)], cost: legs.reduce((s, l) => s + l.cost, 0n), gas: asCoins.calls[0]!.gasUsed, coin: read(1), composite: tx.composite, block: asCoins.number,
    earns: [A, B].filter((c) => legs.some((l) => l.claims && same(l.address, c.address))).map((c) => c.symbol),
    hype: readSale(asHype.calls[2]!.data).reduce((s, x) => s + x, 0n),
  };
}

/** How much of a side came back, in percent. */
export const share = (s: Side) => Number((s.back * 1_000_000n) / s.put) / 10_000;
/** How much of the HYPE spent comes back when the coin is split into HYPE, in percent. */
export const hypeShare = (r: Rehearsal) => Number((r.hype * 10_000n) / r.cost) / 100;
