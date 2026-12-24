// The 99.9% check from the command line. Runs what the page's "For judges" section runs: strike a pair and split it,
// simulated on live Elysium. Spends nothing and needs no key.
//   node scripts/prove.ts BLOB CHAMELEON 0.05     one pair
//   node scripts/prove.ts --sweep 40              that many different random pairs from today's 50 busiest coins
import { formatEther, formatUnits } from 'viem';
import { topCoins } from '../src/api.ts';
import { hypeShare, rehearse, share } from '../src/rehearse.ts';

const coins = await topCoins(50);
const args = process.argv.slice(2);
if (args[0] === '--sweep') {
  const want = Number(args[1] ?? 40);
  const pairs = coins.flatMap((a, i) => coins.slice(i + 1).map((b) => [a, b] as const)).sort(() => Math.random() - 0.5).slice(0, want);
  let ok = 0, low = 100;
  const paid: number[] = [];
  const failed: string[] = [];
  const work = [...pairs];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let p = work.pop(); p; p = work.pop()) {
      try { const r = await rehearse(p[0], p[1], '0.05'); ok++; low = Math.min(low, ...r.sides.map(share)); paid.push(hypeShare(r)); }
      catch (e) { failed.push(`${p[0].symbol} + ${p[1].symbol}: ${(e as Error).message.split('\n')[0]!.slice(0, 160)}`); }
    }
  }));
  console.log(`${ok} of ${pairs.length} random pairs struck and split. Least that came back of any side: ${low.toFixed(4)}%`);
  paid.sort((x, y) => x - y);
  if (paid.length) console.log(`Split straight into HYPE instead, the middle pair paid back ${paid[paid.length >> 1]!.toFixed(1)}% and the worst ${paid[0]!.toFixed(1)}%, after the pools' trading fees both ways`);
  failed.forEach((f) => console.log('  failed', f));
} else {
  const [x = 'BLOB', y = 'CHAMELEON', hype = '0.05'] = args;
  const find = (s: string) => coins.find((c) => c.symbol.toLowerCase() === s.toLowerCase()) ?? (() => { throw new Error(`${s} isn't in Montra's 50 busiest coins today`); })();
  const r = await rehearse(find(x), find(y), hype);
  console.log(`Struck ${x} + ${y} for ${formatEther(r.cost).slice(0, 8)} HYPE in one transaction, ${r.gas} gas. Coin received: ${formatEther(r.coin)}`);
  r.sides.forEach((s) => console.log(`  ${s.symbol}: put in ${formatUnits(s.put, s.decimals)}, got back ${formatUnits(s.back, s.decimals)} (${share(s).toFixed(2)}%)`));
  console.log(`Split straight into HYPE instead: ${formatEther(r.hype).slice(0, 8)} HYPE (${hypeShare(r).toFixed(1)}%), after the pools' trading fees both ways`);
  console.log(`Block ${r.block}`);
}
