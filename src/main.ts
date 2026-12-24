import '@fontsource-variable/grenze-gotisch';
import '@fontsource-variable/schibsted-grotesk';
import './style.css';
import { getAddress, isAddress, type Address } from 'viem';
import { baskets as allComposites, heldCoins, oneCoin, payingCoins, payouts, searchCoins, type Coin } from './api.ts';
import { art, flatCoin, groundFor, shareCard, type Art } from './art.ts';
import { asCoin, basket as toBasket, brief, inside, type Basket } from './basket.ts';
import { same } from './chain.ts';
import { CoinStage } from './coin3d.ts';
import { $, button, el, num, rows, short, span, units, usd, type Kid } from './dom.ts';
import { cheat, crew, rehearse } from './rehearse.ts';
import { pairKey, seam } from './seam.ts';
import * as sheets from './sheets.ts';
import { muted, play, toggleMute } from './sound.ts';
import { SHARED, deposits, earning, leastOf, looks, type Seat } from './vault.ts';
import * as wallet from './wallet.ts';

// ---------------------------------------------------------------- state
let coins: Coin[] = []; // busy coins that pay their holders
let baskets: Basket[] = [];
let shared: Basket[] = []; // the ones Twain pays out to everybody at once
let rates: Awaited<ReturnType<typeof earning>> = new Map();
let coin: Coin | null = null;
let basket: Basket | null = null;
let arts: [Art, Art] | null = null;

const rate = (c: Coin) => rates.get(c.address.toLowerCase());
/** Too few coins in people's hands makes the figure meaningless. */
const daily = (c: Coin) => { const r = rate(c); return r && r.heldUsd >= 1000 && r.perThousand > 0 ? r.perThousand : null; };
const isShared = (b: Basket) => SHARED.some((s) => same(s, b.address));
const press = $('press');
const stage = new CoinStage($('stage'));
const say = (text: string) => ($('status').textContent = text);
const toTop = () => document.documentElement.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });

// ---------------------------------------------------------------- the page's two sides
let teeth: ReturnType<typeof seam> = [];
const key = () => pairKey(coin!.address, basket!.address);
function layout() {
  const box = press.getBoundingClientRect();
  const [w, h] = [box.width, box.height];
  const up = $('say').getBoundingClientRect().bottom - box.top + (w < 760 ? 14 : 22);
  const down = Math.min($('acts').getBoundingClientRect().top, w < 900 ? $('half-a').getBoundingClientRect().top : Infinity) - box.top - 26;
  const r = Math.max(70, Math.min((down - up) / 2, w * (w < 760 ? 0.39 : 0.21)));
  stage.frame = { r, cy: (up + down) / 2 };
  if (coin && basket) teeth = seam(key(), Math.ceil(Math.max(stage.frame.cy, h - stage.frame.cy) / r + 0.2));
  $<SVGSVGElement>('ground').setAttribute('viewBox', `0 0 ${w} ${h}`);
  stage.resize();
}
function ground() {
  if (!teeth.length) return;
  const w = press.clientWidth, h = press.clientHeight;
  const { r, cy } = stage.frame;
  for (const [id, side] of [['ground-a', -1], ['ground-b', 1]] as const) {
    const cut = teeth.map((p) => `${(w / 2 + p.x * r + side * stage.offset).toFixed(1)} ${(cy - p.y * r).toFixed(1)}`).join('L');
    const edge = side < 0 ? 0 : w;
    $(id).setAttribute('d', `M${cut}L${edge} -20L${edge} ${h + 900}Z`);
  }
}
stage.onGap = ground;
stage.onPulledTogether = () => void join();
new ResizeObserver(layout).observe(press);

