// The dialogs that move real coins: putting one in, managing it, paying everyone, and opening a basket.
import { decodeFunctionResult, erc20Abi, parseUnits, type Address } from 'viem';
import { asset, type Coin } from './api.ts';
import { flatCoin } from './art.ts';
import { asCoin, brief, inside, type Basket } from './basket.ts';
import { ADDR, NATIVE, allowSale, client, compositeAbi, pretend, saleQuote, saleTx, same, soon, splitTx, type Tx } from './chain.ts';
import { $, button, el, hype, link, num, rows, span, units, usd, type Kid } from './dom.ts';
import { play } from './sound.ts';
import { PAYER, TWAIN, approve, buy, canBuy, clock, collect, deployTx, deposit, isLive, looks, pay, recipeOf, sell, startClock, take, twainAbi, waitFor, withdraw, type Seat } from './vault.ts';
import * as wallet from './wallet.ts';

export const box = $<HTMLDialogElement>('sheet');
let changed: () => void = () => {};
export const onDone = (fn: () => void) => (changed = fn);
let ensure: () => Promise<boolean> = async () => !!wallet.account;
export const useWallet = (fn: () => Promise<boolean>) => (ensure = fn);

function open(title: string, ...kids: Kid[]) {
  $('sheet-title').textContent = title;
  $('sheet-body').replaceChildren(...kids.filter((k): k is Node | string => k !== null && k !== false));
  if (!box.open) box.showModal();
}
const says = () => { const p = el('p', { class: 'note' }); p.setAttribute('role', 'status'); return p; };
export const paysIn = (c: Coin) => (c.quote.native ? NATIVE : c.quote.address);
const seen = (hash: string) => el('p', { class: 'links' }, link('See the transaction', `https://elysium.kinetiq.xyz/tx/${hash}`));

type Step = { ask: string; busy: string; tx: () => Promise<Tx> | Tx };
/** Walk through one or more signatures on a single button. Each is checked on chain just before the wallet opens. */
async function sign(go: HTMLButtonElement, note: HTMLElement, steps: Step[], from = { at: 0 }): Promise<string | null> {
  const label = go.textContent!;
  go.disabled = true;
  note.textContent = '';
  let hash = '';
  try {
    for (; from.at < steps.length; from.at++) {
      const s = steps[from.at]!;
      go.textContent = 'Checking it on Elysium';
      const tx = await s.tx();
      await client.call({ account: wallet.account!, ...tx });
      go.textContent = s.ask;
      hash = (await wallet.send(tx, () => (go.textContent = s.busy))).transactionHash;
    }
    return hash;
  } catch (e) {
    note.textContent = wallet.explain(e);
    go.disabled = false;
    go.textContent = from.at ? 'Carry on' : label;
    return null;
  }
}
async function done(title: string, coin: Coin, basket: Basket | null, text: string, hash: string) {
  play('strike');
  const pic = el('div', { class: 'made' });
  if (basket) pic.append(await flatCoin(coin, asCoin(basket), 200));
  open(title, basket ? pic : null, el('p', {}, text), seen(hash));
  changed();
}
const notLive = () => open('Not open yet', el('p', {}, 'Twain’s contract isn’t on Elysium yet, so there’s nothing to put a coin into. Everything else on this page works, and For judges runs the whole trip on live Elysium with real holders’ balances.'), button('Run it without a wallet', () => { box.close(); $('judges').scrollIntoView(); $('run-pay').click(); }, 'solid wide'));

/** An amount box with quarter, half and all of it. */
function amountOf(max: bigint, symbol: string, change: () => void) {
  const input = el('input', { id: 'amount', inputMode: 'decimal', autocomplete: 'off', oninput: change });
  let exact: bigint | null = null;
  const set = (part: bigint) => { exact = (max * part) / 100n; input.value = String(num(exact)); change(); exact = (max * part) / 100n; };
  input.addEventListener('input', () => (exact = null));
  return {
    parts: [el('label', { htmlFor: 'amount' }, `How much ${symbol}`), input, el('div', { class: 'chips' }, button('A quarter', () => set(25n), 'outline small'), button('Half', () => set(50n), 'outline small'), button('All of it', () => set(100n), 'outline small'))],
    set,
    /** Null when it isn't an amount this wallet can use. */
    get: (): bigint | null => {
      if (exact !== null) return exact > 0n ? exact : null;
      try { const v = parseUnits(input.value.trim().replace(/,/g, '') as `${number}`, 18); return v > 0n && v <= max ? v : null; } catch { return null; }
    },
  };
}

