// The simulation from the page, on the command line. It spends nothing and needs no key.
//   npm run prove                     CHAMELEON and four more coins, paid in ELON
//   npm run prove -- BLOB MEGACAP     any holder-paying coin and any shared basket
import { formatEther } from 'viem';
import { baskets, payingCoins } from '../src/api.ts';
import { cheat, crew, rehearse } from '../src/rehearse.ts';
import { earning } from '../src/vault.ts';

const [name = 'CHAMELEON', into = 'ELON'] = process.argv.slice(2);
const [coins, all] = await Promise.all([payingCoins(), baskets()]);
const first = coins.find((c) => c.symbol.toLowerCase() === name.toLowerCase());
const basket = all.find((b) => b.symbol.toLowerCase() === into.toLowerCase() && b.byMontra) ?? all.find((b) => b.symbol.toLowerCase() === into.toLowerCase());
if (!first || !basket) throw new Error(`${first ? into : name} isn't on Montra's busy list today`);
const rates = await earning(coins);
const list = crew(first, coins, (c) => rates.get(c.address.toLowerCase())?.heldUsd ?? 0);
const [r, refused] = await Promise.all([rehearse(list, basket.address), cheat(list, basket.address)]);
const usd = basket.value?.usd ?? 0;
const hype = 1 / Number(basket.value?.hype) * usd;
console.log(`Block ${r.block}. ${r.people.length} real holders of ${list.map((c) => c.symbol).join(', ')}`);
console.log(`One transaction turned an hour of pay (${formatEther(r.amount)} ${first.quote.symbol}) into ${formatEther(r.shares)} ${basket.symbol}, worth $${(Number(formatEther(r.shares)) * usd).toFixed(2)}`);
console.log(`Gas ${r.gas}, about $${(Number(formatEther(r.gas * r.gasPrice)) * hype).toFixed(3)}. The asking price was met after ${(r.waited / 3600).toFixed(1)} hours`);
r.people.forEach((p) => console.log(`  ${p.coin.symbol.padEnd(12)} ${p.who.slice(0, 8)} got $${(Number(formatEther(p.got)) * usd).toFixed(4)} of ${basket.symbol}, coins back in full: ${p.whole}`));
refused.forEach((x) => console.log(`  ${x.refused ? 'Refused ' : 'ALLOWED '} ${x.what}`));