// ---------------------------------------------------------------- the press
let turn = 0;
async function load(c: Coin, b: Basket, joined = false) {
  const mine = ++turn;
  const [x, y] = await Promise.all([art(c), art(asCoin(b))]);
  if (mine !== turn) return;
  [coin, basket, arts] = [c, b, [x, y]];
  $('ground-a').style.fill = groundFor(x, 0);
  $('ground-b').style.fill = groundFor(y, 1);
  stage.setPair(x, y, key());
  halves();
  const url = new URL(location.href);
  url.search = `?coin=${c.address}&in=${b.address}`;
  url.hash = '';
  window.history.replaceState(null, '', url);
  joined ? stage.whole() : stage.reset();
  paint(joined ? 'whole' : 'apart');
  void chart();
  blankReceipt();
}
function halves() {
  const day = daily(coin!);
  const put = (id: string, ticker: string, about: string, swap: string, go: () => void) => {
    $(id).replaceChildren(el('span', { class: 'ticker' }, ticker), el('span', { class: 'about' }, about), el('span', { class: 'swap' }, swap));
    $(id).setAttribute('aria-label', `${ticker}. ${about}. ${swap}.`);
    $(id).onclick = go;
  };
  put('half-a', coin!.symbol, day ? `Paid ${usd(day)} per $1,000 in a day` : `Pays its holders in ${coin!.quote.symbol}`, 'Change coin', pickCoin);
  put('half-b', basket!.symbol, inside(basket!), 'Change basket', pickBasket);
  for (const b of $('pick').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset['at'] === basket!.address));
}
/** The four baskets that pay everybody at once, on the first screen. The rest are in the picker. */
function offer() {
  $('pick').replaceChildren(el('span', {}, 'Get paid in'), ...shared.map((b) => {
    const choose = button(b.symbol, () => { if (stage.stage !== 'moving' && !same(b.address, basket!.address)) void load(coin!, b, stage.stage === 'whole').then(() => say(`${coin!.symbol} would pay you in ${inside(b)}.`)); }, 'outline small');
    choose.dataset['at'] = b.address;
    choose.setAttribute('aria-label', `${b.symbol}: ${inside(b)}`);
    return choose;
  }));
}

function paint(at: 'apart' | 'moving' | 'whole') {
  press.dataset['stage'] = at;
  const [c, b] = [coin!, basket!];
  if (at === 'whole') {
    const day = daily(c);
    $('title').textContent = `${c.symbol} pays you ${brief(b)}`;
    $('sub').textContent = `${day ? `In the past day $1,000 of ${c.symbol} earned about ${usd(day)}. ` : ''}In Twain that arrives as ${b.symbol}, ${b.says.length > 1 ? 'a basket of ' : ''}${inside(b)}. The coin itself stays yours.`;
    $('acts').replaceChildren(
      button(`Put ${c.symbol} in`, () => void sheets.putIn(c, b, daily(c)), 'solid'),
      button('See it pay', () => { $('judges').scrollIntoView(); void runPay(); }, 'outline'),
      button('Share', () => void share(), 'outline'),
      button('Pull apart', () => void part(), 'outline'),
    );
  } else {
    $('title').textContent = b.stocks ? 'Keep your coin, get paid in stocks' : 'Keep your coin, choose its pay';
    $('sub').textContent = `${c.symbol} pays its holders in ${c.quote.symbol}. Put yours in Twain and that pay arrives as ${inside(b)} instead. Take your coin back whenever you like.`;
    $('acts').replaceChildren(button('Join them', () => void join(), 'solid big'), button('Another coin', () => void shuffle(), 'outline big'));
  }
  $('acts').inert = at === 'moving';
  layout();
}

async function join() {
  if (!coin || stage.stage !== 'apart') return;
  const mine = turn;
  $('acts').inert = true;
  await stage.strike(() => {
    play('strike');
    navigator.vibrate?.(30);
    paint('whole');
    say(`Joined ${coin!.symbol} and ${basket!.symbol}.`);
  });
  if (mine === turn) $('acts').inert = false;
}
async function part() {
  if (stage.stage !== 'whole') return;
  await stage.split(() => play('split'));
  paint('apart');
  say(`Pulled ${coin!.symbol} and ${basket!.symbol} apart.`);
  $('acts').querySelector('button')?.focus({ preventScroll: true });
}
async function shuffle() {
  const from = coins.filter((c) => c.imageUrl && daily(c) && !same(c.address, coin!.address)).slice(0, 24);
  if (stage.stage === 'moving' || !from.length) return;
  await load(from[Math.floor(Math.random() * from.length)]!, basket!);
  $('acts').querySelectorAll('button')[1]?.focus({ preventScroll: true });
}
$('stage').tabIndex = 0;
$('stage').setAttribute('role', 'img');
$('stage').setAttribute('aria-label', 'Your coin on the left and its pay on the right. Drag the halves together to join them, or drag the joined coin to turn it. Enter joins, arrow keys turn it.');
$('stage').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && stage.stage === 'apart') { e.preventDefault(); void join(); }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); stage.turn(e.key === 'ArrowLeft' ? -Math.PI : Math.PI); }
});