// ------------------------------------------------------------------ put a coin in
export async function putIn(coin: Coin, basket: Basket, perThousand: number | null) {
  if (!(await isLive())) return notLive();
  if (!wallet.account && !(await ensure())) return;
  const me = wallet.account!;
  open(`Put ${coin.symbol} in`, el('p', {}, 'Looking at your wallet.'));
  let held: bigint, allowed: bigint;
  try {
    [held, allowed] = await Promise.all([client.readContract({ address: coin.address, abi: erc20Abi, functionName: 'balanceOf', args: [me] }), client.readContract({ address: coin.address, abi: erc20Abi, functionName: 'allowance', args: [me, TWAIN] })]);
  } catch (e) { return open(`Put ${coin.symbol} in`, el('p', {}, wallet.explain(e))); }
  if (!held) return open(`Put ${coin.symbol} in`, el('p', {}, `This wallet doesn’t hold any ${coin.symbol} yet.`), el('p', { class: 'links' }, link(`Buy ${coin.symbol} on Montra`, `https://montramarkets.xyz/token/${coin.address}`)));
  const terms = el('div', { class: 'terms' });
  const note = says();
  const go = el('button', { type: 'button', class: 'solid wide' }, 'Put it in');
  const from = { at: 0 };
  const amount = amountOf(held, coin.symbol, () => {
    from.at = 0;
    go.textContent = 'Put it in';
    const n = amount.get();
    const worth = n && coin.priceUsd ? num(n) * coin.priceUsd : 0;
    go.disabled = !n;
    terms.replaceChildren(rows([
      ['Worth now', n ? usd(worth) : 'Enter an amount you hold'],
      ['Pays you in', inside(basket)],
      ...(n && perThousand ? [['Earned over the past day', `about ${usd((worth * perThousand) / 1000)}`] as [string, string]] : []),
    ]));
  });
  go.onclick = async () => {
    const n = amount.get();
    if (!n) return;
    const steps: Step[] = [
      ...(allowed >= n ? [] : [{ ask: `Confirm letting Twain take this ${coin.symbol}`, busy: 'Allowing', tx: () => approve(coin.address, n) }]),
      { ask: 'Confirm putting it in', busy: 'Putting it in', tx: () => deposit(coin.address, basket.address, n) },
    ];
    const hash = await sign(go, note, steps, from);
    if (hash) await done(`${coin.symbol} is in`, coin, basket, `It’s still yours. Its pay now arrives as ${inside(basket)}. You’ll find it under Your coins, where you can take it out or sell it.`, hash);
  };
  open(`Put ${coin.symbol} in`,
    el('p', {}, `Your ${coin.symbol} goes into Twain and only this wallet can take it out. What it pays arrives as ${basket.symbol}, a basket of ${inside(basket)}.`),
    ...amount.parts, terms, go, note,
    el('p', { class: 'fine' }, `This wallet holds ${units(held)} ${coin.symbol}. The contract is new and hasn’t been audited, so start small.`));
  amount.set(100n);
}

