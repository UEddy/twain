// The whole trip with no wallet: strike a coin, then split it, in one simulated block on live Elysium. The striker is an
// empty address lent a pretend balance for the length of the call. Nothing is signed, sent or spent.
import { decodeFunctionResult, encodeFunctionData, erc20Abi, parseEther, type Address, type Hex } from 'viem';
import { FIRST_COIN, compositeAbi, plan, pretend, recipe, same, strikeTx, type Asset } from './chain.ts';
import { asset, quotes, type Coin } from './api.ts';

export type Side = { symbol: string; decimals: number; put: bigint; back: bigint };
export type Rehearsal = { sides: [Side, Side]; cost: bigint; gas: bigint; coin: bigint; composite: Address; block: bigint };
const STRIKER = '0x7c1a000000000000000000000000000000007c1a' as Address;

export async function rehearse(a: Coin, b: Coin, hype: string): Promise<Rehearsal> {
  const lent = [{ address: STRIKER, balance: parseEther('1000') }];
  const [A, B, Q] = await Promise.all([asset(a.address, a.symbol), asset(b.address, b.symbol), quotes()]);
  if (!A || !B) throw new Error(`Montra has no route to ${A ? b.symbol : a.symbol} yet. Try another pair.`);
  const legs = await plan(recipe(A, B, (z) => Q.find((q) => same(q.address, z))), parseEther(hype as `${number}`), 300n, pretend);
  const tx = await strikeTx(STRIKER, 'Rehearsal', 'TWAIN', legs, pretend, lent);
  const holds = (token: Address) => ({ account: STRIKER, to: token, data: encodeFunctionData({ abi: erc20Abi, functionName: 'balanceOf', args: [STRIKER] }) });
  const redeem = encodeFunctionData({ abi: compositeAbi, functionName: 'redeem', args: [FIRST_COIN, STRIKER, 0n, legs.map(() => 0n)] });
  const [block] = await pretend.simulateBlocks({ blocks: [{
    stateOverrides: lent,
    calls: [{ account: STRIKER, to: tx.to, data: tx.data, value: tx.value }, holds(tx.composite), { account: STRIKER, to: tx.composite, data: redeem }, ...legs.map((l) => holds(l.address))],
  }] } as never) as unknown as { number: bigint; calls: { status: string; data: Hex; gasUsed: bigint }[] }[];
  const calls = block!.calls;
  if (calls.some((c) => c.status !== 'success')) throw new Error('Elysium refused a step of this one. Try another pair.');
  const read = (i: number) => decodeFunctionResult({ abi: erc20Abi, functionName: 'balanceOf', data: calls[i]!.data });
  const side = (c: Asset): Side => {
    const i = legs.findIndex((l) => same(l.address, c.address));
    return { symbol: c.symbol, decimals: c.decimals, put: legs[i]!.units, back: read(3 + i) };
  };
  return { sides: [side(A), side(B)], cost: legs.reduce((s, l) => s + l.cost, 0n), gas: calls[0]!.gasUsed, coin: read(1), composite: tx.composite, block: block!.number };
}

/** How much of a side came back, in percent. */
export const share = (s: Side) => Number((s.back * 1_000_000n) / s.put) / 10_000;
