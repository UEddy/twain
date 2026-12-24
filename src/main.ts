import '@fontsource-variable/grenze-gotisch';
import '@fontsource-variable/schibsted-grotesk';
import './style.css';
import { formatEther, parseEther, parseEventLogs, isAddress, type Address } from 'viem';
import { asset, baskets, get, heldBy, history, noSnipeFee, quotes, searchCoins, topCoins, type Basket, type Coin } from './api.ts';
import { art, flatCoin, groundFor, shareCard, type Art } from './art.ts';
import { ADDR, NATIVE, allowSale, client, compositeAbi, factoryAbi, plan, recipe, restrikeTx, saleQuote, saleTx, same, splitTx, strikeTx, type Leg } from './chain.ts';
import { CoinStage } from './coin3d.ts';
import { twainName, twainSymbol } from './name.ts';
import { hypeShare, rehearse, share as shareBack, type Rehearsal } from './rehearse.ts';
import { pairKey, seam } from './seam.ts';
import { muted, play, toggleMute } from './sound.ts';
import * as wallet from './wallet.ts';

const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
type Kid = Node | string | null | false;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<Omit<HTMLElementTagNameMap[K], 'style'>> & { class?: string } = {}, ...kids: Kid[]) {
  const node = document.createElement(tag);
  const { class: cls, ...rest } = props as { class?: string };
  if (cls) node.className = cls;
  Object.assign(node, rest);
  node.append(...kids.filter((k): k is Node | string => k !== null && k !== false));
  return node;
}
const button = (label: string, onclick: () => void, cls = '') => el('button', { type: 'button', class: cls, onclick }, label);
const pct = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(Math.abs(n) < 10 ? 1 : 0)}%`;
const usd = (n: number) => (n >= 1000 ? `$${Math.round(n).toLocaleString('en-US')}` : n >= 1 ? `$${n.toFixed(2)}` : n >= 0.01 ? `$${n.toFixed(3)}` : n > 0 ? `$${n.toFixed(Math.min(20, 1 - Math.floor(Math.log10(n))))}` : '$0');
const hype = (n: bigint) => { if (n < 10n ** 12n) return '0 HYPE'; const v = Number(formatEther(n)); return `${v >= 100 ? v.toFixed(1) : v >= 0.001 ? Number(v.toPrecision(4)) : v.toFixed(6)} HYPE`; };
const units = (n: bigint, d = 18) => { const v = Number(n) / 10 ** d; return v >= 1000 ? Math.round(v).toLocaleString('en-US') : String(Number(v.toPrecision(4))); };

// ---------------------------------------------------------------- state
type Saved = { a: Coin; b: Coin; at: number };
type Real = { basket: Basket; pair: [Coin, Coin] };
let top: Coin[] = [];
let pair: [Coin, Coin] | null = null;
let arts: [Art, Art] | null = null;
let real: Real[] = [];
let mineReal: (Real & { shares: bigint })[] = [];
const saved: Record<string, Saved> = (() => { try { return JSON.parse(localStorage.getItem('twain.struck') ?? '{}'); } catch { return {}; } })();
const keep = () => localStorage.setItem('twain.struck', JSON.stringify(saved));
const key = () => pairKey(pair![0].address, pair![1].address);
const nameOf = (a: Coin, b: Coin) => twainName(a, b);

const press = $('press');
const coin = new CoinStage($('stage'));
const say = (text: string) => ($('status').textContent = text);

// ---------------------------------------------------------------- the page's two sides
let teeth: ReturnType<typeof seam> = [];
function layout() {
  const box = press.getBoundingClientRect();
  const [w, h] = [box.width, box.height];
  const up = $('say').getBoundingClientRect().bottom - box.top + (w < 760 ? 14 : 22);
  const down = Math.min($('acts').getBoundingClientRect().top, w < 900 ? $('half-a').getBoundingClientRect().top : Infinity) - box.top - 26;
  const r = Math.max(70, Math.min((down - up) / 2, w * (w < 760 ? 0.39 : 0.21)));
  coin.frame = { r, cy: (up + down) / 2 };
  if (pair) teeth = seam(key(), Math.ceil(Math.max(coin.frame.cy, h - coin.frame.cy) / r + 0.2));
  $<SVGSVGElement>('ground').setAttribute('viewBox', `0 0 ${w} ${h}`);
  coin.resize();
}
function ground() {
  if (!teeth.length) return;
  const w = press.clientWidth, h = press.clientHeight;
  const { r, cy } = coin.frame;
  for (const [id, side] of [['ground-a', -1], ['ground-b', 1]] as const) {
    const cut = teeth.map((p) => `${(w / 2 + p.x * r + side * coin.offset).toFixed(1)} ${(cy - p.y * r).toFixed(1)}`).join('L');
    const edge = side < 0 ? 0 : w;
    $(id).setAttribute('d', `M${cut}L${edge} -20L${edge} ${h + 900}Z`);
  }
}
coin.onGap = ground;
coin.onPulledTogether = () => void strike();
new ResizeObserver(layout).observe(press);

// ---------------------------------------------------------------- the press
let turn = 0;
async function load(a: Coin, b: Coin, struck = false) {
  const mine = ++turn;
  if (same(a.address, b.address)) return;
  const [x, y] = await Promise.all([art(a), art(b)]);
  if (mine !== turn) return;
  pair = [a, b];
  arts = [x, y];
  $('ground-a').style.fill = groundFor(x, 0);
  $('ground-b').style.fill = groundFor(y, 1);
  coin.setPair(x, y, key());
  half('half-a', a, 0);
  half('half-b', b, 1);
  const url = new URL(location.href);
  url.search = `?a=${a.address}&b=${b.address}`;
  url.hash = '';
  window.history.replaceState(null, '', url);
  struck ? coin.whole() : coin.reset();
  paint(struck ? 'whole' : 'apart');
  void chart();
  blankReceipt();
}
function half(id: string, c: Coin, slot: 0 | 1) {
  const move = c.change24hPct;
  $(id).replaceChildren(
    el('span', { class: 'ticker' }, c.symbol),
    el('span', { class: 'about' }, c.priceUsd ? `${usd(c.priceUsd)}${move !== null ? `, ${pct(move)} today` : ''}` : c.name),
    el('span', { class: 'swap' }, 'Change coin'),
  );
  $(id).setAttribute('aria-label', `${slot ? 'Right' : 'Left'} coin: ${c.symbol}. Change it.`);
  $(id).onclick = () => pick(slot);
}
const twin = () => real.filter((r) => even(r) && pairKey(r.pair[0].address, r.pair[1].address) === key()).sort((x, y) => (y.basket.heldUsd ?? 0) - (x.basket.heldUsd ?? 0))[0];

function paint(stage: 'apart' | 'moving' | 'whole') {
  press.dataset['stage'] = stage;
  const [a, b] = pair!;
  const name = nameOf(a, b);
  const there = twin();
  if (stage === 'whole') {
    $('title').textContent = name;
    $('sub').textContent = verdict(a, b) + (there ? ` This pair is already on Elysium as ${there.basket.symbol}.` : '');
    $('acts').replaceChildren(
      button('Strike it for real', () => void openMint(), 'solid'),
      button('Share', () => void share(), 'outline'),
      button('Split', () => void split(), 'outline'),
      button('New pair', () => void shuffle(), 'outline'),
    );
  } else {
    $('title').textContent = 'Strike two coins into one';
    $('sub').textContent = 'Can’t pick just one Montra coin? Hold two in one real token, half of each. Split it whenever you like and take both halves back, or HYPE.';
    $('acts').replaceChildren(button('Strike', () => void strike(), 'solid big'), button('New pair', () => void shuffle(), 'outline big'));
  }
  $('acts').inert = stage === 'moving';
  layout();
}
function verdict(a: Coin, b: Coin) {
  const [x, y] = [a.change24hPct, b.change24hPct];
  const base = `Half ${a.symbol}, half ${b.symbol}.`;
  if (x === null || y === null || Math.abs(x - y) < 0.05) return base;
  const better = x > y ? a : b;
  const move = Math.max(x, y);
  return `${base} ${better.symbol} is the better half today, ${move >= 0 ? `up ${move.toFixed(1)}%` : `down only ${Math.abs(move).toFixed(1)}%`}.`;
}

async function strike() {
  if (!pair || coin.stage !== 'apart') return;
  const [a, b] = pair;
  const mine = turn;
  $('acts').inert = true;
  await coin.strike(() => {
    play('strike');
    navigator.vibrate?.(30);
    const fresh = !saved[key()];
    saved[key()] ??= { a, b, at: Date.now() };
    keep();
    paint('whole');
    say(`Struck ${nameOf(a, b)}, half ${a.symbol} and half ${b.symbol}.${fresh ? ' Added to your coins.' : ''}`);
    counts();
    drawMap();
    void tray();
  });
  if (mine === turn) $('acts').inert = false;
}
async function split() {
  if (coin.stage !== 'whole') return;
  await coin.split(() => play('split'));
  paint('apart');
  say(`Split back into ${pair![0].symbol} and ${pair![1].symbol}.`);
  $('acts').querySelector('button')?.focus({ preventScroll: true });
}
async function shuffle() {
  if (coin.stage === 'moving' || top.length < 2) return;
  const all = top.flatMap((a, i) => top.slice(i + 1).map((b) => [a, b] as const));
  const fresh = all.filter(([a, b]) => !saved[pairKey(a.address, b.address)] && a.imageUrl && b.imageUrl);
  const from = fresh.length ? fresh : all;
  const [a, b] = from[Math.floor(Math.random() * from.length)]!;
  await (Math.random() < 0.5 ? load(a, b) : load(b, a));
  $('acts').querySelector('button')?.focus({ preventScroll: true });
}
$('stage').tabIndex = 0;
$('stage').setAttribute('role', 'img');
$('stage').setAttribute('aria-label', 'The coin. Drag the halves together to strike, or drag the coin to turn it. Enter strikes, arrow keys turn it.');
$('stage').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && coin.stage === 'apart') { e.preventDefault(); void strike(); }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); coin.turn(e.key === 'ArrowLeft' ? -Math.PI : Math.PI); }
});

// ---------------------------------------------------------------- share
/** Opens on the finished coin, not the two halves. */
function shareLink() {
  const url = new URL(location.href);
  url.hash = '';
  url.searchParams.set('struck', '1');
  return url.href;
}
async function share() {
  const [a, b] = pair!;
  const name = nameOf(a, b);
  const canvas = await shareCard(a, b, name, [`Half ${a.symbol}, half ${b.symbol}.`, 'Strike your own on Twain.']);
  const blob = await new Promise<Blob>((ok) => canvas.toBlob((x) => ok(x!), 'image/png'));
  const file = new File([blob], `${name.toLowerCase()}.png`, { type: 'image/png' });
  const text = `I struck ${name}: half ${a.symbol}, half ${b.symbol}.`;
  if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
    await navigator.share({ files: [file], text, url: shareLink() }).catch(() => {});
    return;
  }
  const link = el('a', { href: URL.createObjectURL(blob), download: file.name });
  link.click();
  window.open(`https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(shareLink())}`, '_blank', 'noopener');
  say('Saved the picture. Attach it to your post.');
}

// ---------------------------------------------------------------- the trip with no wallet, for judges
let running = 0;
const runs = () => [$<HTMLButtonElement>('run-one'), $<HTMLButtonElement>('run-ten')];
const busyRuns = (on: boolean) => runs().forEach((b) => (b.disabled = on));
const rows = (list: [string, string][]) => el('dl', {}, ...list.map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', {}, v))));
async function heading(a: Coin, b: Coin, note: string) {
  return el('div', { class: 'head' }, await flatCoin(a, b, 76), el('div', {}, el('b', {}, nameOf(a, b)), el('span', {}, note)));
}
function blankReceipt() {
  const run = ++running;
  const [a, b] = pair!;
  busyRuns(false);
  $('run-one').textContent = `Simulate ${nameOf(a, b)}`;
  void heading(a, b, `Half ${a.symbol}, half ${b.symbol}`).then((head) => {
    if (run === running) $('receipt').replaceChildren(head, rows([['Spend', '0.05 HYPE, pretend'], ['Strike', 'Not run yet'], ['Split', 'Not run yet'], ['Comes back', 'Run it and see'], ['Or split into HYPE', 'Run it and see']]));
  });
}
async function runOne() {
  const run = ++running;
  const [a, b] = pair!;
  busyRuns(true);
  const head = await heading(a, b, 'Running on live Elysium');
  $('receipt').replaceChildren(head, rows([['Spend', '0.05 HYPE, pretend'], ['Strike', 'Running'], ['Split', 'Waiting'], ['Comes back', 'Waiting']]));
  try {
    const r = await rehearse(a, b, '0.05');
    if (run !== running) return;
    $('receipt').replaceChildren(await heading(a, b, `Simulated at Elysium block ${r.block.toLocaleString('en-US')}`), receiptRows(r), el('p', {}, 'Taking HYPE pays a little less because each coin’s pool charges a trading fee, once when you buy and again when you sell. A wallet would sign these same steps. This run was only simulated, so no coin was minted.'));
    say(`Simulated ${nameOf(a, b)}. ${r.sides.map((s) => `${shareBack(s).toFixed(1)}% of ${s.symbol} came back`).join(' and ')}.`);
  } catch (e) {
    if (run === running) $('receipt').replaceChildren(await heading(a, b, 'This one didn’t run'), el('p', {}, wallet.explain(e)));
  }
  if (run === running) busyRuns(false);
}
const receiptRows = (r: Rehearsal) => rows([
  ['Spend', `${hype(r.cost)}, pretend`],
  ['Bought', r.sides.map((s) => `${units(s.put, s.decimals)} ${s.symbol}`).join(' and ')],
  ['Struck', `One transaction, ${r.gas.toLocaleString('en-US')} gas`],
  ['Coin received', `${Number(formatEther(r.coin))} at ${r.composite.slice(0, 6)}…${r.composite.slice(-4)}`],
  ...r.sides.map((s): [string, string] => [`${s.symbol} returned`, `${units(s.back, s.decimals)} (${shareBack(s).toFixed(1)}%)`]),
  ['Or split into HYPE', `${hype(r.hype)} (${hypeShare(r).toFixed(1)}%)`],
  ...(r.earns.length ? [['Collects holder rewards', `From ${r.earns.join(' and ')}`] as [string, string]] : []),
]);
async function runTen() {
  const run = ++running;
  busyRuns(true);
  const all = top.flatMap((a, i) => top.slice(i + 1).map((b) => [a, b] as [Coin, Coin])).sort(() => Math.random() - 0.5).slice(0, 10);
  const got = new Map<number, string>();
  let worked = 0, low = 100;
  const paintTen = () => run === running && $('receipt').replaceChildren(
    el('div', { class: 'head' }, el('div', {}, el('b', {}, got.size < 10 ? `${got.size} of 10 done` : `${worked} of 10 struck and split`), el('span', {}, got.size < 10 ? 'Running on live Elysium' : worked ? `${low.toFixed(1)}% of each side came back` : 'None ran. Try again in a minute.'))),
    rows(all.map(([a, b], i) => [`${a.symbol} and ${b.symbol}`, got.get(i) ?? 'Waiting'])));
  paintTen();
  const queue = all.map((_, i) => i);
  await Promise.all([0, 1, 2].map(async () => {
    for (let i = queue.shift(); i !== undefined && run === running; i = queue.shift()) {
      try {
        const r = await rehearse(...all[i]!, '0.05');
        const least = Math.min(...r.sides.map(shareBack));
        worked++;
        low = Math.min(low, least);
        got.set(i, `${least.toFixed(1)}% back`);
      } catch { got.set(i, 'Didn’t run'); }
      paintTen();
    }
  }));
  if (run === running) { busyRuns(false); say(`${worked} of 10 random pairs struck and split.`); }
}
$('watch').onclick = () => { $<HTMLDialogElement>('film').showModal(); void $<HTMLVideoElement>('film-video').play().catch(() => {}); };
$('film').addEventListener('close', () => $<HTMLVideoElement>('film-video').pause());
$('run-one').onclick = () => void runOne();
$('run-ten').onclick = () => void runTen();

// ---------------------------------------------------------------- how the pair has moved
async function chart() {
  const [a, b] = pair!;
  const mine = turn;
  const box = $('moves');
  const [x = [], y = []] = await Promise.all([a, b].map((c) => history(c.address, 49).catch((): Awaited<ReturnType<typeof history>> => [])));
  if (mine !== turn) return;
  const from = Math.max(x[0]?.t ?? Infinity, y[0]?.t ?? Infinity);
  const to = Math.max(x.at(-1)?.t ?? 0, y.at(-1)?.t ?? 0);
  if (!Number.isFinite(from) || to - from < 6 * 3600e3) { box.hidden = true; return; }
  const at = (s: typeof x, t: number) => s.filter((p) => p.t <= t).at(-1)?.usd ?? s[0]!.usd;
  const steps = Array.from({ length: Math.round((to - from) / 3600e3) + 1 }, (_, i) => from + i * 3600e3);
  const rel = (s: typeof x) => steps.map((t) => (at(s, t) / at(s, from) - 1) * 100);
  const [pa, pb] = [rel(x), rel(y)];
  const both = pa.map((v, i) => (v + pb[i]!) / 2);
  const hours = steps.length - 1;
  const span = hours >= 47 ? 'two days' : `${hours} hours`;
  const end = both.at(-1)!;
  box.hidden = false;
  $('moves-title').textContent = `If you had struck ${nameOf(a, b)} ${span} ago`;
  $('moves-text').textContent = `$100 in would be ${usd(100 + end)} now, before trading fees. ${a.symbol} moved ${pct(pa.at(-1)!)} and ${b.symbol} moved ${pct(pb.at(-1)!)}.`;
  const [W, H, pad] = innerWidth < 600 ? [400, 230, 104] : [720, 300, 112];
  const every = [...pa, ...pb];
  const [lo, hi] = [Math.min(0, ...every), Math.max(0, ...every)];
  const px = (i: number) => (i / hours) * (W - pad);
  const py = (v: number) => 16 + (1 - (v - lo) / (hi - lo || 1)) * (H - 32);
  const line = (s: number[]) => s.map((v, i) => `${i ? 'L' : 'M'}${px(i).toFixed(1)} ${py(v).toFixed(1)}`).join('');
  const ends = [{ n: a.symbol, v: pa.at(-1)!, c: arts![0].deep }, { n: b.symbol, v: pb.at(-1)!, c: arts![1].deep }, { n: nameOf(a, b), v: end, c: '#1d1c38' }]
    .map((e) => ({ ...e, y: py(e.v) })).sort((p, q) => p.y - q.y);
  ends.forEach((e, i) => { if (i) e.y = Math.max(e.y, ends[i - 1]!.y + 17); });
  const over = Math.max(0, ends.at(-1)!.y - (H - 6));
  ends.forEach((e) => (e.y -= over));
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `${a.symbol} ${pct(pa.at(-1)!)}, ${b.symbol} ${pct(pb.at(-1)!)}, the two together ${pct(end)} over ${span}`);
  const add = (tag: string, attrs: Record<string, string | number>, text?: string) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    if (text) n.textContent = text;
    svg.append(n);
  };
  add('line', { x1: 0, x2: W - pad, y1: py(0), y2: py(0), class: 'zero' });
  add('path', { d: line(pa), stroke: arts![0].deep, class: 'side' });
  add('path', { d: line(pb), stroke: arts![1].deep, class: 'side' });
  add('path', { d: line(both), class: 'both' });
  for (const e of ends) {
    add('circle', { cx: W - pad + 8, cy: e.y, r: 4, fill: e.c });
    add('text', { x: W - pad + 17, y: e.y + 4.5 }, e.n.length > 10 ? `${e.n.slice(0, 9)}…` : e.n);
  }
  $('chart').replaceChildren(svg);
}

// ---------------------------------------------------------------- picking a coin
let slot: 0 | 1 = 0;
function pick(which: 0 | 1) {
  slot = which;
  $<HTMLInputElement>('search').value = '';
  $('picker-title').textContent = `Pick the ${which ? 'right' : 'left'} half`;
  results(top);
  $<HTMLDialogElement>('picker').showModal();
}
function results(list: Coin[]) {
  const other = pair?.[slot ? 0 : 1];
  $('results').replaceChildren(...(list.length ? list : []).filter((c) => !other || !same(c.address, other.address)).map((c) => el('li', {}, el('button', {
    type: 'button',
    onclick: () => {
      $<HTMLDialogElement>('picker').close();
      void (slot ? load(pair![0], c) : load(c, pair![1]));
    },
  }, thumb(c), el('b', {}, c.symbol), el('span', {}, [c.listed ? 'Listed by Montra' : top.some((t) => same(t.address, c.address)) ? 'Busiest 50' : '', c.marketCapUsd ? `${usd(c.marketCapUsd)} cap` : '', c.holders ? `${c.holders.toLocaleString('en-US')} holders` : '', c.name].filter(Boolean).join(', '))))));
  if (!list.length) $('results').replaceChildren(el('li', { class: 'none' }, 'No Montra coin matches that. Try its ticker or paste its address.'));
}
function thumb(c: Coin) {
  const img = el('img', { alt: '', loading: 'lazy', width: 40, height: 40 });
  if (c.imageUrl) img.src = c.imageUrl;
  img.onerror = () => img.removeAttribute('src');
  return img;
}
let typing = 0;
$<HTMLInputElement>('search').addEventListener('input', (e) => {
  const q = (e.target as HTMLInputElement).value.trim();
  clearTimeout(typing);
  if (!q) return results(top);
  typing = window.setTimeout(async () => {
    const list = await searchCoins(q).catch(() => []);
    if ($<HTMLInputElement>('search').value.trim() === q) results(list);
  }, 220);
});
for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });

// ---------------------------------------------------------------- the map of pairs
const map = $<HTMLCanvasElement>('map');
let spot: [number, number] | null = null;
const grounds = new Map<string, string>();
function mapGeometry() {
  const n = top.length, w = map.clientWidth;
  const step = w / n; // a diamond grid: column i-j across, row i+j up
  return { n, w, step, h: (n * step) / 2 + step };
}
function drawMap() {
  const { n, w, step, h } = mapGeometry();
  if (!n || !w) return;
  const dpr = Math.min(devicePixelRatio, 2);
  map.style.height = `${h}px`;
  [map.width, map.height] = [w * dpr, h * dpr];
  const ctx = map.getContext('2d')!;
  ctx.scale(dpr, dpr);
  const onchain = new Set(real.map((r) => pairKey(r.pair[0].address, r.pair[1].address)));
  const d = step / 2;
  // Struck pairs go on top so their larger diamonds aren't covered.
  const cells = Array.from({ length: n }, (_, i) => Array.from({ length: n - i - 1 }, (_, q) => [i, i + 1 + q] as const)).flat();
  const rank = ([i, j]: readonly [number, number]) => (spot?.[0] === i && spot[1] === j ? 2 : saved[pairKey(top[i]!.address, top[j]!.address)] || onchain.has(pairKey(top[i]!.address, top[j]!.address)) ? 1 : 0);
  for (const [i, j] of cells.sort((x, y) => rank(x) - rank(y))) {
    const [cx, cy] = [((i + j + 1) / 2) * step, h - step * 0.5 - ((j - i) / 2) * step];
    const k = pairKey(top[i]!.address, top[j]!.address);
    const lit = !!saved[k] || onchain.has(k);
    const active = spot?.[0] === i && spot[1] === j;
    const s = active ? d * 2.1 : lit ? d * 1.35 : d * 0.86;
    const [ca, cb] = [grounds.get(top[i]!.address) ?? '#c9cfd2', grounds.get(top[j]!.address) ?? '#c9cfd2'];
    for (const [side, c] of [[-1, ca], [1, cb]] as const) {
      ctx.globalAlpha = lit || active ? 1 : 0.62;
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.moveTo(cx, cy - s);
      ctx.lineTo(cx + side * s, cy);
      ctx.lineTo(cx, cy + s);
      ctx.fill();
    }
    if (lit || active) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#1d1c38';
      ctx.lineWidth = active ? 2 : Math.max(1, step * 0.09);
      ctx.beginPath();
      ctx.moveTo(cx, cy - s); ctx.lineTo(cx + s, cy); ctx.lineTo(cx, cy + s); ctx.lineTo(cx - s, cy); ctx.closePath();
      ctx.stroke();
    }
  }
}
function hit(e: { clientX: number; clientY: number }): [number, number] | null {
  const { n, step, h } = mapGeometry();
  const box = map.getBoundingClientRect();
  const sum = ((e.clientX - box.left) / step) * 2 - 1, diff = ((h - step * 0.5 - (e.clientY - box.top)) / step) * 2;
  const i = Math.round((sum - diff) / 2);
  const j = Math.round((sum + diff) / 2);
  return i >= 0 && j < n && j > i ? [i, j] : null;
}
function aim(to: [number, number] | null) {
  if (to?.[0] === spot?.[0] && to?.[1] === spot?.[1]) return;
  spot = to;
  drawMap();
  if (!to) return;
  const [a, b] = [top[to[0]]!, top[to[1]]!];
  const k = pairKey(a.address, b.address);
  const chain = real.find((r) => pairKey(r.pair[0].address, r.pair[1].address) === k);
  $('readout').textContent = `${a.symbol} and ${b.symbol} make ${nameOf(a, b)}. ${chain ? `Already on Elysium as ${chain.basket.symbol}.` : saved[k] ? 'You struck this one.' : 'Not struck yet.'}`;
}
const toPress = async ([i, j]: [number, number]) => {
  document.documentElement.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  await load(top[i]!, top[j]!);
};
map.addEventListener('pointermove', (e) => aim(hit(e)));
map.addEventListener('click', (e) => { const at = hit(e); if (at) { aim(at); void toPress(at); } });
map.addEventListener('keydown', (e) => {
  const [i, j] = spot ?? [0, 1];
  const to = { ArrowRight: [i + 1, j + 1], ArrowLeft: [i - 1, j - 1], ArrowUp: [i, j + 1], ArrowDown: [i, j - 1] }[e.key];
  if (to) { e.preventDefault(); if (to[0]! >= 0 && to[1]! < top.length && to[1]! > to[0]!) aim(to as [number, number]); }
  if (e.key === 'Enter' && spot) void toPress(spot);
});
new ResizeObserver(() => drawMap()).observe(map.parentElement!);
function counts() {
  const all = (top.length * (top.length - 1)) / 2;
  $('pairs-title').textContent = `${all.toLocaleString('en-US')} pairs`;
  const n = Object.keys(saved).length;
  $('pairs-text').textContent = `Each diamond is one pair from today’s ${top.length} busiest Montra coins. ${n ? `You’ve struck ${n}.` : 'Strike a pair and its diamond fills with both colours.'}`;
}

// ---------------------------------------------------------------- coins you have
async function card(a: Coin, b: Coin, name: string, note: string, acts: Kid[]) {
  const pic = el('button', { type: 'button', class: 'pic', onclick: () => { document.documentElement.scrollTo({ top: 0, behavior: 'smooth' }); void load(a, b, true); } }, await flatCoin(a, b, 148));
  pic.setAttribute('aria-label', `Put ${name} in the press`);
  return el('li', {}, pic, el('b', {}, name), el('span', {}, note), ...acts);
}
let trayRun = 0;
/** What a coin in the wallet is worth now, and which half is carrying it. */
function worth(r: Real & { shares: bigint }) {
  const v = r.basket.value;
  if (!v?.usd) return `${r.pair[0].symbol} and ${r.pair[1].symbol}, in your wallet`;
  const lead = legOf(r, 0) >= legOf(r, 1) ? 0 : 1;
  const day = v.change24hPct;
  return `Worth ${usd(v.usd * Number(formatEther(r.shares)))}${day == null ? '' : `, ${day < 0 ? 'down' : 'up'} ${Math.abs(day).toFixed(1)}% today`}. ${r.pair[lead].symbol} is ${Math.round(legOf(r, lead) / 100)}% of it.`;
}
async function tray() {
  const mine = ++trayRun;
  const list = Object.values(saved).sort((x, y) => y.at - x.at).slice(0, 24);
  const held = await Promise.all(mineReal.map((r) => card(...r.pair, r.basket.name, worth(r), [button('Split it', () => void openSplit(r), 'outline small')])));
  const free = await Promise.all(list.map(({ a, b }) => card(a, b, nameOf(a, b), `${a.symbol} and ${b.symbol}`, [])));
  if (mine !== trayRun) return;
  $('mine').replaceChildren(...held, ...free);
  $('coins-text').textContent = held.length || free.length
    ? 'Coins you strike for fun are kept on this device. Coins you strike for real are in your wallet.'
    : 'Nothing here yet. Strike a pair and it lands in this tray.';
}
/** Montra has no route to some coins, and then nobody can strike more of a composite holding them from HYPE. */
const recipeOf = (r: Real) => get<{ value: { hype: string | null } | null; recipe: { address: Address; route: { hops: Leg['hops'] } | null }[] }>(`/composites/${r.basket.address}`, 60_000);
const canBuy = (r: Real) => recipeOf(r).then((d) => d.recipe.every((l) => same(l.address, ADDR.whype) || !!l.route?.hops.length), () => false);
async function shelf() {
  const listed = real.filter((r) => even(r) && (r.basket.heldUsd ?? 0) >= 0.1).slice(0, 12);
  const buyable = await Promise.all(listed.map(canBuy));
  const items = await Promise.all(listed.filter((_, i) => buyable[i]).map((r) => card(...r.pair, r.basket.name, `${mix(r)}, ${usd(r.basket.heldUsd!)} inside`, [])));
  $('real-title').hidden = $('real-text').hidden = !items.length;
  $('real').replaceChildren(...items);
}
/** A basket is a twain when it holds exactly two coins, ignoring specks kept only to receive rewards. */
function asPair(basket: Basket, _i?: unknown, _all?: unknown, mine = false): Real[] {
  const big = basket.legs.filter((l) => l.weightBps > 20);
  // In your own wallet a half that has fallen to nothing still counts, or the coin would lose its Split button.
  const core = mine && big.length < 2 ? [...basket.legs].sort((x, y) => y.weightBps - x.weightBps).slice(0, 2) : big;
  if (core.length !== 2) return [];
  const coinOf = (l: Basket['legs'][number]): Coin => top.find((c) => same(c.address, l.address)) ?? { address: l.address, symbol: l.symbol, name: l.symbol, imageUrl: l.imageUrl, priceUsd: null, marketCapUsd: null, volume24hUsd: null, change24hPct: null, holders: 0, launchedAt: 0 };
  return [{ basket, pair: [coinOf(core[0]!), coinOf(core[1]!)] }];
}
const legOf = (r: Real, i: 0 | 1) => r.basket.legs.find((l) => same(l.address, r.pair[i].address))!.weightBps;
/** Prices drift, so a pair struck half and half can lean. Past three to one it was never a pair of halves. */
const even = (r: Real) => Math.min(legOf(r, 0), legOf(r, 1)) >= 2500;
const mix = (r: Real) => `${Math.round(legOf(r, 0) / 100)}% ${r.pair[0].symbol}, ${Math.round(legOf(r, 1) / 100)}% ${r.pair[1].symbol}`;
async function refreshReal() {
  real = (await baskets()).flatMap(asPair).sort((x, y) => (y.basket.heldUsd ?? 0) - (x.basket.heldUsd ?? 0));
}
async function refreshMine() {
  const me = wallet.account;
  mineReal = [];
  if (me) {
    // Ask the chain what the wallet holds, so a coin struck a second ago shows up.
    const own = JSON.parse(localStorage.getItem('twain.made') ?? '[]') as Basket[];
    const held = await heldBy(me).catch(() => []);
    const list = [...held, ...own, ...real.map((r) => r.basket)].filter((x, i, all) => all.findIndex((y) => same(y.address, x.address)) === i).flatMap((x) => asPair(x, 0, 0, true));
    const shares = await client.multicall({ contracts: list.map((r) => ({ address: r.basket.address, abi: compositeAbi, functionName: 'balanceOf', args: [me] }) as const) }).catch(() => []);
    if (!same(me, wallet.account ?? '')) return;
    mineReal = list.flatMap((r, i) => { const s = shares[i]; return s?.status === 'success' && s.result > 0n ? [{ ...r, shares: s.result as bigint }] : []; });
  }
  await tray();
}

// ---------------------------------------------------------------- striking for real
type Quote = { legs: Leg[]; spend: bigint };
let spend = '0.05';
let quoting = 0;
async function openMint() {
  if (!wallet.account && !(await chooseWallet())) return;
  $<HTMLDialogElement>('mint').showModal();
  await mintBody();
}
const NOT_AN_ADDRESS = 'That isn’t a full wallet address. It starts with 0x and has 42 characters.';
/** The optional "for someone else" part of striking. `to` is the wallet the coin goes to, or null when the address is wrong. */
function gifting(changed: () => void) {
  const friend = el('input', { id: 'friend', autocomplete: 'off', spellcheck: false, placeholder: '0x…', oninput: changed });
  const field = el('div', { hidden: true }, el('label', { htmlFor: 'friend' }, 'Their wallet address on Elysium'), friend);
  const whose = el('span', {}, 'your');
  const toggle = button('Strike it for someone else', () => {
    field.hidden = !field.hidden;
    toggle.textContent = field.hidden ? 'Strike it for someone else' : 'Keep it myself';
    whose.textContent = field.hidden ? 'your' : 'their';
    changed();
    if (!field.hidden) friend.focus();
  }, 'link');
  const to = (): Address | null => {
    if (field.hidden) return wallet.account!;
    const typed = friend.value.trim();
    if (isAddress(typed) && !same(typed, NATIVE)) return typed;
    friend.focus();
    return null;
  };
  return { field, toggle, whose, to };
}
/** A pair that's already on Elysium gets more of the same coin. Only a new pair, or someone who asks, gets a new one. */
async function mintBody(fresh = false) {
  const [a, b] = pair!;
  const known = twin();
  const there = known && (await canBuy(known)) ? known : undefined;
  if (there && !fresh) return openMore(there);
  const name = el('input', { value: nameOf(a, b), maxLength: 24, id: 'coin-name', autocomplete: 'off' });
  const amount = el('input', { value: spend, id: 'amount', inputMode: 'decimal', autocomplete: 'off' });
  const gift = gifting(() => (note.textContent = ''));
  const terms = el('div', { class: 'terms' });
  const go = el('button', { type: 'button', class: 'solid wide', disabled: true }, 'Getting a price');
  const note = el('p', { class: 'note' });
  note.setAttribute('role', 'status');
  let quote: Quote | null = null;

  const price = async () => {
    const run = ++quoting;
    quote = null;
    go.disabled = true;
    go.textContent = 'Getting a price';
    note.textContent = '';
    let wei: bigint;
    try { wei = parseEther(amount.value.trim() as `${number}`); if (wei <= 0n) throw 0; } catch { note.textContent = 'Enter an amount of HYPE, such as 0.05.'; go.textContent = 'Strike'; return; }
    spend = amount.value.trim();
    try {
      const [A, B, Q, bal] = await Promise.all([asset(a.address, a.symbol), asset(b.address, b.symbol), quotes(), client.getBalance({ address: wallet.account! }), noSnipeFee([a, b])]);
      if (!A || !B) throw new Error(`Montra has no route to ${A ? b.symbol : a.symbol} yet. Try another pair.`);
      if (A.blocked || B.blocked) throw new Error(`Montra has paused ${A.blocked ? a.symbol : b.symbol} in composites. Try another pair.`);
      const legs = await plan(recipe(A, B, (z) => Q.find((q) => same(q.address, z))), wei);
      if (run !== quoting) return;
      const cost = legs.reduce((s, l) => s + l.cost, 0n), max = legs.reduce((s, l) => s + l.max, 0n);
      const sides = [a, b].map((c) => ({ c, leg: legs.find((l) => same(l.address, c.address))!, dec: same(c.address, a.address) ? A.decimals : B.decimals }));
      terms.replaceChildren(el('dl', {},
        ...sides.map(({ c, leg, dec }) => el('div', {}, el('dt', {}, `Half ${c.symbol}`), el('dd', {}, units(leg.units, dec)))),
        el('div', {}, el('dt', {}, 'You pay'), el('dd', {}, hype(cost))),
        el('div', {}, el('dt', {}, 'At most, if prices move'), el('dd', {}, hype(max))),
      ));
      if (bal < max + 2n * 10n ** 15n) {
        go.textContent = 'Not enough HYPE';
        note.replaceChildren(`This wallet holds ${hype(bal)} on Elysium. `, el('a', { href: 'https://montramarkets.xyz/bridge', target: '_blank', rel: 'noopener' }, 'Bring HYPE over from HyperEVM'), ', then come back.');
        return;
      }
      quote = { legs, spend: wei };
      go.disabled = false;
      go.textContent = `Strike for ${hype(cost)}`;
    } catch (e) {
      if (run !== quoting) return;
      go.textContent = 'Strike';
      note.textContent = wallet.explain(e);
    }
  };
  go.onclick = async () => {
    if (!quote) return;
    const q = quote;
    const to = gift.to();
    if (!to) { note.textContent = NOT_AN_ADDRESS; return; }
    go.disabled = true;
    try {
      go.textContent = 'Checking it on Elysium';
      const title = name.value.trim() || nameOf(a, b);
      const tx = await strikeTx(wallet.account!, title, twainSymbol(title) || 'TWAIN', q.legs, client, undefined, to);
      go.textContent = 'Confirm in your wallet';
      const receipt = await wallet.send(tx, () => (go.textContent = 'Striking'));
      const made = parseEventLogs({ abi: factoryAbi, eventName: 'CompositeCreated', logs: receipt.logs.filter((l) => same(l.address, ADDR.factory)) })[0];
      const address = made?.args.composite ?? tx.composite;
      const own = JSON.parse(localStorage.getItem('twain.made') ?? '[]') as Basket[];
      const legsOf = (c: Coin) => ({ address: c.address, symbol: c.symbol, kind: 'launch', weightBps: 5000, imageUrl: c.imageUrl });
      own.unshift({ address, name: title, symbol: twainSymbol(title), creator: wallet.account!, createdAt: Date.now(), holders: 1, heldUsd: null, supply: '1000000000000000000', value: null, legs: [legsOf(a), legsOf(b)] });
      localStorage.setItem('twain.made', JSON.stringify(own));
      done(title, address, receipt.transactionHash, a, b, same(to, wallet.account!) ? null : to);
      void refreshMine();
    } catch (e) {
      note.textContent = wallet.explain(e);
      go.disabled = false;
      go.textContent = 'Try again';
    }
  };
  let wait = 0;
  amount.oninput = () => { clearTimeout(wait); wait = window.setTimeout(price, 350); };
  $('mint-body').replaceChildren(
    el('p', {}, `One transaction buys half ${a.symbol} and half ${b.symbol}, seals them in a new coin and puts it in `, gift.whose, ' wallet.'),
    el('label', { htmlFor: 'coin-name' }, 'Name'), name,
    el('label', { htmlFor: 'amount' }, 'HYPE to spend'), amount,
    el('div', { class: 'chips' }, ...['0.01', '0.05', '0.25', '1'].map((v) => button(v, () => { amount.value = v; void price(); }, 'outline small'))),
    gift.field, el('p', { class: 'note' }, gift.toggle),
    terms, go, note,
    there ? el('p', { class: 'note' }, `Someone already struck this pair as ${there.basket.symbol}. `, button(`Strike more ${there.basket.symbol} instead`, () => void openMore(there), 'link')) : '',
    el('p', { class: 'fine' }, `Each coin’s own pool takes a trading fee${a.totalFeePips && b.totalFeePips ? `: ${a.totalFeePips / 1e4}% for ${a.symbol}, ${b.totalFeePips / 1e4}% for ${b.symbol}` : ''}. Twain adds nothing.`),
  );
  await price();
}
function done(title: string, address: Address, hash: string, a: Coin, b: Coin, friend: Address | null = null) {
  play('strike');
  $('mint-title').textContent = friend ? `${title} is theirs` : `${title} is yours`;
  const slotFor = el('div', { class: 'made' });
  void flatCoin(a, b, 200).then((c) => slotFor.append(c));
  $('mint-body').replaceChildren(slotFor,
    el('p', {}, friend
      ? `It holds real ${a.symbol} and ${b.symbol}, and it’s in ${friend.slice(0, 6)}…${friend.slice(-4)} now. When they connect that wallet here, they can split it for both coins or for HYPE.`
      : `It holds real ${a.symbol} and ${b.symbol}, and it’s in your wallet now. Split it any time from Your coins, for both coins or for HYPE.`),
    el('p', { class: 'links' }, el('a', { href: `https://composites.montramarkets.xyz/c/${address}`, target: '_blank', rel: 'noopener' }, 'See it on Montra'), el('a', { href: `https://elysium.kinetiq.xyz/tx/${hash}`, target: '_blank', rel: 'noopener' }, 'See the transaction')),
    button('Share it', () => void share(), 'solid wide'));
  $<HTMLDialogElement>('mint').addEventListener('close', () => ($('mint-title').textContent = 'Strike it for real'), { once: true });
}

