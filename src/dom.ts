// Small helpers for building the page and writing numbers.
import { formatEther } from 'viem';

export const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
export type Kid = Node | string | null | false;
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<Omit<HTMLElementTagNameMap[K], 'style'>> & { class?: string } = {}, ...kids: Kid[]) {
  const node = document.createElement(tag);
  const { class: cls, ...rest } = props as { class?: string };
  if (cls) node.className = cls;
  Object.assign(node, rest);
  node.append(...kids.filter((k): k is Node | string => k !== null && k !== false));
  return node;
}
export const button = (label: string, onclick: () => void, cls = '') => el('button', { type: 'button', class: cls, onclick }, label);
export const rows = (list: [string, string][]) => el('dl', {}, ...list.map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', {}, v))));
export const link = (text: string, href: string) => el('a', { href, target: '_blank', rel: 'noopener' }, text);

export const usd = (n: number) => (n >= 1000 ? `$${Math.round(n).toLocaleString('en-US')}` : n >= 0.01 ? `$${n.toFixed(2)}` : n >= 0.0001 ? `$${n.toFixed(4)}` : n > 0 ? 'under $0.0001' : '$0');
export const units = (n: bigint, d = 18) => {
  const v = Number(n) / 10 ** d;
  return v >= 1000 ? Math.round(v).toLocaleString('en-US') : v === 0 ? '0' : v < 1e-6 ? 'under 0.000001' : String(Number(v.toPrecision(4)));
};
export const hype = (n: bigint) => (n < 10n ** 12n ? '0 HYPE' : `${units(n)} HYPE`);
export const num = (n: bigint, d = 18) => (d === 18 ? Number(formatEther(n)) : Number(n) / 10 ** d);
export const and = (list: string[]) => (list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);
export const span = (ms: number) => {
  const h = ms / 3.6e6;
  return h >= 48 ? `${Math.round(h / 24)} days` : `${Math.max(1, Math.round(h))} hours`;
};
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
