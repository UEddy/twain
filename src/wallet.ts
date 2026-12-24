// The visitor's own wallet. Twain never holds a key or a balance: it hands over a transaction and waits for the receipt.
import { BaseError, createWalletClient, custom, decodeErrorResult, getAddress, type Address, type EIP1193Provider, type Hex } from 'viem';
import { PUBLIC_RPC, client, zapAbi, elysium, type Tx } from './chain.ts';
import { twainAbi } from './vault.ts';

type Detail = { info: { rdns: string; name: string; icon: string }; provider: EIP1193Provider };
const found = new Map<string, Detail>();
export const wallets = () => [...found.values()];

export function listen() {
  addEventListener('eip6963:announceProvider', (e) => { const d = (e as CustomEvent<Detail>).detail; found.set(d.info.rdns, d); });
  dispatchEvent(new Event('eip6963:requestProvider'));
}
const legacy = () => (window as { ethereum?: EIP1193Provider }).ethereum;
export const options = (): Detail[] => {
  const list = wallets();
  return list.length ? list : legacy() ? [{ info: { rdns: 'injected', name: 'Browser wallet', icon: '' }, provider: legacy()! }] : [];
};

let provider: EIP1193Provider | null = null;
export let account: Address | null = null;
let changed: () => void = () => {};
export const onChange = (fn: () => void) => (changed = fn);

export async function connect(pick: Detail, quiet = false) {
  const [first] = await pick.provider.request({ method: quiet ? 'eth_accounts' : 'eth_requestAccounts' } as never) as string[];
  if (!first) return;
  provider = pick.provider;
  account = getAddress(first);
  localStorage.setItem('twain.wallet', pick.info.rdns);
  provider.on?.('accountsChanged', (list) => { account = list[0] ? getAddress(list[0]) : null; changed(); });
  changed();
}
export function disconnect() {
  account = provider = null;
  localStorage.removeItem('twain.wallet');
  changed();
}
export async function resume() {
  const last = localStorage.getItem('twain.wallet');
  const pick = last && options().find((o) => o.info.rdns === last);
  if (pick) await connect(pick, true).catch(() => {});
}

async function onElysium() {
  const chainId = `0x${elysium.id.toString(16)}`;
  if (((await provider!.request({ method: 'eth_chainId' })) as string).toLowerCase() === chainId) return;
  try {
    await provider!.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] } as never);
  } catch (e) {
    if ((e as { code?: number }).code === 4001) throw e;
    await provider!.request({ method: 'wallet_addEthereumChain', params: [{ chainId, chainName: 'Elysium', nativeCurrency: elysium.nativeCurrency, rpcUrls: [PUBLIC_RPC], blockExplorerUrls: ['https://elysium.kinetiq.xyz'] }] } as never);
  }
}

export async function send(tx: Tx, onSent: (hash: Hex) => void) {
  if (!provider || !account) throw new Error('Connect a wallet first.');
  await onElysium();
  const wallet = createWalletClient({ account, chain: elysium, transport: custom(provider) });
  // Collecting rewards costs more in some blocks than others, so a bare estimate can run dry. Unused gas isn't charged.
  const need = await client.estimateGas({ account, to: tx.to, data: tx.data, value: tx.value });
  const hash = await wallet.sendTransaction({ to: tx.to, data: tx.data, value: tx.value, gas: (need * 3n) / 2n });
  onSent(hash);
  const receipt = await client.waitForTransactionReceipt({ hash, timeout: 90_000 });
  if (receipt.status !== 'success') throw new Error('The transaction was refused on chain. Nothing was spent but gas.');
  return receipt;
}

/** The name of the composite contracts' own error, when that's what stopped a call. */
function reason(e: unknown): string {
  if (!(e instanceof BaseError)) return '';
  let data: Hex | undefined;
  e.walk((x) => { const d = (x as { data?: unknown }).data; if (typeof d === 'string' && d.startsWith('0x')) data = d as Hex; return false; });
  try { return data ? decodeErrorResult({ abi: [...twainAbi, ...zapAbi], data }).errorName : ''; } catch { return ''; }
}

export const isBelowAsk = (e: unknown) => reason(e) === 'BelowAsk';

/** What went wrong, in words, and what to do about it. */
export function explain(e: unknown): string {
  const err = e as { shortMessage?: string; message?: string; code?: number; walk?: (f: (x: unknown) => boolean) => unknown };
  const all = `${reason(e)} ${err.shortMessage ?? ''} ${err.message ?? ''}`;
  if (err.code === 4001 || /rejected|denied/i.test(all)) return 'You closed the request in your wallet. Nothing was sent.';
  if (/insufficient funds|exceeds the balance|OutOfFunds/i.test(all)) return 'Your wallet needs more HYPE on Elysium for this, plus a little for gas.';
  if (/429|rate limit/i.test(all)) return "Elysium's RPC is busy. Wait a few seconds and try again.";
  if (/timed out|timeout/i.test(all)) return 'No receipt yet. Check the transaction in your wallet before you try again.';
  if (/Expired/.test(all)) return 'That price ran out. Try again for a fresh one.';
  if (/BelowAsk/.test(all)) return 'The vault is asking a little more than the market gives right now. The asking price keeps falling, so try again later.';
  if (/TooSoon/.test(all)) return 'There isn’t enough waiting in this pot to share out yet.';
  if (/NotAMontraCoin/.test(all)) return 'Twain only takes coins launched on Montra that pay their holders.';
  if (/^Nothing/.test(all)) return 'Nothing has built up yet. Payouts arrive over about an hour after the coin is traded.';
  if (/PartialFill/i.test(all)) return 'There isn’t enough of one of these coins for sale at that size. Try a smaller amount.';
  if (/Slipped|OverMax|Short|TooMuchRequested|TooLittle/.test(all)) return 'The price moved while you were deciding. Try again for a fresh quote.';
  if (err.shortMessage) return `Elysium refused this: ${err.shortMessage.slice(0, 140)}`;
  return err.message?.slice(0, 180) ?? 'That didn’t work. Try again.';
}
