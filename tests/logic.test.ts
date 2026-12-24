import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Composite } from '../src/api.ts';
import { basket, brief, inside } from '../src/basket.ts';
import { NATIVE, path } from '../src/chain.ts';
import { and, span, usd } from '../src/dom.ts';
import { crew } from '../src/rehearse.ts';
import { pairKey, seam, seamInCircle } from '../src/seam.ts';
import { PAYER, Q, TWAIN, deployTxs, rising, waitFor } from '../src/vault.ts';

const at = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as const;
const HALF = 4 * 86_400;

test('a pair has one cut, whichever side each coin is on', () => {
  assert.equal(pairKey('0xAb', '0x01'), pairKey('0x01', '0xaB'));
  assert.deepEqual(seam('k'), seam('k'));
  assert.notDeepEqual(seam('k'), seam('j'));
});
test('the cut climbs, alternates and stays near the middle for 500 pairs', () => {
  for (let i = 0; i < 500; i++) {
    const line = seam(`pair${i}`);
    assert.equal(line[0]!.y, -1);
    assert.equal(line.at(-1)!.y, 1);
    for (let j = 1; j < line.length; j++) assert.ok(line[j]!.y > line[j - 1]!.y);
    assert.ok(line.every((p) => Math.abs(p.x) <= 0.17));
  }
});
test('the cut enters and leaves the rim once', () => {
  for (let i = 0; i < 500; i++) for (const r of [0.86, 1]) {
    const line = seamInCircle(`pair${i}`, r);
    assert.ok(line.length > 4);
    assert.ok(Math.abs(Math.hypot(line[0]!.x, line[0]!.y) - r) < 1e-3);
    assert.ok(Math.abs(Math.hypot(line.at(-1)!.x, line.at(-1)!.y) - r) < 1e-3);
    assert.ok(line[0]!.y < 0 && line.at(-1)!.y > 0);
  }
});
test('the page can run the cut as far as it needs without changing the coin', () => {
  for (let i = 0; i < 100; i++) {
    const [coin, page] = [seam(`pair${i}`, 1.3), seam(`pair${i}`, 30)];
    assert.equal(page.at(-1)!.y, 30);
    const inside = (l: typeof coin) => l.filter((p) => Math.abs(p.y) < 1.29);
    assert.deepEqual(inside(coin), inside(page));
  }
});
test('paths name pools from the right end', () => {
  const [q, t] = [at(2), at(1)];
  const hop = (a: string, b: string) => ({ kind: 'launch', currency0: a, currency1: b, fee: 1, tickSpacing: 1, hooks: NATIVE }) as never;
  assert.deepEqual(path([hop(NATIVE, q), hop(t, q)], NATIVE).map((p) => p.intermediateCurrency), [q, t]);
  assert.deepEqual(path([hop(t, q), hop(NATIVE, q)], t).map((p) => p.intermediateCurrency), [q, NATIVE]);
});
test('coins are listed in the rising order the contract insists on', () => {
  assert.deepEqual(rising([at(9), at(0xaaaa), at(2)]), [at(2), at(9), at(0xaaaa)]);
  const mixed = ['0xB000000000000000000000000000000000000000', '0xa000000000000000000000000000000000000000'] as const;
  assert.deepEqual(rising([...mixed]), [mixed[1], mixed[0]]);
});
test('the asking price is met at once above it, and halves every four days below it', () => {
  const last = 100n * Q;
  assert.equal(waitFor(last, 106n * Q), 0);
  assert.equal(waitFor(last, 105n * Q), 0);
  assert.ok(Math.abs(waitFor(last, (105n * Q) / 2n) - HALF) <= 1);
  assert.ok(Math.abs(waitFor(last, (105n * Q) / 4n) - 2 * HALF) <= 1);
  assert.ok(Math.abs(waitFor(last, (105n * Q * 3n) / 4n) - HALF / 2) <= 1);
  assert.equal(waitFor(last, 0n), Infinity);
});
test('both contracts go through the deterministic deployer', () => {
  for (const t of deployTxs()) assert.equal(t.to.toLowerCase(), '0x4e59b44847b379578588920ca78fbf26c0b4956c');
  assert.notEqual(TWAIN, PAYER);
});
test('one payout only mixes coins that pay in the same token', () => {
  const coin = (n: number, pays: string | null) => ({ address: at(n), quote: { address: pays ?? NATIVE, native: !pays } }) as never;
  const all = [coin(1, null), coin(2, at(77)), coin(3, null), coin(4, null)];
  assert.deepEqual(crew(all[0]!, all, (c) => (c.address === at(4) ? 10 : 5000)).map((c) => c.address), [at(1), at(3)]);
});
test('a basket is described by what is inside', () => {
  const make = (symbol: string, legs: [string, number][]) => basket({ address: at(5), symbol, name: symbol, legs: legs.map(([s, w], i) => ({ address: at(i + 10), symbol: s, weightBps: w })) } as unknown as Composite);
  const elon = make('ELON', [['EQSPCX', 4000], ['EQTSLA', 6000]]);
  assert.equal(brief(elon), 'Tesla and SpaceX');
  assert.equal(inside(elon), 'Tesla and SpaceX stock tokens');
  const rock = make('BEDROCK', [['WHYPE', 5000], ['KNTQ', 4950], ['DUST', 50]]);
  assert.equal(inside(rock), 'HYPE and KNTQ');
  assert.equal(brief(make('MEGACAP', [['wSPYx', 5000], ['wQQQx', 3000], ['wNVDAx', 2000]])), 'MEGACAP');
});
test('numbers read the way people write them', () => {
  assert.equal(and(['a', 'b', 'c']), 'a, b and c');
  assert.equal(usd(1234.5), '$1,235');
  assert.equal(usd(0.0073), '$0.0073');
  assert.equal(span(3 * 3.6e6), '3 hours');
  assert.equal(span(72 * 3.6e6), '3 days');
});
