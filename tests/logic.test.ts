import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pairKey, seam, seamInCircle } from '../src/seam.ts';
import { twainName, twainSymbol } from '../src/name.ts';
import { ADDR, NATIVE, claimMask, path, recipe, type Asset } from '../src/chain.ts';

const asset = (n: number, rewardAsset: string | null = null, symbol = `T${n}`): Asset => ({
  address: `0x${n.toString(16).padStart(40, '0')}`, symbol, name: symbol, decimals: 18, usd: 1,
  rewardAsset: rewardAsset as Asset['rewardAsset'], launch: true, blocked: null, route: { hops: [] },
});
const whype = { ...asset(1), address: ADDR.whype, symbol: 'WHYPE', launch: false } as Asset;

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
test('names are sayable, short and never just one of the two', () => {
  const coin = (symbol: string, name = symbol) => ({ symbol, name });
  const words = ['BLOB', 'CHAMELEON', 'LEASH', 'EQTR', '67', 'e/acc', 'SPHINCS+', 'INK', 'TIDE', 'MONTRA', 'AGI', 'LONGCAT'];
  for (const a of words) for (const b of words) {
    if (a === b) continue;
    const made = twainName(coin(a), coin(b));
    assert.ok(made.length >= 3 && made.length <= 12, `${a}+${b}=${made}`);
    assert.notEqual(made.toLowerCase(), a.toLowerCase());
    assert.match(twainSymbol(made), /^[\p{L}\p{N}]{2,10}$/u);
  }
});
test('holder rewards are collected, and the token that pays them is held', () => {
  const made = recipe(asset(9, NATIVE), asset(5, NATIVE), () => whype);
  assert.deepEqual(made.map((p) => p.asset.symbol), ['T5', 'T9', 'WHYPE']);
  assert.equal(claimMask(made), 0b011n);
  assert.deepEqual(made.map((p) => p.floor), [false, false, true]);
});
test('a coin paying rewards in its own partner needs no third token', () => {
  const partner = asset(3);
  const made = recipe(asset(7, partner.address), partner, () => undefined);
  assert.equal(made.length, 2);
  assert.equal(claimMask(made), 0b10n);
});
test('a reward token Twain cannot hold stops the strike instead of losing rewards', () => {
  assert.throws(() => recipe(asset(7, asset(8).address), asset(2), () => undefined), /can't hold/);
});
test('paths name pools from the right end', () => {
  const [q, t] = [asset(2).address, asset(1).address];
  const hop = (a: string, b: string) => ({ kind: 'launch', currency0: a, currency1: b, fee: 1, tickSpacing: 1, hooks: NATIVE }) as never;
  const hops = [hop(NATIVE, q), hop(t, q)];
  assert.deepEqual(path(hops, 'out').map((p) => p.intermediateCurrency), [NATIVE, q]);
  assert.deepEqual(path(hops, 'in').map((p) => p.intermediateCurrency), [q, t]);
});

test('a coin still charging its launch fee cannot be struck', async () => {
  const { noSnipeFee } = await import('../src/api.ts');
  const real = globalThis.fetch, now = Date.now();
  globalThis.fetch = (async () => new Response(JSON.stringify({ pool: { earlyBuyFeeUntil: now + 5 * 60_000 } }))) as typeof fetch;
  try {
    const coin = (n: number, launchedAt: number) => ({ address: `0x${String(n).padStart(40, '0')}` as const, symbol: 'NEW', launchedAt });
    await assert.rejects(noSnipeFee([coin(1, now - 60_000)], now), /up to 99%.*6 min/);
    await noSnipeFee([coin(2, now - 3_600_000)], now);
    await noSnipeFee([coin(1, now - 60_000)], now + 7 * 60_000);
  } finally { globalThis.fetch = real; }
});
