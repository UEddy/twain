// Token art: loading it, finding its colour, and drawing flat struck coins.
import type { Coin } from './api.ts';
import { pairKey, seam, seamInCircle } from './seam.ts';

export type Art = { canvas: HTMLCanvasElement; relief: HTMLCanvasElement; ground: string; deep: string; grey: boolean };
/** A logo with no colour takes its half's metal: silver on the left, gold on the right. */
export const groundFor = (a: Art, side: 0 | 1) => (!a.grey ? a.ground : side ? 'oklch(0.86 0.09 88)' : 'oklch(0.84 0.018 235)');
const SIZE = 512;
const loaded = new Map<string, Promise<Art>>();

export function art(coin: Coin): Promise<Art> {
  const key = coin.address.toLowerCase();
  let hit = loaded.get(key);
  if (!hit) loaded.set(key, (hit = make(coin)));
  return hit;
}

async function make(coin: Coin): Promise<Art> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const img = coin.imageUrl ? await image(coin.imageUrl).catch(() => null) : null;
  let hue = [...coin.address].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  let chroma = 0.11;
  if (coin.words) {
    inscribe(ctx, coin.words);
    chroma = 0;
  } else if (img) {
    const side = Math.min(img.naturalWidth, img.naturalHeight) || 1;
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, SIZE, SIZE);
    const found = dominant(ctx);
    if (found) ({ hue, chroma } = found);
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = `oklch(0.9 0.02 ${hue})`;
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.globalCompositeOperation = 'source-over';
  } else {
    ctx.fillStyle = `oklch(0.72 0.12 ${hue})`;
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.fillStyle = `oklch(0.25 0.06 ${hue})`;
    ctx.font = `800 ${SIZE * 0.62}px "Grenze Gotisch Variable", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((coin.symbol.replace(/^EQ(?=\w\w)/, '')[0] ?? '?').toUpperCase(), SIZE / 2, SIZE * 0.55);
  }
  // Relief for the struck surface: the art softened, so edges stand up but photo grain and pixels don't.
  const relief = document.createElement('canvas');
  relief.width = relief.height = 256;
  const soft = relief.getContext('2d')!;
  soft.filter = 'grayscale(1) blur(2.5px)';
  soft.drawImage(canvas, 0, 0, 256, 256);
  return { canvas, relief, grey: chroma < 0.02, ground: `oklch(0.83 ${chroma} ${hue})`, deep: `oklch(0.6 ${Math.min(chroma * 1.4, 0.16)} ${hue})` };
}

/** A basket's half is struck with the names inside it, gold on ink. Written twice, so the back reads as well as the front. */
function inscribe(ctx: CanvasRenderingContext2D, words: string[]) {
  ctx.fillStyle = '#1d1c38';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.fillStyle = '#efc566';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const row = (SIZE * (words.length > 3 ? 0.66 : words.length > 2 ? 0.56 : 0.4)) / words.length;
  words.forEach((word, i) => {
    const off = ((i - (words.length - 1) / 2) * row) / SIZE;
    // The rim curves in, so lines away from the middle get less room.
    const room = SIZE * (0.35 - Math.abs(off) * 0.28);
    let size = Math.min(112, row * 0.98);
    do ctx.font = `700 ${(size -= 2)}px "Grenze Gotisch Variable", serif`; while (ctx.measureText(word).width > room && size > 26);
    for (const x of [0.27 + Math.abs(off) * 0.12, 0.73 - Math.abs(off) * 0.12]) ctx.fillText(word, SIZE * x, SIZE * (0.5 + off));
  });
}

function image(src: string) {
  return new Promise<HTMLImageElement>((ok, no) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => ok(img);
    img.onerror = no;
    img.src = src;
    setTimeout(no, 9000);
  });
}

/** The strongest hue in the art, weighted by how colourful each pixel is, so a black background doesn't win. */
function dominant(ctx: CanvasRenderingContext2D) {
  const small = document.createElement('canvas');
  small.width = small.height = 40;
  const s = small.getContext('2d', { willReadFrequently: true })!;
  s.drawImage(ctx.canvas, 0, 0, 40, 40);
  const { data } = s.getImageData(0, 0, 40, 40);
  const bins = new Float32Array(24);
  let colour = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 60) continue;
    const [r, g, b] = [data[i]! / 255, data[i + 1]! / 255, data[i + 2]! / 255].map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const k = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * k;
    const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * k;
    const c = Math.hypot(A, B);
    if (c < 0.03) continue;
    bins[Math.floor((((Math.atan2(B, A) * 180) / Math.PI + 360) % 360) / 15) % 24]! += c;
    colour += c;
  }
  if (colour < 4) return { hue: 230, chroma: 0.012 }; // a grey logo gets a grey ground
  let top = 0;
  for (let i = 0; i < 24; i++) if (bins[i]! + bins[(i + 23) % 24]! + bins[(i + 1) % 24]! > bins[top]! + bins[(top + 23) % 24]! + bins[(top + 1) % 24]!) top = i;
  return { hue: top * 15 + 7.5, chroma: Math.min(0.13, 0.06 + colour / 1600) };
}

/** A small flat coin, cut like the big one. */
export function drawCoin(ctx: CanvasRenderingContext2D, a: Art, b: Art, key: string, cx: number, cy: number, r: number, gap = 0) {
  const line = seamInCircle(key, 1);
  const first = line[0]!, last = line.at(-1)!;
  for (const side of [-1, 1] as const) {
    ctx.save();
    ctx.translate(cx + side * gap, cy);
    const trace = (k: number) => {
      ctx.beginPath();
      line.forEach((p, i) => (i ? ctx.lineTo(p.x * k, -p.y * k) : ctx.moveTo(p.x * k, -p.y * k)));
      ctx.arc(0, 0, k, Math.atan2(-last.y, last.x), Math.atan2(-first.y, first.x), side < 0);
      ctx.closePath();
    };
    trace(r);
    const metal = ctx.createLinearGradient(-r, -r, r, r);
    (side < 0 ? ['#fbfcfc', '#9aa3a8', '#eef1f2'] : ['#fff0bd', '#b98a2c', '#f6dd92']).forEach((c, i) => metal.addColorStop(i / 2, c));
    ctx.fillStyle = metal;
    ctx.fill();
    ctx.clip();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.87, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage((side < 0 ? a : b).canvas, -r * 0.87, -r * 0.87, r * 1.74, r * 1.74);
    ctx.restore();
  }
}

export async function flatCoin(a: Coin, b: Coin, px: number) {
  const canvas = document.createElement('canvas');
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = canvas.height = px * dpr;
  const [x, y] = await Promise.all([art(a), art(b)]);
  drawCoin(canvas.getContext('2d')!, x, y, pairKey(a.address, b.address), (px * dpr) / 2, (px * dpr) / 2, (px * dpr) / 2 - 1);
  return canvas;
}

/** The picture people post: the page's own two-colour cut with the coin on it. */
export async function shareCard(a: Coin, b: Coin, title: string[], lines: string[]) {
  const [W, H] = [1200, 630];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [W, H];
  const ctx = canvas.getContext('2d')!;
  const [x, y] = await Promise.all([art(a), art(b)]);
  const key = pairKey(a.address, b.address);
  const [cx, cy, r] = [890, 315, 232];
  ctx.fillStyle = groundFor(y, 1);
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = groundFor(x, 0);
  ctx.beginPath();
  ctx.moveTo(0, H);
  ctx.lineTo(0, 0);
  seam(key, H / 2 / r).reverse().forEach((p) => ctx.lineTo(cx + p.x * r, cy - p.y * r));
  ctx.fill();
  ctx.shadowColor = 'rgba(20,24,30,.45)';
  ctx.shadowBlur = 50;
  ctx.shadowOffsetY = 26;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 2, 0, Math.PI * 2);
  ctx.fillStyle = '#777';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  drawCoin(ctx, x, y, key, cx, cy, r);
  ctx.fillStyle = '#1d1c38';
  ctx.textBaseline = 'alphabetic';
  let size = 104;
  do ctx.font = `700 ${(size -= 4)}px "Grenze Gotisch Variable", serif`; while (Math.max(...title.map((t) => ctx.measureText(t).width)) > 560);
  title.forEach((t, i) => ctx.fillText(t, 64, 262 + i * size * 0.94));
  const foot = 262 + (title.length - 1) * size * 0.94 + 62;
  ctx.font = '500 30px "Schibsted Grotesk Variable", sans-serif';
  lines.forEach((t, i) => ctx.fillText(t, 66, foot + i * 42));
  ctx.font = '600 44px "Grenze Gotisch Variable", serif';
  ctx.fillText('Twain', 64, 96);
  return canvas;
}