/** Buy into a pair somebody already struck, at whatever mix it holds now. */
async function openMore(r: Real) {
  const amount = el('input', { value: spend, id: 'amount', inputMode: 'decimal', autocomplete: 'off' });
  const terms = el('div', { class: 'terms' });
  const go = el('button', { type: 'button', class: 'solid wide', disabled: true }, 'Getting a price');
  const note = el('p', { class: 'note' });
  note.setAttribute('role', 'status');
  const gift = gifting(() => (note.textContent = ''));
  type Priced = { routes: Leg['hops'][]; shares: bigint; budget: bigint };
  let priced: Priced | null = null;
  const price = async () => {
    const run = ++quoting;
    priced = null;
    go.disabled = true;
    go.textContent = 'Getting a price';
    note.textContent = '';
    let wei: bigint;
    try { wei = parseEther(amount.value.trim() as `${number}`); if (wei <= 0n) throw 0; } catch { note.textContent = 'Enter an amount of HYPE, such as 0.05.'; go.textContent = 'Strike'; return; }
    spend = amount.value.trim();
    try {
      const me = wallet.account!;
      const [detail, onchain, bal] = await Promise.all([recipeOf(r), client.readContract({ address: r.basket.address, abi: compositeAbi, functionName: 'assets' }), client.getBalance({ address: me }), noSnipeFee(r.pair)]);
      const each = Number(detail.value?.hype);
      if (!each) throw new Error('Montra has no price for this coin right now, so Twain can’t size it.');
      let shares = (wei * 10n ** 18n) / parseEther(each.toFixed(18) as `${number}`);
      const routes = onchain.map((x) => detail.recipe.find((l) => same(l.address, x))?.route?.hops ?? []);
      // The listed value leaves out rewards already inside, so ask what a first guess really costs, then size it to the HYPE asked for.
      const guess = await restrikeTx(me, r.basket.address, routes, shares, wei * 20n);
      shares = (shares * wei) / guess.spent;
      const tx = await restrikeTx(me, r.basket.address, routes, shares, wei * 2n);
      if (run !== quoting) return;
      const row = (k: string, v: string) => el('div', {}, el('dt', {}, k), el('dd', {}, v));
      terms.replaceChildren(el('dl', {}, row('You get', `${units(shares)} ${r.basket.symbol}`), row('You pay', hype(tx.spent)), row('At most, if prices move', hype(tx.value))));
      if (bal < tx.value + 2n * 10n ** 15n) {
        go.textContent = 'Not enough HYPE';
        note.replaceChildren(`This wallet holds ${hype(bal)} on Elysium. `, el('a', { href: 'https://montramarkets.xyz/bridge', target: '_blank', rel: 'noopener' }, 'Bring HYPE over from HyperEVM'), ', then come back.');
        return;
      }
      priced = { routes, shares, budget: wei * 2n };
      go.disabled = false;
      go.textContent = `Strike for ${hype(tx.spent)}`;
    } catch (e) { if (run === quoting) { go.textContent = 'Not available'; note.textContent = wallet.explain(e); } }
  };
  go.onclick = async () => {
    if (!priced) return;
    const q = priced;
    const to = gift.to();
    if (!to) { note.textContent = NOT_AN_ADDRESS; return; }
    go.disabled = true;
    try {
      go.textContent = 'Checking it on Elysium';
      const tx = await restrikeTx(wallet.account!, r.basket.address, q.routes, q.shares, q.budget, to);
      go.textContent = 'Confirm in your wallet';
      const receipt = await wallet.send(tx, () => (go.textContent = 'Striking'));
      done(r.basket.name, r.basket.address, receipt.transactionHash, ...r.pair, same(to, wallet.account!) ? null : to);
      void refreshMine();
    } catch (e) { note.textContent = wallet.explain(e); go.disabled = false; go.textContent = 'Try again'; }
  };
  let wait = 0;
  amount.oninput = () => { clearTimeout(wait); wait = window.setTimeout(price, 350); };
  $('mint-body').replaceChildren(
    el('p', {}, `This pair is already on Elysium as ${r.basket.name}, holding ${mix(r)}. One transaction buys that mix, mints more of it and puts it in `, gift.whose, ' wallet.'),
    el('label', { htmlFor: 'amount' }, 'HYPE to spend'), amount,
    el('div', { class: 'chips' }, ...['0.01', '0.05', '0.25', '1'].map((v) => button(v, () => { amount.value = v; void price(); }, 'outline small'))),
    gift.field, el('p', { class: 'note' }, gift.toggle),
    terms, go, note,
    el('p', { class: 'note' }, button('Make a separate new coin instead, half and half', () => void mintBody(true), 'link')),
    el('p', { class: 'fine' }, 'Each coin’s own pool takes a trading fee. Twain adds nothing.'),
  );
  await price();
}