// ---------------------------------------------------------------- share
async function share() {
  const [c, b] = [coin!, basket!];
  const day = daily(c);
  const url = new URL(location.href);
  url.hash = '';
  url.searchParams.set('joined', '1');
  const canvas = await shareCard(c, asCoin(b), [`${c.symbol}`, 'pays me', brief(b)], day ? [`$1,000 of ${c.symbol} earned about ${usd(day)}`, 'in the past day.'] : [`Paid in ${b.symbol} instead of ${c.quote.symbol}.`]);
  const blob = await new Promise<Blob>((ok) => canvas.toBlob((x) => ok(x!), 'image/png'));
  const file = new File([blob], `twain-${c.symbol.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'coin'}.png`, { type: 'image/png' });
  const text = `Keep ${c.symbol}, get its pay in ${brief(b)}.`;
  if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
    await navigator.share({ files: [file], text, url: url.href }).catch(() => {});
    return;
  }
  el('a', { href: URL.createObjectURL(blob), download: file.name }).click();
  window.open(`https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url.href)}`, '_blank', 'noopener');
  say('Saved the picture. Attach it to your post.');
}

// ---------------------------------------------------------------- the trip with no wallet, for judges
let running = 0;
const busy = (on: boolean) => ['run-pay', 'run-cheat'].forEach((id) => ($<HTMLButtonElement>(id).disabled = on));
const team = () => crew(coin!, coins, (c) => rate(c)?.heldUsd ?? 0);
/** Only the shared baskets can pay everybody at once. */
const judged = () => (isShared(basket!) ? basket! : shared[0]!);
async function heading(title: string, note: string) {
  return el('div', { class: 'head' }, await flatCoin(coin!, asCoin(judged()), 76), el('div', {}, el('b', {}, title), el('span', {}, note)));
}
function blankReceipt() {
  const run = ++running;
  if (!shared.length) return;
  busy(false);
  const [list, b] = [team(), judged()];
  const others = list.length - 1;
  $('judges-text').textContent = `Try it without a wallet. The page takes the largest real holders of ${coin!.symbol}${others ? ` and ${others} more ${others === 1 ? 'coin' : 'coins'}` : ''} and copies live Elysium. Their coins go in, an hour of pay arrives, one transaction turns it into ${b.symbol} for all of them, and their coins come back out. Nothing is signed or spent.`;
  void heading(`${coin!.symbol}, paid in ${b.symbol}`, `With ${list.slice(1).map((c) => c.symbol).join(', ') || 'no other coin'}`).then((head) => {
    if (run === running) $('receipt').replaceChildren(head, rows([['Coins go in', 'Not run yet'], ['An hour of pay', 'Not run yet'], ['One transaction pays everyone', 'Not run yet'], ['Coins come back', 'Not run yet']]));
  });
}
async function runPay() {
  const run = ++running;
  busy(true);
  const [list, b, c] = [team(), judged(), coin!];
  const title = `${c.symbol}, paid in ${b.symbol}`;
  $('receipt').replaceChildren(await heading(title, 'Running on live Elysium'), rows([['Coins go in', 'Running'], ['An hour of pay', 'Waiting'], ['One transaction pays everyone', 'Waiting'], ['Coins come back', 'Waiting']]));
  try {
    const r = await rehearse(list, b.address);
    if (run !== running) return;
    const worth = (n: bigint) => (b.value?.usd ? usd(num(n) * b.value.usd) : `${units(n)} ${b.symbol}`);
    const hypeUsd = b.value?.usd && b.value.hype ? b.value.usd / Number(b.value.hype) : 0;
    const each = list.map((x) => ({ x, p: r.people.filter((q) => same(q.coin.address, x.address)) })).filter((y) => y.p.length);
    const whole = r.people.every((p) => p.whole);
    $('receipt').replaceChildren(
      await heading(`${r.people.length} holders paid at once`, `Simulated at Elysium block ${r.block.toLocaleString('en-US')}`),
      rows([
        ['An hour of pay', `${units(r.amount, c.quote.decimals)} ${c.quote.symbol}`],
        ['One transaction made it', `${units(r.shares)} ${b.symbol}, ${worth(r.shares)}`],
        ['Gas to pay everyone', hypeUsd ? usd(num(r.gas * r.gasPrice) * hypeUsd) : r.gas.toLocaleString('en-US')],
        ...each.map(({ x, p }): [string, string] => [`${p.length} ${x.symbol} ${p.length === 1 ? 'holder' : 'holders'} got`, worth(p.reduce((s, q) => s + q.got, 0n))]),
        ['Coins that came back', whole ? 'All of them, in full' : 'Not all of them'],
      ]),
      el('p', {}, `That’s one hour of pay for ${r.people.length} wallets, valued at today’s price. The vault held out for a fair price for ${span(r.waited * 1000)} before it paid.`));
    play('strike');
    say(`${r.people.length} holders paid in one transaction.`);
  } catch (e) {
    if (run === running) $('receipt').replaceChildren(await heading(title, 'This one didn’t run'), el('p', {}, wallet.explain(e)));
  }
  if (run === running) busy(false);
}
async function runCheat() {
  const run = ++running;
  busy(true);
  const b = judged();
  $('receipt').replaceChildren(await heading('Trying to cheat', 'Running on live Elysium'), el('p', {}, 'Setting up the same payout, then trying to steal it six ways.'));
  try {
    const tries = await cheat(team(), b.address);
    if (run !== running) return;
    const held = tries.filter((t) => t.refused).length;
    $('receipt').replaceChildren(
      await heading(`${held} of ${tries.length} refused`, 'Each one sent to the contract on a copy of live Elysium'),
      rows(tries.map((t) => [t.what, t.refused ? 'Refused' : 'Went through'])),
      el('p', {}, 'An honest payout went through right after them. The contract’s tests also run thousands of random deposits and payouts against a plain ledger.'));
    say(`${held} of ${tries.length} attempts refused.`);
  } catch (e) {
    if (run === running) $('receipt').replaceChildren(await heading('Trying to cheat', 'This one didn’t run'), el('p', {}, wallet.explain(e)));
  }
  if (run === running) busy(false);
}
$('run-pay').onclick = () => void runPay();
$('run-cheat').onclick = () => void runCheat();
$('watch').onclick = () => { $<HTMLDialogElement>('film').showModal(); void $<HTMLVideoElement>('film-video').play().catch(() => {}); };
$('film').addEventListener('close', () => $<HTMLVideoElement>('film-video').pause());

