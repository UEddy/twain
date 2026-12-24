// Montra's public API. Display data only: every address that receives value is pinned in chain.ts or asked of the factory.
import type { Address } from 'viem';
import type { Asset } from './chain.ts';

const BASE = 'https://api.montramarkets.xyz/api';
const cache = new Map<string, { at: number; value: Promise<unknown> }>();

export async function get<T>(route: string, ttl = 30_000): Promise<T> {
  const hit = cache.get(route);
  if (hit && Date.now() - hit.at < ttl) return hit.value as Promise<T>;
  const value = (async () => {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(`${BASE}${route}`, { signal: AbortSignal.timeout(12_000) });
      if (res.ok) return res.json();
      if ((res.status !== 429 && res.status < 500) || attempt === 2) throw new Error(`Montra's API answered ${res.status}`);
      await new Promise((r) => setTimeout(r, 700 * 2 ** attempt));
    }
  })();
  cache.set(route, { at: Date.now(), value });
  value.catch(() => cache.delete(route));
  return value as Promise<T>;
}

export type Coin = {
  address: Address; symbol: string; name: string; imageUrl: string | null; priceUsd: number | null;
  marketCapUsd: number | null; volume24hUsd: number | null; change24hPct: number | null; holders: number; launchedAt: number;
  /** The coin's own pool fee, in millionths. */
  totalFeePips?: number;
  /** One of the tokens Montra prices composites in, such as WHYPE, KNTQ or a tokenized stock. */
  listed?: boolean;
};
export type Basket = {
  address: Address; name: string; symbol: string; creator: Address; createdAt: number; holders: number; heldUsd: number | null;
  supply: string; createdTx?: string; value: { usd: number | null; hype: string | null; change24hPct: number | null } | null;
  legs: { address: Address; symbol: string; kind: string; weightBps: number; imageUrl: string | null }[];
};
type Candle = { t: number; close: string; quoteUsd: number | null };

export const topCoins = (limit = 60) => get<{ tokens: Coin[] }>(`/tokens?sort=volume&limit=${limit}`).then((r) => r.tokens);
/** Launched coins, with the tokens Montra lists for composites ahead of any launch that borrowed their ticker. */
export const searchCoins = async (q: string): Promise<Coin[]> => {
  const [found, held] = await Promise.all([get<{ tokens: Coin[] }>(`/tokens?search=${encodeURIComponent(q)}&limit=12`).then((r) => r.tokens), quotes().catch(() => [])]);
  const want = q.toLowerCase();
  const listed = held.filter((x) => x.route || /^whype$/i.test(x.symbol)).filter((x) => x.address.toLowerCase() === want || x.symbol.toLowerCase().includes(want) || (x.name ?? '').toLowerCase().includes(want));
  const is = (x: { address: string }) => (c: { address: string }) => c.address.toLowerCase() === x.address.toLowerCase();
  return [
    ...listed.map((x) => found.find(is(x)) ?? { address: x.address, symbol: x.symbol, name: x.name ?? x.symbol, imageUrl: x.imageUrl ?? null, priceUsd: x.usd, marketCapUsd: null, volume24hUsd: null, change24hPct: null, holders: 0, launchedAt: 0 }).map((c) => ({ ...c, listed: true })),
    ...found.filter((c) => !listed.some(is(c))),
  ];
};
export async function baskets(): Promise<Basket[]> {
  const all: Basket[] = [];
  let next: string | null = '';
  for (let page = 0; next !== null && page < 10; page++) {
    const r: { composites: Basket[]; next?: string | null } = await get(`/composites?limit=100${next ? `&cursor=${encodeURIComponent(next)}` : ''}`, 15_000);
    all.push(...r.composites);
    next = r.next ?? null;
  }
  return all;
}
/** The composites Montra says a wallet holds. */
export const heldBy = (wallet: Address) => get<{ held: { composite: Basket }[] }>(`/wallets/${wallet}/composites`, 10_000).then((r) => r.held.map((h) => h.composite));
export const quotes = () => get<{ assets: Asset[] }>('/composites/assets?limit=100', 60_000).then((r) => r.assets);
export const asset = async (address: Address, symbol: string): Promise<Asset | undefined> => {
  const near = await get<{ assets: Asset[] }>(`/composites/assets?search=${encodeURIComponent(address)}`, 20_000).catch(() => ({ assets: [] as Asset[] }));
  const hit = near.assets.find((x) => x.address.toLowerCase() === address.toLowerCase());
  if (hit) return hit;
  const byName = await get<{ assets: Asset[] }>(`/composites/assets?search=${encodeURIComponent(symbol)}`, 20_000);
  return byName.assets.find((x) => x.address.toLowerCase() === address.toLowerCase());
};
/** Hourly closes in dollars, oldest first. */
export const history = async (address: Address, hours = 48) => {
  const { candles } = await get<{ candles: Candle[] }>(`/tokens/${address}/candles?interval=1h&limit=${hours}`, 120_000);
  return candles.map((c) => ({ t: c.t, usd: Number(c.close) * (c.quoteUsd ?? 1) })).filter((c) => c.usd > 0);
};

const WINDOW = 31 * 60_000;
/** For up to half an hour after launch a pool can charge buyers up to 99%, to stop snipers. Twain waits that out rather than pay it. */
export async function noSnipeFee(coins: Pick<Coin, 'address' | 'symbol' | 'launchedAt'>[], now = Date.now()) {
  const young = coins.filter((c) => !(c.launchedAt && now - c.launchedAt > WINDOW));
  const ends = await Promise.all(young.map((c) => get<{ earlyBuyFeeUntil?: number; pool?: { earlyBuyFeeUntil?: number } }>(`/tokens/${c.address}`, 10_000).then((d) => d.pool?.earlyBuyFeeUntil ?? 0)
    // Montra has no pool for a coin it didn't launch, such as a stock token, so there is no launch fee to wait for.
    .catch((e: Error) => { if (/answered 404/.test(e.message)) return 0; throw e; })));
  // A minute of slack, because the chain's clock decides and not this one.
  const i = ends.findIndex((t) => t && now < t + 60_000);
  if (i >= 0) throw new Error(`${young[i]!.symbol} has just launched, and its pool charges early buyers up to 99%. Twain can strike it in ${Math.ceil((ends[i]! + 60_000 - now) / 60_000)} min.`);
}