async function openSplit(r: Real & { shares: bigint }) {
  const box = $<HTMLDialogElement>('mint');
  const me = wallet.account!, coinAt = r.basket.address;
  const [a, b] = r.pair;
  $('mint-title').textContent = `Split ${r.basket.name}`;
  box.addEventListener('close', () => ($('mint-title').textContent = 'Strike it for real'), { once: true });
  const go = el('button', { type: 'button', class: 'solid wide', disabled: true }, 'Looking inside');
  const note = el('p', { class: 'note' });
  note.setAttribute('role', 'status');
  const terms = el('div', { class: 'terms' });
  const says = el('p');
  const asCoins = button('Both coins', () => void show(false), 'outline small'), asHype = button('HYPE', () => void show(true), 'outline small');
  $('mint-body').replaceChildren(el('div', { class: 'chips' }, asCoins, asHype), says, terms, go, note);
  box.showModal();
  const row = (k: string, v: string) => el('div', {}, el('dt', {}, k), el('dd', {}, v));
  const inside = (async () => {
    const [split, held] = await Promise.all([splitTx(me, coinAt, r.shares), client.readContract({ address: coinAt, abi: compositeAbi, functionName: 'assets' })]);
    const info = await Promise.all(held.map(async (x) => { const c = r.pair.find((p) => same(p.address, x)); return c ? asset(c.address, c.symbol) : (await quotes()).find((q) => same(q.address, x)); }));
    return { split, held, info, routes: info.map((x) => x?.route?.hops ?? []) };
  })();
  let turn = 0;
  async function show(hypeOut: boolean) {
    const mine = ++turn;
    asCoins.setAttribute('aria-pressed', String(!hypeOut));
    asHype.setAttribute('aria-pressed', String(hypeOut));
    says.textContent = hypeOut ? 'The coin is burned, both halves are sold, and the HYPE goes to your wallet.' : 'The coin is burned and both halves go straight to your wallet.';
    terms.replaceChildren();
    note.textContent = '';
    go.disabled = true;
    go.textContent = hypeOut ? 'Getting a price' : 'Looking inside';
    try {
      const { split, held, info, routes } = await inside;
      const name = (i: number) => info[i]?.symbol ?? r.pair.find((p) => same(p.address, held[i]!))?.symbol ?? 'Rewards';
      const isHalf = (i: number) => r.pair.some((p) => same(p.address, held[i]!));
      if (hypeOut) {
        const paid = await saleQuote(me, coinAt, r.shares, routes, split.first, split.out);
        if (mine !== turn) return;
        // A coin with no way back to HYPE comes out as itself.
        const asItself = held.flatMap((x, i) => (routes[i]!.length || same(x, ADDR.whype) || split.out[i]! < 10n ** 12n ? [] : [row(`${name(i)}, unsold`, units(split.out[i]!, info[i]?.decimals ?? 18))]));
        terms.replaceChildren(el('dl', {}, ...held.flatMap((_, i) => (isHalf(i) && paid[i]! > 0n ? [row(`${name(i)} sells for`, hype(paid[i]!))] : [])), ...asItself, row('You get about', hype(paid.reduce((s, x) => s + x, 0n)))));
        note.textContent = `Your wallet will ask ${split.first ? 'three times: to collect waiting rewards, to' : 'twice: to'} let Montra’s contract take this coin, then to sell. Each coin’s pool charges its trading fee.`;
        go.textContent = 'Split into HYPE';
      } else {
        if (mine !== turn) return;
        terms.replaceChildren(el('dl', {}, ...held.flatMap((_, i) => (!isHalf(i) && split.out[i]! < 10n ** 12n ? [] : [row(isHalf(i) ? name(i) : `Rewards, in ${name(i)}`, units(split.out[i]!, info[i]?.decimals ?? 18))]))));
        if (split.first) note.textContent = 'Your wallet will ask twice: once to collect waiting rewards, once to split.';
        go.textContent = split.first ? 'Collect rewards and split' : 'Split it';
      }
      let first = split.first, allowed = false;
      go.disabled = false;
      go.onclick = async () => {
        go.disabled = asCoins.disabled = asHype.disabled = true;
        try {
          if (first) { go.textContent = 'Confirm collecting rewards'; await wallet.send(first, () => (go.textContent = 'Collecting')); first = null; }
          let last = split.split;
          if (hypeOut) {
            if (!allowed) { go.textContent = 'Confirm letting Montra take the coin'; await wallet.send(allowSale(coinAt, r.shares), () => (go.textContent = 'Allowing')); allowed = true; }
            go.textContent = 'Checking the price';
            last = await saleTx(me, coinAt, r.shares, routes);
          }
          go.textContent = hypeOut ? 'Confirm the sale' : 'Confirm the split';
          const receipt = await wallet.send(last, () => (go.textContent = 'Splitting'));
          play('split');
          $('mint-title').textContent = hypeOut ? 'Back in HYPE' : 'Both halves are back';
          $('mint-body').replaceChildren(el('p', {}, hypeOut ? `Your ${a.symbol} and ${b.symbol} were sold and the HYPE is in your wallet.` : `Your ${a.symbol} and ${b.symbol} are in your wallet.`), el('p', { class: 'links' }, el('a', { href: `https://elysium.kinetiq.xyz/tx/${receipt.transactionHash}`, target: '_blank', rel: 'noopener' }, 'See the transaction')));
          void refreshMine();
        } catch (e) { note.textContent = wallet.explain(e); go.disabled = asCoins.disabled = asHype.disabled = false; go.textContent = 'Try again'; }
      };
    } catch (e) { if (mine === turn) { note.textContent = wallet.explain(e); go.textContent = 'Not available'; } }
  }
  await show(false);
}