// ---------------------------------------------------------------- what the coin has paid
async function chart() {
  const [c, mine, box] = [coin!, turn, $('moves')];
  const list = [...(await payouts(c.address).catch(() => []))].reverse();
  if (mine !== turn) return;
  const held = rate(c)?.heldUsd ?? 0;
  const now = Date.now();
  const from = list[0]?.t ?? now;
  if (list.length < 3 || now - from < 6 * 3.6e6 || held < 1000 || !c.quote.usd) { box.hidden = true; return; }
  let sum = 0;
  const steps = list.map((e) => ({ t: e.t, v: (sum += num(BigInt(e.amount), c.quote.decimals) * c.quote.usd!) }));
  const per = (sum / held) * 1000;
  box.hidden = false;
  $('moves-title').textContent = `${c.symbol} paid its holders ${usd(sum)} in ${span(now - from)}`;
  $('moves-text').textContent = `That’s about ${usd(per)} for each $1,000 held, at today’s prices. It came as ${c.quote.symbol}. In Twain it would have come as ${brief(basket!)}.`;
  const [W, H, pad] = innerWidth < 600 ? [400, 230, 84] : [720, 300, 92];
  const px = (t: number) => ((t - from) / (now - from)) * (W - pad);
  const py = (v: number) => 20 + (1 - v / sum) * (H - 46);
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Running total of what ${c.symbol} paid its holders: ${usd(sum)} over ${span(now - from)}`);
  const add = (tag: string, attrs: Record<string, string | number>, text?: string) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    if (text) n.textContent = text;
    svg.append(n);
  };
  let d = `M0 ${py(0)}`;
  for (const s of steps) d += `H${px(s.t).toFixed(1)}V${py(s.v).toFixed(1)}`;
  d += `H${W - pad}`;
  add('path', { d: `${d}V${py(0)}H0Z`, class: 'area', fill: groundFor(arts![0], 0) });
  add('line', { x1: 0, x2: W - pad, y1: py(0), y2: py(0), class: 'zero' });
  add('path', { d, class: 'both' });
  add('circle', { cx: W - pad, cy: py(sum), r: 5, fill: '#1d1c38' });
  add('text', { x: W - pad + 12, y: py(sum) + 4.5 }, usd(sum));
  add('text', { x: 0, y: H - 4, class: 'faint' }, `${span(now - from)} ago`);
  add('text', { x: W - pad, y: H - 4, class: 'faint', 'text-anchor': 'end' }, 'Now');
  $('chart').replaceChildren(svg);
}

// ---------------------------------------------------------------- picking a coin or a basket
const search = $<HTMLInputElement>('search');
let picking: 'coin' | 'basket' = 'coin';
function openPicker(what: typeof picking) {
  picking = what;
  search.value = '';
  $('picker-title').textContent = what === 'coin' ? 'Pick a coin' : 'Pick a basket';
  search.placeholder = what === 'coin' ? 'Search coins that pay their holders' : 'Search composites';
  search.setAttribute('aria-label', search.placeholder);
  what === 'coin' ? coinResults(coins) : basketResults('');
  $<HTMLDialogElement>('picker').showModal();
}
const pickCoin = () => openPicker('coin');
const pickBasket = () => openPicker('basket');
const choice = (img: HTMLElement, name: string, about: string, go: () => void) => el('li', {}, el('button', { type: 'button', onclick: () => { $<HTMLDialogElement>('picker').close(); go(); } }, img, el('b', {}, name), el('span', {}, about)));
const none = (text: string) => el('li', { class: 'none' }, text);
function thumb(c: Coin) {
  const img = el('img', { alt: '', loading: 'lazy', width: 40, height: 40 });
  if (c.imageUrl) img.src = c.imageUrl;
  img.onerror = () => img.removeAttribute('src');
  return img;
}
function coinResults(list: Coin[]) {
  $('results').replaceChildren(...(list.length ? list.slice(0, 80).map((c) => {
    const day = daily(c);
    return choice(thumb(c), c.symbol, [`Pays ${c.quote.symbol}`, day ? `${usd(day)} a day per $1,000` : '', `${c.holders.toLocaleString('en-US')} holders`].filter(Boolean).join(', '), () => void load(c, basket!));
  }) : [none('No coin that pays its holders matches that. Try its ticker or paste its address.')]));
}
function basketResults(q: string) {
  const want = q.toLowerCase();
  const list = baskets.filter((b) => !want || same(b.address, q) || [b.symbol, b.name, ...b.says].some((s) => s.toLowerCase().includes(want)));
  $('results').replaceChildren(...(list.length ? list.slice(0, 60).map((b) => {
    const mark = el('span', { class: 'mark-gold' }, b.symbol[0] ?? '?');
    return choice(mark, b.symbol, `${inside(b)}${isShared(b) ? '' : ', converted when you ask'}`, () => void load(coin!, b));
  }) : [none('No composite matches that.')]));
}
let typing = 0;
search.addEventListener('input', () => {
  const q = search.value.trim();
  clearTimeout(typing);
  if (picking === 'basket') return basketResults(q);
  if (!q) return coinResults(coins);
  typing = window.setTimeout(async () => {
    const list = await searchCoins(q).catch(() => []);
    if (search.value.trim() !== q) return;
    for (const [k, v] of await earning(list).catch(() => new Map())) rates.set(k, v);
    coinResults(list);
  }, 220);
});
for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });

// ---------------------------------------------------------------- the coins that pay
const map = $<HTMLCanvasElement>('map');
const grounds = new Map<string, string>();
let field: Coin[] = [];
let spot = -1;
function grid() {
  const w = map.clientWidth;
  // Rows of n and n - 1 diamonds, so they nest.
  const n = w < 520 ? 6 : 10;
  const step = w / n;
  const at = (i: number) => { const pair = Math.floor(i / (2 * n - 1)), j = i % (2 * n - 1); const second = j >= n; return { x: step * (second ? j - n + 1 : j + 0.5), y: step * (pair + (second ? 1 : 0.5)) }; };
  return { n, w, step, at, h: field.length ? at(field.length - 1).y + step / 2 : 0 };
}
function drawMap() {
  const { w, step, at, h } = grid();
  if (!field.length || !w) return;
  const dpr = Math.min(devicePixelRatio, 2);
  map.style.height = `${h}px`;
  [map.width, map.height] = [w * dpr, h * dpr];
  const ctx = map.getContext('2d')!;
  ctx.scale(dpr, dpr);
  // Area follows earnings on a log scale, because the best earn a hundred times the least.
  const size = (c: Coin) => { const v = Math.log10(daily(c)! + 0.01); return step * 0.5 * (0.3 + 0.66 * Math.max(0, Math.min(1, (v + 2) / 3))); };
  const draw = (i: number) => {
    const c = field[i]!, { x, y } = at(i), on = i === spot;
    const s = on ? step * 0.56 : size(c);
    for (const [side, fill] of [[-1, grounds.get(c.address) ?? '#c9cfd2'], [1, 'oklch(0.86 0.09 88)']] as const) {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(x, y - s);
      ctx.lineTo(x + side * s, y);
      ctx.lineTo(x, y + s);
      ctx.fill();
    }
    ctx.strokeStyle = '#1d1c38';
    ctx.lineWidth = on ? 2.5 : 1.25;
    ctx.beginPath();
    ctx.moveTo(x, y - s); ctx.lineTo(x + s, y); ctx.lineTo(x, y + s); ctx.lineTo(x - s, y); ctx.closePath();
    ctx.stroke();
  };
  field.forEach((_, i) => { if (i !== spot) draw(i); });
  if (spot >= 0) draw(spot);
}
function hit(e: { clientX: number; clientY: number }) {
  const { step, at } = grid();
  const b = map.getBoundingClientRect();
  return field.findIndex((_, i) => { const p = at(i); return Math.abs(e.clientX - b.left - p.x) + Math.abs(e.clientY - b.top - p.y) <= step / 2; });
}
function aim(i: number) {
  if (i === spot) return;
  spot = i;
  drawMap();
  const c = field[i];
  if (c) $('readout').textContent = `${c.symbol} earned about ${usd(daily(c)!)} for each $1,000 held in the past day, paid in ${c.quote.symbol}. ${c.holders.toLocaleString('en-US')} people hold it.`;
}
const toPress = (i: number) => { toTop(); void load(field[i]!, basket!); };
map.addEventListener('pointermove', (e) => aim(hit(e)));
map.addEventListener('click', (e) => { const i = hit(e); if (i >= 0) { aim(i); toPress(i); } });
map.addEventListener('keydown', (e) => {
  const { n } = grid();
  const to = { ArrowRight: spot + 1, ArrowLeft: spot - 1, ArrowUp: spot - n, ArrowDown: spot + n }[e.key];
  if (to !== undefined) { e.preventDefault(); aim(Math.max(0, Math.min(field.length - 1, to))); }
  if (e.key === 'Enter' && spot >= 0) toPress(spot);
});
new ResizeObserver(() => drawMap()).observe(map.parentElement!);

// ---------------------------------------------------------------- your coins
async function card(c: Coin, b: Basket, title: string, note: string, acts: Kid[]) {
  const pic = el('button', { type: 'button', class: 'pic', onclick: () => { toTop(); void load(c, b, true); } }, await flatCoin(c, asCoin(b), 148));
  pic.setAttribute('aria-label', `Put ${title} in the press`);
  return el('li', {}, pic, el('b', {}, title), el('span', {}, note), ...acts);
}
const known = new Map<string, Promise<Coin | null>>();
const coinAt = (a: Address): Promise<Coin | null> => {
  const k = a.toLowerCase();
  const near = coins.find((c) => same(c.address, a));
  if (near) return Promise.resolve(near);
  if (!known.has(k)) known.set(k, oneCoin(a).catch(() => { known.delete(k); return null; }));
  return known.get(k)!;
};
let looking: Address | null = null; // an address someone pasted, when no wallet is connected
let trayRun = 0;
async function tray() {
  const mine = ++trayRun;
  const who = wallet.account ?? looking;
  const own = !!wallet.account;
  void pots();
  $('ask').hidden = own;
  if (!who) { for (const id of ['in', 'got', 'held']) { $(id).replaceChildren(); $(`${id}-title`).hidden = true; } return; }
  $('coins-text').textContent = `Reading ${short(who)}.`;
  const [places, held, got] = await Promise.all([
    deposits().then((l) => looks(l.filter((d) => same(d.who, who)))).catch((): Seat[] => []),
    heldCoins(who).catch(() => null),
    sheets.sharesOf(who, baskets).catch(() => []),
  ]);
  if (mine !== trayRun) return;
  for (const [k, v] of await earning((held ?? []).filter((c) => !rate(c))).catch(() => new Map())) rates.set(k, v);
  const into = basket!;
  const inside_ = (await Promise.all(places.filter((s) => s.amount || s.shares || s.unpaid).map(async (s) => {
    const [c, b] = [await coinAt(s.coin), baskets.find((x) => same(x.address, s.basket))];
    if (!c || !b) return null;
    const pay = s.shares ? `${units(s.shares)} ${b.symbol} to collect` : s.unpaid ? `${units(s.unpaid, c.quote.decimals)} ${c.quote.symbol} building up` : 'Nothing earned yet';
    return card(c, b, c.symbol, `${units(s.amount)} in, paid in ${b.symbol}. ${pay}.`, own ? [button('Manage', () => void sheets.manage(s, c, b), 'outline small')] : []);
  }))).filter((x): x is HTMLLIElement => !!x);
  const value = (c: Coin & { balance?: string }) => (c.balance ? num(BigInt(c.balance)) * (c.priceUsd ?? 0) : 0);
  const able = (held ?? []).filter((c) => value(c) >= 0.5).sort((x, y) => value(y) * (daily(y) ?? 0) - value(x) * (daily(x) ?? 0));
  const day = able.reduce((s, c) => s + (value(c) / 1000) * (daily(c) ?? 0), 0);
  const cards = await Promise.all(able.slice(0, 12).map((c) => card(c, into, c.symbol, `${usd(value(c))}${daily(c) ? `, earned about ${usd((value(c) / 1000) * daily(c)!)} in the past day` : `, pays ${c.quote.symbol}`}`, own ? [button('Put it in', () => void sheets.putIn(c, into, daily(c)), 'outline small')] : [])));
  const boxes = await Promise.all(got.map(({ basket: b, shares }) => card(asCoin(b), b, b.symbol, `${units(shares)}${b.value?.usd ? `, worth ${usd(num(shares) * b.value.usd)}` : ''}. ${inside(b)}.`, own ? [button('Open it', () => void sheets.openBasket(b, shares), 'outline small')] : [])));
  if (mine !== trayRun) return;
  for (const [id, list] of [['in', inside_], ['got', boxes], ['held', cards]] as const) { $(id).replaceChildren(...list); $(`${id}-title`).hidden = !list.length; }
  $('coins-text').textContent = held === null
    ? 'Montra’s list of holdings isn’t answering. Try again in a moment.'
    : able.length
      ? `${short(who)} holds ${able.length} ${able.length === 1 ? 'coin that pays' : 'coins that pay'}. In the past day ${able.length === 1 ? 'it' : 'they'} earned about ${usd(day)}, which could have arrived as ${brief(into)}.`
      : `${short(who)} holds no coins that pay their holders right now.${inside_.length ? '' : ' Coins that pay lists some that do.'}`;
}
$('ask').addEventListener('submit', (e) => {
  e.preventDefault();
  const typed = $<HTMLInputElement>('who').value.trim();
  if (!isAddress(typed, { strict: false })) { $('coins-text').textContent = 'That isn’t a full wallet address. It starts with 0x and has 42 characters.'; return; }
  looking = getAddress(typed.toLowerCase());
  void tray();
});
async function pots() {
  const all = await deposits().catch(() => []);
  const groups = new Map<string, sheets.Pot>();
  const places = all.filter((x, i) => all.findIndex((y) => same(x.coin, y.coin) && same(x.basket, y.basket)) === i);
  const seen = await looks(places.map((p) => ({ ...p, who: p.who }))).catch((): Seat[] => []);
  for (const s of seen) {
    const [c, b] = [await coinAt(s.coin), shared.find((x) => same(x.address, s.basket))];
    if (!c || !b || !s.pot) continue;
    const pays = sheets.paysIn(c);
    const k = `${pays}-${b.address}`.toLowerCase();
    const g = groups.get(k) ?? { pays, symbol: c.quote.symbol, decimals: c.quote.decimals, basket: b, coins: [], waiting: 0n, people: 0 };
    g.coins.push(s.coin);
    g.waiting += s.pot;
    g.people = new Set(all.filter((d) => same(d.basket, b.address) && g.coins.some((x) => same(x, d.coin))).map((d) => d.who.toLowerCase())).size;
    groups.set(k, g);
  }
  const rowsOf = [...groups.values()];
  const least = await leastOf(rowsOf.map((p) => p.pays)).catch(() => []);
  const list = rowsOf.map((p, i) => ({ ...p, least: least[i] ?? 0n })).filter((p) => p.least);
  $('pots').replaceChildren(...list.map((p) => el('li', {}, el('b', {}, `${units(p.waiting, p.decimals)} ${p.symbol}`), el('span', {}, `to become ${p.basket.symbol} for ${p.people} ${p.people === 1 ? 'depositor' : 'depositors'}`),
    p.waiting >= p.least ? button('Pay everyone', () => void sheets.payEveryone(p), 'outline small') : el('span', { class: 'soon' }, `Ready at ${units(p.least, p.decimals)} ${p.symbol}`))));
  $('pots-title').hidden = $('pots-text').hidden = !list.length;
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
    ] : [el('p', {}, 'No wallet found in this browser. Install one such as MetaMask or Rabby, or open this page inside your wallet’s own browser.')]));
    $('wallets-body').append(el('p', { class: 'note' }, 'No wallet to hand? ', button('Run it without one', () => { box.close(); sheets.box.close(); $('judges').scrollIntoView(); void runPay(); }, 'link')));
    box.addEventListener('close', () => ok(!!wallet.account), { once: true });
    box.showModal();
  });
}
sheets.useWallet(chooseWallet);
sheets.onDone(() => void tray());
function paintWallet() {
  const me = wallet.account;
  $('wallet').textContent = me ? short(me) : 'Connect wallet';
  $('wallet').title = me ? 'Disconnect' : '';
}
$('wallet').onclick = () => (wallet.account ? wallet.disconnect() : void chooseWallet());
wallet.onChange(() => { paintWallet(); if (basket) void tray(); });
const mutes = document.querySelectorAll<HTMLButtonElement>('.mute');
const paintMute = () => mutes.forEach((m) => { m.textContent = muted ? 'Unmute' : 'Mute'; });
mutes.forEach((m) => (m.onclick = () => { toggleMute(); paintMute(); }));
paintMute();
wallet.listen();

// ---------------------------------------------------------------- start
async function start() {
  const font = document.fonts.load('700 40px "Grenze Gotisch Variable"');
  const toJudges = location.hash === '#judges';
  const ask = new URLSearchParams(location.search);
  const good = (x: string | null): x is Address => /^0x[0-9a-f]{40}$/i.test(x ?? '');
  try {
    const [list, composites] = await Promise.all([payingCoins(), allComposites()]);
    coins = list;
    baskets = composites.filter((c) => !c.inKindOnly && c.legs.length).map(toBasket);
    shared = SHARED.flatMap((s) => baskets.filter((b) => same(b.address, s)));
    baskets = [...shared, ...baskets.filter((b) => !isShared(b) && (b.heldUsd ?? 0) > 1).sort((x, y) => (y.heldUsd ?? 0) - (x.heldUsd ?? 0))];
    if (!coins.length || !shared.length) throw new Error('empty');
    offer();
  } catch {
    $('sub').textContent = 'Montra’s list of coins isn’t answering. Reload in a moment to try again.';
    return;
  }
  // Earnings come from the chain. If it's slow to answer, show the coin first and fill them in after.
  let late = false;
  const rated = earning(coins).then((r) => { for (const [k, v] of r) rates.set(k, v); if (late && coin) { halves(); if (press.dataset['stage'] !== 'moving') paint(press.dataset['stage'] as 'apart' | 'whole'); void chart(); } }, () => {});
  await Promise.all([font, Promise.race([rated, new Promise((r) => setTimeout(r, 4000))])]);
  late = !rates.size;
  const [qc, qb] = [ask.get('coin'), ask.get('in')];
  const asked = good(qc) ? await coinAt(qc) : null;
  // Open on a coin plenty of people hold, so the first one is familiar.
  const popular = [...coins].filter((c) => c.imageUrl && (late || daily(c))).sort((x, y) => y.holders - x.holders);
  const first = asked?.recipientKind === 'holders' ? asked : (popular[0] ?? coins[0]!);
  if (!rate(first) && !late) for (const [k, v] of await earning([first]).catch(() => new Map())) rates.set(k, v);
  await load(first, (good(qb) && baskets.find((b) => same(b.address, qb))) || shared[0]!, ask.has('joined'));
  press.classList.add('ready');
  if (toJudges) $('judges').scrollIntoView({ behavior: 'instant' });
  if (ask.has('deploy')) void sheets.deploySheet();
  await wallet.resume();
  await rated;
  field = coins.filter((c) => daily(c)).sort((x, y) => daily(y)! - daily(x)!);
  $('paying-title').textContent = `${field.length} coins that pay`;
  drawMap();
  void tray();
  // Colour the diamonds a few coins at a time so the logos don't all load at once.
  for (let i = 0; i < field.length; i += 6) {
    await Promise.all(field.slice(i, i + 6).map(async (c) => grounds.set(c.address, groundFor(await art(c), 0))));
    drawMap();
  }
}
void start();
