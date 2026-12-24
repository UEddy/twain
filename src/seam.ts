// The cut. Medieval indentures and tally sticks were cut on a jagged line so only the true halves would fit back
// together. A pair of coins always gets the same cut, whichever side each one is on.
export type Point = { x: number; y: number };

function rng(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}
export const pairKey = (a: string, b: string) => [a.toLowerCase(), b.toLowerCase()].sort().join('-');

/** Teeth from y = -reach to +reach, in units where the coin's radius is 1. */
export function seam(key: string, reach = 1): Point[] {
  const points: Point[] = [{ x: 0, y: 0 }];
  // Grow outward from the middle so the part inside the coin is the same however far the cut runs.
  // Each way has its own dice, so a longer cut never changes the teeth already drawn.
  const first = rng(key)() > 0.5 ? 1 : -1;
  for (const way of [1, -1] as const) {
    const next = rng(`${key}${way}`);
    let y = 0;
    let side = way * first;
    while (Math.abs(y) < reach) {
      y += way * (0.12 + next() * 0.17);
      const x = side * (0.045 + next() * 0.125);
      if (way > 0) points.push({ x, y }); else points.unshift({ x, y });
      side = -side;
    }
  }
  return clip(points, reach);
}

function clip(points: Point[], reach: number): Point[] {
  const inside = points.filter((p) => Math.abs(p.y) < reach);
  const at = (y: number): Point => {
    const i = points.findIndex((p) => p.y >= y);
    const [p, q] = [points[i - 1]!, points[i]!];
    return { x: p.x + ((q.x - p.x) * (y - p.y)) / (q.y - p.y), y };
  };
  return [at(-reach), ...inside, at(reach)];
}

/** The same cut, stopped where it meets a circle of radius r. */
export function seamInCircle(key: string, r: number): Point[] {
  const line = seam(key, 1.3);
  const out: Point[] = [];
  for (let i = 1; i < line.length; i++) {
    const [p, q] = [line[i - 1]!, line[i]!];
    const [pin, qin] = [Math.hypot(p.x, p.y) < r, Math.hypot(q.x, q.y) < r];
    if (pin !== qin) {
      let [lo, hi] = pin ? [p, q] : [q, p];
      for (let n = 0; n < 30; n++) {
        const mid = { x: (lo.x + hi.x) / 2, y: (lo.y + hi.y) / 2 };
        if (Math.hypot(mid.x, mid.y) < r) lo = mid; else hi = mid;
      }
      out.push(lo);
    }
    if (qin) out.push(q);
  }
  // A tooth can poke through the rim and back; keep one entry and one exit.
  const mid = out.reduce((best, p, i) => (Math.abs(p.y) < Math.abs(out[best]!.y) ? i : best), 0);
  const edge = (p: Point) => Math.hypot(p.x, p.y) > r - 1e-6;
  let [from, to] = [mid, mid];
  while (from > 0 && !edge(out[from]!)) from--;
  while (to < out.length - 1 && !edge(out[to]!)) to++;
  return out.slice(from, to + 1);
}