// ------------------------------------------------------------------ a coin that's in
export async function manage(seat: Seat, coin: Coin, basket: Basket) {
  const [me, pays] = [wallet.account!, paysIn(coin)];
  const body = el('div');
  const tabs = ([['Its pay', payTab], ['Take it out', outTab], ['Sell it', sellTab]] as const).map(([label, show]) => button(label, () => choose(show), 'outline small'));
  const choose = (show: () => void) => { tabs.forEach((t, i) => t.setAttribute('aria-pressed', String([payTab, outTab, sellTab][i] === show))); show(); };
  const name = coin.quote.symbol;

  function payTab() {
    const note = says();
    const kids: Kid[] = [rows([
      [`${basket.symbol} bought for you`, seat.shares ? `${units(seat.shares)}${basket.value?.usd ? `, ${usd(num(seat.shares) * basket.value.usd)}` : ''}` : 'None yet'],
      [`${name} not converted yet`, seat.unpaid ? `${units(seat.unpaid, coin.quote.decimals)}${coin.quote.usd ? `, ${usd(num(seat.unpaid, coin.quote.decimals) * coin.quote.usd)}` : ''}` : 'None yet'],
    ])];
    if (seat.shares) {
      const go = el('button', { type: 'button', class: 'solid wide' }, `Collect ${basket.symbol}`);
      go.onclick = async () => { const h = await sign(go, note, [{ ask: 'Confirm collecting', busy: 'Collecting', tx: () => collect([coin.address], basket.address) }]); if (h) await done('Collected', coin, basket, `${units(seat.shares)} ${basket.symbol} is in your wallet. Open it into ${brief(basket)} from Your coins whenever you like.`, h); };
      kids.push(go);
    }
    if (seat.unpaid) {
      const now = el('button', { type: 'button', class: `${seat.shares ? 'outline' : 'solid'} wide` }, `Turn my ${name} into ${basket.symbol} now`);
      now.onclick = async () => {
        const h = await sign(now, note, [{ ask: 'Confirm the purchase', busy: 'Buying your basket', tx: async () => take([coin.address], basket.address, await buy(pays, basket.address, seat.unpaid, me)) }]);
        if (h) await done('Paid', coin, basket, `Your pay became ${basket.symbol} and it’s in your wallet.`, h);
      };
      const raw = button(`Take it as ${name} instead`, () => void (async () => { const h = await sign(raw as HTMLButtonElement, note, [{ ask: 'Confirm in your wallet', busy: 'Sending', tx: () => take([coin.address], basket.address, null) }]); if (h) await done(`${name} sent`, coin, null, `Your ${name} is in your wallet.`, h); })(), 'link');
      kids.push(now, el('p', { class: 'note' }, 'Or wait for the next shared payout, when somebody else pays the gas. ', raw));
    }
    if (!seat.shares && !seat.unpaid) kids.push(el('p', { class: 'note' }, 'Pay builds up over about an hour after people trade the coin.'));
    body.replaceChildren(...kids.filter((k): k is Node => !!k), note);
  }

  function outTab() {
    const [note, go] = [says(), el('button', { type: 'button', class: 'solid wide' }, 'Take it out')];
    const amount = amountOf(seat.amount, coin.symbol, () => (go.disabled = !amount.get()));
    go.onclick = async () => {
      const n = amount.get();
      const h = n && (await sign(go, note, [{ ask: 'Confirm taking it out', busy: 'Taking it out', tx: () => withdraw(coin.address, basket.address, n) }]));
      if (h) await done(`${coin.symbol} is back`, coin, null, `${units(n as bigint)} ${coin.symbol} is in your wallet. Pay it already earned is still here for you to collect.`, h);
    };
    body.replaceChildren(...amount.parts, el('p', { class: 'note' }, 'No fee and no waiting.'), go, note);
    amount.set(100n);
  }

  function sellTab() {
    const [note, terms, go] = [says(), el('div', { class: 'terms' }), el('button', { type: 'button', class: 'solid wide' }, 'Sell')];
    let turn = 0, wait = 0, got = 0n;
    const quote = async () => {
      const mine = ++turn;
      const n = amount.get();
      go.disabled = true;
      if (!n) { terms.replaceChildren(rows([['You get', 'Enter an amount you have in']])); return; }
      try {
        const { data } = await client.call({ account: me, ...sell(coin.address, basket.address, n, 0n, await soon(client)) });
        if (mine !== turn) return;
        got = decodeFunctionResult({ abi: twainAbi, functionName: 'sell', data: data! });
        terms.replaceChildren(rows([['You get about', `${units(got, coin.quote.decimals)} ${name}`], ['At least', `${units((got * 97n) / 100n, coin.quote.decimals)} ${name}`]]));
        go.disabled = false;
      } catch (e) { if (mine === turn) note.textContent = wallet.explain(e); }
    };
    const amount = amountOf(seat.amount, coin.symbol, () => { clearTimeout(wait); go.disabled = true; wait = window.setTimeout(() => void quote(), 300); });
    go.onclick = async () => {
      const n = amount.get();
      const h = n && (await sign(go, note, [{ ask: 'Confirm the sale', busy: 'Selling', tx: async () => sell(coin.address, basket.address, n, (got * 97n) / 100n, await soon(client)) }]));
      if (h) await done('Sold', coin, null, `The ${name} is in your wallet. Pay the coin already earned is still here for you to collect.`, h);
    };
    body.replaceChildren(...amount.parts, terms, go, note, el('p', { class: 'fine' }, 'This goes through the coin’s own Montra pool, which charges its usual trading fee. Twain adds nothing.'));
    amount.set(100n);
  }
  open(`${coin.symbol}, paid in ${basket.symbol}`, el('div', { class: 'chips' }, ...tabs), body);
  choose(payTab);
}

