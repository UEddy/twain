// Montra's public API. Display data only: every address that receives value is pinned in chain.ts or asked of the factory.
import type { Address, Hex } from 'viem';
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
  poolId?: Hex;
  /** Set for a basket: the names to inscribe on its half of the coin. */
  words?: string[];
  /** 'holders' when the coin pays its trading fees to whoever holds it. */
  recipientKind?: string;
  /** What it's paired with, which is also what it pays its holders in. */
  quote: { address: Address; symbol: string; decimals: number; native: boolean; usd: number | null };
};
export type Composite = {
  address: Address; name: string; symbol: string; creator: Address; createdAt: number; holders: number; heldUsd: number | null;
  byMontra?: boolean; inKindOnly?: boolean; supply: string; createdTx?: string; value: { usd: number | null; hype: string | null; change24hPct: number | null } | null;
  legs: { address: Address; symbol: string; kind: string; weightBps: number; imageUrl: string | null }[];
};

const paysHolders = (c: Coin) => c.recipientKind === 'holders' && !!c.priceUsd;
/** Coins that pay their holders, busiest first. */
export async function payingCoins(pages = 3): Promise<Coin[]> {
  const all = await Promise.all(Array.from({ length: pages }, (_, i) => get<{ tokens: Coin[] }>(`/tokens?sort=volume&limit=100&page=${i + 1}`).then((r) => r.tokens, (e) => { if (!i) throw e; return []; })));
  return all.flat().filter(paysHolders).filter((c, i, l) => l.findIndex((x) => x.address === c.address) === i);
}
export const searchCoins = async (q: string) => (await get<{ tokens: Coin[] }>(`/tokens?search=${encodeURIComponent(q)}&limit=40`)).tokens.filter(paysHolders);
export const oneCoin = (address: Address) => get<Coin | { token: Coin }>(`/tokens/${address}`).then((r) => ('token' in r ? r.token : r));
/** What a wallet holds, for the coins that pay their holders. */
export const heldCoins = (wallet: Address) => get<{ holdings: (Coin & { balance?: string; valueUsd?: number })[] }>(`/wallets/${wallet}/holdings?limit=100`, 15_000).then((r) => r.holdings.filter(paysHolders));
/** Wallets holding a coin, largest first. */
export const holdersOf = (address: Address, limit = 25) => get<Record<string, unknown>>(`/tokens/${address}/holders?limit=${limit}`, 120_000).then((r) => (Object.values(r).find(Array.isArray) ?? []) as { address?: Address; holder?: Address; balance?: string; amount?: string }[]);
/** Payments a coin has made to all its holders, newest first. */
export const payouts = (address: Address) => get<{ events: { kind: string; t: number; amount: string }[] }>(`/tokens/${address}/rewards?limit=200`, 120_000).then((r) => r.events.filter((e) => e.kind === 'RewardsDistributed'));
export async function baskets(): Promise<Composite[]> {
  const all: Composite[] = [];
  let next: string | null = '';
  for (let page = 0; next !== null && page < 10; page++) {
    const r: { composites: Composite[]; next?: string | null } = await get(`/composites?limit=100${next ? `&cursor=${encodeURIComponent(next)}` : ''}`, 15_000);
    all.push(...r.composites);
    next = r.next ?? null;
  }
  return all;
}
/** The composites Montra says a wallet holds. */
export const heldBy = (wallet: Address) => get<{ held: { composite: Composite }[] }>(`/wallets/${wallet}/composites`, 10_000).then((r) => r.held.map((h) => h.composite));
export const quotes = () => get<{ assets: Asset[] }>('/composites/assets?limit=100', 60_000).then((r) => r.assets);
export const asset = async (address: Address, symbol: string): Promise<Asset | undefined> => {
  const near = await get<{ assets: Asset[] }>(`/composites/assets?search=${encodeURIComponent(address)}`, 20_000).catch(() => ({ assets: [] as Asset[] }));
  const hit = near.assets.find((x) => x.address.toLowerCase() === address.toLowerCase());
  if (hit) return hit;
  const byName = await get<{ assets: Asset[] }>(`/composites/assets?search=${encodeURIComponent(symbol)}`, 20_000);
  return byName.assets.find((x) => x.address.toLowerCase() === address.toLowerCase());
};
