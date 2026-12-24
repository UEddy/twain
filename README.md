# Twain

![A coin whose left half is CHAMELEON and whose right half reads SpaceX and Tesla](public/card.png)

Keep your Montra coin and get its pay in stock tokens.

Many Montra coins pay their holders in HYPE or KNTQ. Put yours in Twain and that pay arrives as a [Montra composite](https://composites.montramarkets.xyz) you choose, such as ELON, a basket of SpaceX and Tesla stock tokens. The coin stays yours, and you can take it out or sell it whenever you like.

*Twain* is the old English word for two. When two people made a deal in the Middle Ages, the scribe wrote it out twice on one sheet and cut the sheet along a jagged line. Only the true halves fit back together. Here one half is your coin and the other is what it pays you.

Built for the Montra Composites Competition, December 2026.

## For judges

Open [playtwain.vercel.app/#judges](https://playtwain.vercel.app/#judges). You don't need a wallet, and nothing is signed or spent.

- **Pay real holders** takes the largest real holders of five coins and copies live Elysium. Their coins go in, an hour of pay arrives, one transaction turns it into a basket for all of them, and their coins come back out.
- **Try to cheat it** makes the same start, then tries to steal the payout six ways. The contract refuses all six.

[Watch the 37-second demo](https://playtwain.vercel.app/demo.mp4), or read [the contract](contracts/src/Twain.sol).

## On Elysium

Both contracts are live, and a first coin is in.

- Twain: [`0x16C289F2759005311808766Ea8B8991202d8deF5`](https://elysium.kinetiq.xyz/address/0x16C289F2759005311808766Ea8B8991202d8deF5)
- Payer: [`0xB091831a8eCB9748A966E1ee31faCAB8D1780Cb5`](https://elysium.kinetiq.xyz/address/0xB091831a8eCB9748A966E1ee31faCAB8D1780Cb5)
- First deposit: [CHAMELEON, to be paid in ELON](https://elysium.kinetiq.xyz/tx/0x2abf1e0a4809962b1aae3414b67cfff19b7b36e1ecf6f10bab852fef10c40442). It's about 2 cents, put in by us to test the real thing.

## The number

**4 cents** of gas pays 15 holders across five coins in one transaction.

We ran it on a copy of live Elysium at block 30,801,152, with real holders of CHAMELEON, MAX, EACCAT, HYPEPE and TESTICLES. An hour of their pay, 0.0110 HYPE, became 0.0708 ELON worth $0.74. All 15 got their coins back in full.

Coins that pay in KNTQ work too. The same run with BLOB, ETHEL, e/acc, SENDU and KAI turned 4.30 KNTQ into MEGACAP, for a little over 4 cents of gas.

Run it yourself. It spends nothing and needs no key.

```sh
npm install
npm run prove -- CHAMELEON ELON
npm run prove -- BLOB MEGACAP
```

## Why composites

Most coins pay an hourly trickle. Split a few cents across three stock tokens for each of a hundred holders and you need three hundred transfers, and the gas costs more than the pay.

A composite share stands for the whole basket. Twain makes one purchase, the vault holds the shares, and each depositor owns an exact part of them. Collecting is one transfer. Whoever wants the tokens inside can open their share later with Montra's `redeem`, which charges no fee.

## How a payout works

1. You `deposit` a coin and name a composite. Twain keeps a running total of what the coin has paid per token, so someone who joins later has no claim on earlier pay.
2. Pay builds up. Coins that pay in the same token and point at the same composite can share one payout.
3. Anyone calls `pay`. They get the waiting HYPE, KNTQ or MONTRA and have to deliver at least the vault's asking price in composite shares, or the call fails.
4. Depositors `collect` their shares.

The asking price starts 5% above the last payout and halves over four days, so somebody can soon meet it. In the runs above it took about 13 hours to reach the market. The vault uses no price feed.

That has a limit. A fair price depends on somebody stepping in on time. If a payout sits ignored for days, whoever triggers it pays less than the market. Two rules hold that down: the price stops falling when too little is waiting, and it never goes below a quarter of its opening price.

If you'd rather not wait, `take` converts your own pay at a price you sign, or hands it over as it is.

| Contract | What it does |
| --- | --- |
| [`Twain.sol`](contracts/src/Twain.sol) | Holds coins, tracks what each depositor is owed, and checks payouts. It has no owner, fee, upgrade or pause. |
| [`Payer.sol`](contracts/src/Payer.sol) | Fills a payout. It swaps to HYPE through Montra's launch router if needed, then calls Montra's `zapIn`. Anyone can write a different one. |

These four get shared payouts:

| Basket | What it holds |
| --- | --- |
| ELON | SpaceX and Tesla stock tokens |
| MEGACAP | S&P 500, Nasdaq and Nvidia stock tokens |
| COMPUTE | Nvidia, SpaceX, ANT and Micron stock tokens |
| BEDROCK | HYPE, KNTQ and MONTRA |

We ran the full trip with all four. It cost 4 to 7 cents of gas to pay 15 holders, and COMPUTE cost the most because it holds the most tokens. With other composites you convert your own pay when you like.

## What has been checked

```sh
cd contracts && forge test
```

Eleven tests run on a copy of live Elysium. They cover payouts across several coins, KNTQ coins, selling from the vault, refusing low prices, reentry, and tokens that Montra didn't launch. Six more use made-up coins, including one that checks thousands of random deposits, withdrawals and payouts against a plain ledger. That test found two rounding mistakes in an earlier draft, both fixed.

The first version we put on Elysium had a flaw: its price kept falling after a pot was emptied, so somebody could have bought later payouts cheaply. No payout was lost. This version fixes it, and `test_the_clock_stops_when_the_pot_is_taken` covers it.

Nobody outside this project has audited the contracts.

## What to expect

- Pay depends on trading. On the day we checked, $1,000 of CHAMELEON earned its holders about 47 cents. Many coins earn less, and a quiet coin earns nothing.
- Stock tokens follow a share's price. They aren't shares.
- While your coin is in Twain, the vault is its holder on chain. Montra's own `pushRewards` skips contracts, so the vault claims the pay itself.
- The asking price only starts falling once somebody touches the vault with enough waiting. The page has a button for it.
- Twain is an independent app, not made by Montra.

## Run it

```sh
npm install
npm run dev
npm test
npm run build
```

Vite, TypeScript, three.js and viem. It's a static site with no server, no keys and no tracking. Prices, logos and routes come from Montra's public API.

| File | What's in it |
| --- | --- |
| `src/vault.ts` | Calls to the contracts, and sizing a purchase |
| `src/rehearse.ts` | The run with no wallet, used by the page and the command line |
| `src/sheets.ts` | The dialogs that sign transactions |
| `src/coin3d.ts` | The coin: two solid halves that only fit each other |
| `src/seam.ts` | The cut |
| `scripts/freeze.ts` | Works out the contract addresses and opening prices |

MIT licence. The music in the demo isn't covered by it.
