# Twain

![Chamepe, a coin struck from CHAMELEON and HYPEPE](public/card.png)

Can't pick just one Montra coin? Strike any two into one real token, half of each. Split it whenever you like and take both halves back, or HYPE.

*Twain* is the old English word for two. When two people made a deal in the Middle Ages, the scribe wrote it out twice on one sheet and cut the sheet along a jagged line. Only the true halves fit back together. Each pair of coins in Twain gets its own jagged cut, worked out from the two token addresses, and that cut runs through the coin and the whole page.

Built for the Montra Composites Competition, December 2026.

## For judges

Open [playtwain.vercel.app/#judges](https://playtwain.vercel.app/#judges) and press **Simulate**. The page simulates the whole trip on live Elysium state with a pretend balance: buy both coins, mint the composite, then split it back into both coins or into HYPE. You don't need a wallet or any HYPE, and nothing is signed or spent. It runs the steps a wallet would sign. The receipt shows how much of each coin came back, and what splitting into HYPE would pay.

**Test 10 random pairs** checks the 99.9% below on ten pairs picked in front of you.

[Watch the 37-second demo](https://playtwain.vercel.app/demo.mp4).

## Try it

You don’t need a wallet to play. Open [playtwain.vercel.app](https://playtwain.vercel.app), press **Strike**, and drag the coin to turn it over. The back shows the other half of each logo. **New pair** picks two more coins. The map lower down holds all 1,225 pairs you can make from Montra's 50 busiest coins, and a diamond lights up when you strike its pair.

**Strike it for real** mints the coin on Elysium from your own wallet. 0.01 HYPE is enough.

## Why hold a twain

- **One buy, one token.** Back two coins at once without choosing between them, and collect holder rewards from both.
- **One way out.** Split it into both coins, or straight into HYPE without selling each half yourself.
- **Easy to give.** Strike a coin straight into a friend's wallet. They can split it whenever they like.

The amounts inside never change. If one coin outruns the other, it becomes the bigger half, and Your coins shows which one is ahead.

## The number

**99.9%** of both coins come back when you split.

We took 40 random pairs from the 50 busiest coins and simulated the full trip on live Elysium: buy both sides, mint, redeem. All 40 worked, and the least that came back of any side was 99.8999%. Montra's contract locks the other 0.1% inside a new composite for good, so its supply can never reach zero.

That figure counts coins, so it leaves out what you pay to buy them. Each coin's own pool takes a trading fee, when you buy and again if you sell. For today's 50 busiest coins it runs from 1% to 5%. The page shows both fees before you mint.

Splitting into HYPE sells both coins, so it pays those fees twice. We ran that on 40 random pairs too. The middle one paid back 96.0% of the HYPE spent and the worst paid 91.9%. Coins outside the busiest 50 can pay back less.

Run it yourself. It spends nothing and needs no key.

```sh
npm install
npm run prove -- BLOB CHAMELEON 0.05
npm run prove -- --sweep 40
```

## How it uses composites

A twain is a [Montra composite](https://composites.montramarkets.xyz) holding two coins. Twain has no contracts of its own.

| You do this | This happens on Elysium |
| --- | --- |
| Strike a new pair | One transaction through Multicall3: Uniswap's Universal Router buys the exact amount of both coins, the factory's `create` seals them in a new composite, and the coin goes to your wallet. If any step fails, they all undo. |
| Strike a pair that already exists | Montra's zap, `zapIn`, buys and mints more of the same coin at its current mix. You can still ask for a separate new one. |
| Strike one for a friend | The same transaction, with the coin sent to their wallet. |
| Split into both coins | `redeem` burns the coin and pays you both halves. |
| Split into HYPE | You let Montra's zap take the coin, then `zapOut` redeems it, sells both halves and pays you HYPE. |

Holder rewards need care in two places:

- **When you strike.** Many Montra coins pay their holders. A composite made without the right `claimMask` loses those rewards for good, and `create` fails unless it also holds the token they're paid in. Twain sets the mask for both sides and adds a speck of the reward token for you.
- **When you split.** `redeem` doesn't collect rewards still waiting outside the coin, so someone who splits too early leaves them to the other holders. Twain looks first, and when they'd add more than about 0.1% to what you get back, it calls `harvest` before the split.

Because the mint goes through Multicall3, Montra lists Multicall3 as the coin's creator. The coin itself goes to your wallet.

Two-coin composites made elsewhere show up in Twain too. You can strike more of any that Montra can route from HYPE.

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
| `src/chain.ts` | Recipes, quotes and the transactions |
| `src/rehearse.ts` | The simulated trip, used by the page and the command line |
| `src/coin3d.ts` | The coin: two solid halves that only fit each other |
| `src/seam.ts` | The cut |
| `src/name.ts` | How BLOB and LEASH become Bleash |
| `scripts/prove.ts` | The 99.9% check from the command line |

## What to expect

- Coins can fall to nothing, and two halves can fall together.
- Twain is an independent app, not made by Montra. The contracts belong to Montra and Uniswap, and Twain only writes the transaction you sign.
- A new coin's pool can charge early buyers up to 99% for its first half hour. Twain won't strike a coin until that's over.
- Coins you strike for fun stay in your browser. Clear its storage and they're gone.

MIT licence. The music in the demo isn't covered by it.
