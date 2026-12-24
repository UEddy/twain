// Composites, in the words people use for what's inside.
import type { Coin, Composite } from './api.ts';
import { and } from './dom.ts';

const SAID: Record<string, string> = { EQTSLA: 'Tesla', EQSPCX: 'SpaceX', wNVDAx: 'Nvidia', wSPYx: 'S&P 500', wQQQx: 'Nasdaq', EQMU: 'Micron', EQANT: 'ANT', WHYPE: 'HYPE' };
const STOCK = /^(EQ[A-Z]{2,}|w[A-Z]{2,}x)$/;
export type Basket = Composite & { says: string[]; stocks: boolean };
export function basket(c: Composite): Basket {
  const legs = [...c.legs].filter((l) => l.weightBps >= 100).sort((a, b) => b.weightBps - a.weightBps);
  return { ...c, says: legs.map((l) => SAID[l.symbol] ?? l.symbol), stocks: legs.length > 0 && legs.every((l) => STOCK.test(l.symbol)) };
}
/** "Tesla and SpaceX", or the basket's own ticker when the list would run on. */
export const brief = (b: Basket) => (b.says.length && and(b.says).length <= 20 ? and(b.says) : b.symbol);
export const inside = (b: Basket) => `${and(b.says.length > 5 ? [...b.says.slice(0, 4), `${b.says.length - 4} more`] : b.says)}${b.stocks ? ' stock tokens' : ''}`;
/** The coin on the page draws a basket as an inscription instead of a logo. */
export const asCoin = (b: Basket): Coin => ({
  address: b.address, symbol: b.symbol, name: b.name, imageUrl: null, words: b.says.slice(0, 4), priceUsd: b.value?.usd ?? null, marketCapUsd: null,
  volume24hUsd: null, change24hPct: null, holders: b.holders, launchedAt: 0, quote: { address: b.address, symbol: '', decimals: 18, native: false, usd: null },
});