// ------------------------------------------------------------------ pay everyone
export type Pot = { pays: Address; symbol: string; decimals: number; basket: Basket; coins: Address[]; waiting: bigint; people: number };
export async function payEveryone(pot: Pot) {
  if (!wallet.account && !(await ensure())) return;
  const [note, terms, go] = [says(), el('div', { class: 'terms' }), el('button', { type: 'button', class: 'solid wide', disabled: true }, 'Getting a price')];
  open('Pay everyone', el('p', {}, `This buys ${pot.basket.symbol} with the pay waiting in this row and hands ${pot.people === 1 ? 'the depositor' : `all ${pot.people} depositors`} their exact part. You pay the gas and keep the small change left from the purchase.`), terms, go, note);
  const order = async () => {
    const now = (await looks(pot.coins.map((coin) => ({ who: wallet.account!, coin, basket: pot.basket.address })))).reduce((s, x) => s + x.pot, 0n);
    return { now, buy: await buy(pot.pays, pot.basket.address, now, wallet.account!) };
  };
  let first: Awaited<ReturnType<typeof order>>;
  try {
    first = await order();
    terms.replaceChildren(rows([['Waiting', `${units(first.now, pot.decimals)} ${pot.symbol}`], ['Becomes', `${units(first.buy.shares)} ${pot.basket.symbol}`]]));
  } catch (e) { note.textContent = wallet.explain(e); go.textContent = 'Not yet'; return; }
  try {
    await client.call({ account: wallet.account!, ...pay(pot.coins, pot.basket.address, first.buy) });
    go.disabled = false;
    go.textContent = 'Pay everyone';
  } catch (e) {
    note.textContent = wallet.explain(e);
    go.textContent = 'Not yet';
    if (!wallet.isBelowAsk(e)) return;
    // The market can't meet the asking price yet. Say when it should, and start the countdown if nobody has.
    const [{ last, since }, head] = await Promise.all([clock(pot.pays, pot.basket.address), pretend.getBlock()]);
    const now = Number(head.timestamp);
    const wait = waitFor(last, (first.buy.rate * 998n) / 1000n);
    const text = (from: number) => `The asking price is still above the market. It falls a little each hour and should be low enough in about ${span(Math.max(60, from + wait - now) * 1000)}.`;
    if (since) { note.textContent = text(since); return; }
    note.textContent = 'The asking price is above the market, and it only starts falling once somebody starts the countdown. It costs gas only.';
    go.textContent = 'Start the countdown';
    go.disabled = false;
    go.onclick = async () => {
      const h = await sign(go, note, [{ ask: 'Confirm in your wallet', busy: 'Starting it', tx: () => startClock(wallet.account!, pot.coins, pot.basket.address) }]);
      if (h) { open('The countdown is on', el('p', {}, text(now)), el('p', {}, 'Come back then and press Pay everyone. Anyone else can do it too.'), seen(h)); changed(); }
    };
    return;
  }
  go.onclick = async () => {
    const h = await sign(go, note, [{ ask: 'Confirm the payout', busy: 'Paying everyone', tx: async () => pay(pot.coins, pot.basket.address, (await order()).buy) }]);
    if (h) { play('strike'); open('Everyone is paid', el('p', {}, `Their ${pot.basket.symbol} is ready to collect.`), seen(h)); changed(); }
  };
}