// ---------------------------------------------------------------- wallet and sound
function chooseWallet(): Promise<boolean> {
  return new Promise((ok) => {
    const box = $<HTMLDialogElement>('wallets');
    const list = wallet.options();
    const note = el('p', { class: 'note' });
    $('wallets-body').replaceChildren(...(list.length ? [
      el('ul', { class: 'choices' }, ...list.map((o) => {
        const icon = el('img', { alt: '', width: 32, height: 32 });
        if (/^data:image\//.test(o.info.icon)) icon.src = o.info.icon;
        return el('li', {}, el('button', { type: 'button', onclick: async () => { try { await wallet.connect(o); box.close(); } catch (e) { note.textContent = wallet.explain(e); } } }, icon, el('b', {}, o.info.name)));
      })), note,
    ] : [el('p', {}, 'No wallet found in this browser. Install one such as MetaMask or Rabby, or open this page inside your wallet’s own browser. Striking for fun needs no wallet.')]));
    $('wallets-body').append(el('p', { class: 'note' }, 'No wallet to hand? ', button('Simulate the mint instead', () => { box.close(); $('judges').scrollIntoView(); void runOne(); }, 'link')));
    box.addEventListener('close', () => ok(!!wallet.account), { once: true });
    box.showModal();
  });
}
function paintWallet() {
  const me = wallet.account;
  $('wallet').textContent = me ? `${me.slice(0, 6)}…${me.slice(-4)}` : 'Connect wallet';
  $('wallet').title = me ? 'Disconnect' : '';
}
$('wallet').onclick = () => (wallet.account ? wallet.disconnect() : void chooseWallet());
wallet.onChange(() => { paintWallet(); void refreshMine(); });
const mutes = document.querySelectorAll<HTMLButtonElement>('.mute');
const paintMute = () => mutes.forEach((m) => { m.textContent = muted ? 'Unmute' : 'Mute'; });
mutes.forEach((m) => (m.onclick = () => { toggleMute(); paintMute(); }));
paintMute();
wallet.listen();

// ---------------------------------------------------------------- start
async function start() {
  void document.fonts.load('700 40px "Grenze Gotisch Variable"');
  const toJudges = location.hash === '#judges';
  const ask = new URLSearchParams(location.search);
  const [qa, qb] = [ask.get('a'), ask.get('b')];
  const good = (x: string | null): x is Address => /^0x[0-9a-f]{40}$/i.test(x ?? '');
  try {
    top = (await topCoins(50)).slice(0, 50);
  } catch {
    $('sub').textContent = 'Montra’s list of coins isn’t answering. Reload in a moment to try again.';
    return;
  }
  counts();
  const one = async (x: Address) => top.find((c) => same(c.address, x)) ?? get<Coin | { token: Coin }>(`/tokens/${x}`).then((r) => ('token' in r ? r.token : r)).catch(() => searchCoins(x).then((l) => l.find((c) => same(c.address, x)) ?? null, () => null));
  const linked = good(qa) && good(qb) && !same(qa, qb) ? await Promise.all([one(qa), one(qb)]) : null;
  if (linked?.[0]?.symbol && linked[1]?.symbol) await load(linked[0], linked[1], ask.has('struck'));
  else {
    // Open on two of the most widely held coins, so the first pair is one people recognise.
    const known = top.filter((c) => c.imageUrl).sort((x, y) => y.holders - x.holders).slice(0, 8);
    const i = Math.floor(Math.random() * known.length);
    await load(known[i]!, known[(i + 1 + Math.floor(Math.random() * (known.length - 1))) % known.length]!);
  }
  press.classList.add('ready');
  if (toJudges) $('judges').scrollIntoView({ behavior: 'instant' });
  await refreshReal().catch(() => {});
  if (coin.stage === 'whole') paint('whole');
  void shelf();
  void tray();
  await wallet.resume();
  // Colour the map a few coins at a time so the logos don't all load at once.
  for (let i = 0; i < top.length; i += 6) {
    await Promise.all(top.slice(i, i + 6).map(async (c) => grounds.set(c.address, (await art(c)).ground)));
    drawMap();
  }
}
void start();