// ------------------------------------------------------------------ open a basket
export async function openBasket(basket: Basket, shares: bigint) {
  const [me, at] = [wallet.account!, basket.address];
  const [go, note, terms, text] = [el('button', { type: 'button', class: 'solid wide', disabled: true }, 'Looking inside'), says(), el('div', { class: 'terms' }), el('p')];
  const asTokens = button('The tokens inside', () => void show(false), 'outline small'), asHype = button('HYPE', () => void show(true), 'outline small');
  open(`Open ${basket.symbol}`, el('div', { class: 'chips' }, asTokens, asHype), text, terms, go, note);
  const sellable = canBuy(basket);
  const ready = (async () => {
    const [split, held, detail] = await Promise.all([splitTx(me, at, shares), client.readContract({ address: at, abi: compositeAbi, functionName: 'assets' }), recipeOf(at)]);
    const info = await Promise.all(held.map((x) => asset(x, basket.legs.find((l) => same(l.address, x))?.symbol ?? '').catch(() => undefined)));
    return { split, held, info, routes: held.map((x) => detail.recipe.find((l) => same(l.address, x))?.route?.hops ?? []) };
  })();
  let turn = 0;
  async function show(out: boolean) {
    const mine = ++turn;
    asTokens.setAttribute('aria-pressed', String(!out));
    asHype.setAttribute('aria-pressed', String(out));
    text.textContent = out ? 'The basket is opened, the tokens inside are sold, and the HYPE goes to your wallet.' : 'The basket is opened and the actual tokens go to your wallet. Montra charges no fee.';
    terms.replaceChildren();
    note.textContent = '';
    go.disabled = true;
    go.textContent = 'Looking inside';
    try {
      const { split, held, info, routes } = await ready;
      if (out && !(await sellable)) throw new Error('Montra has no route to HYPE for something in this basket. Open it into tokens instead.');
      const steps: Step[] = split.first ? [{ ask: 'Confirm collecting waiting rewards', busy: 'Collecting', tx: () => split.first! }] : [];
      if (out) {
        const paid = await saleQuote(me, at, shares, routes, split.first, split.out);
        if (mine !== turn) return;
        terms.replaceChildren(rows([['You get about', hype(paid.reduce((s, x) => s + x, 0n))]]));
        steps.push({ ask: 'Confirm letting Montra take the basket', busy: 'Allowing', tx: () => allowSale(at, shares) }, { ask: 'Confirm the sale', busy: 'Selling', tx: () => saleTx(me, at, shares, routes) });
      } else {
        if (mine !== turn) return;
        terms.replaceChildren(rows(held.map((x, i): [string, string] => [info[i]?.symbol ?? (same(x, ADDR.whype) ? 'WHYPE' : 'Token'), units(split.out[i]!, info[i]?.decimals ?? 18)])));
        steps.push({ ask: 'Confirm opening it', busy: 'Opening', tx: () => split.split });
      }
      if (steps.length > 1) note.textContent = `Your wallet will ask ${steps.length === 2 ? 'twice' : 'three times'}.`;
      go.textContent = out ? 'Sell it for HYPE' : 'Open it';
      go.disabled = false;
      const from = { at: 0 };
      go.onclick = async () => {
        asTokens.disabled = asHype.disabled = true;
        const h = await sign(go, note, steps, from);
        asTokens.disabled = asHype.disabled = false;
        if (h) { play('split'); open(out ? 'Sold' : 'Opened', el('p', {}, out ? 'The HYPE is in your wallet.' : `${brief(basket)} ${basket.says.length > 1 ? 'are' : 'is'} in your wallet.`), seen(h)); changed(); }
      };
    } catch (e) { if (mine === turn) { note.textContent = wallet.explain(e); go.textContent = 'Not available'; } }
  }
  await show(false);
}

// ------------------------------------------------------------------ putting the contracts on Elysium
/** Opened by adding ?deploy to the address. Whoever signs it gets no special powers: the contracts have no owner. */
export async function deploySheet() {
  const [note, go] = [says(), el('button', { type: 'button', class: 'solid wide' }, 'Put Twain on Elysium')];
  if (await isLive(true)) return open('Twain is on Elysium', el('p', {}, 'Both contracts are in place. There’s nothing left to do here.'), el('p', { class: 'links' }, link('See the contract', `https://elysium.kinetiq.xyz/address/${TWAIN}`)));
  open('Put Twain on Elysium', el('p', {}, 'One signature puts both contracts on Elysium. It costs gas only. The wallet that signs gets no special powers, because the contracts have no owner.'), rows([['Twain', TWAIN], ['Payer', PAYER]]), go, note);
  $('sheet-body').querySelector('dl')!.classList.add('addresses');
  go.onclick = async () => {
    if (!wallet.account && !(await ensure())) return;
    const h = await sign(go, note, [{ ask: 'Confirm in your wallet', busy: 'Putting it on Elysium', tx: deployTx }]);
    if (!h) return;
    for (let i = 0; i < 10 && !(await isLive(true)); i++) await new Promise((r) => setTimeout(r, 1000));
    open('Twain is on Elysium', el('p', {}, 'Both contracts are in place and the page is using them.'), seen(h));
    changed();
  };
}
/** Basket shares a wallet holds. */
export const sharesOf = async (who: Address, list: Basket[]) => {
  const read = await pretend.multicall({ contracts: list.map((b) => ({ address: b.address, abi: compositeAbi, functionName: 'balanceOf', args: [who] }) as const) });
  return list.flatMap((basket, i) => { const r = read[i]!; return r.status === 'success' && (r.result as bigint) > 10n ** 9n ? [{ basket, shares: r.result as bigint }] : []; });
};
