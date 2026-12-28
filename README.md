<div align="center">
  <img src="web/public/assets/haircut-mark.svg" width="84" height="84" alt="Haircut logo: a coin with a slice cut off">
  <h1>Haircut</h1>
  <p><strong>Can you sell it before the liquidity is gone?</strong></p>
  <p>Estimate the proceeds of a $1,000 sale against a Solana liquidity pool, before fees.</p>
  <p><a href="https://haircut-phi.vercel.app/"><strong>Open live demo</strong></a> · <a href="#three-minute-route">Three-minute route</a> · <a href="#run-it">Run it</a> · <a href="docs/CONCEPT.md">Concept</a> · <a href="docs/ARCHITECTURE.md">Architecture</a> · <a href="https://www.coingecko.com/en/api">Powered by CoinGecko API</a></p>
</div>

![Landing page after a guess: the coin is cut, a $1,000 sale of BALL returns an estimated $627, a 37% haircut](docs/screenshots/landing.png)

## The problem

The price of a long-tail token holds only for a tiny sale. A real one moves its own pool, and a pool can drain while the chart still looks calm. The **haircut** is the part of the sale that does not come back.

We modeled a hypothetical $1,000 into all 171 constant-product pools of one Solana snapshot (2026-12-27 19:49 UTC):

| Pools | Median return | Median haircut | Return less than half |
| --- | ---: | ---: | ---: |
| 78 active | **$950** | 5% | 4 |
| 93 dead (Zombie, or no trades in 24h) | **$1** | over 99% | 76 |

Eight established tokens, from JUP to ORCA, return $989 to $1,000 under the same rules. These are estimates from the reported pool reserve, before fees. Active pools hold at least $1,000 by rule, so part of the gap comes from the definition. [The rules](docs/ARCHITECTURE.md#the-rules)

## What it does

| Screen | Your question | The answer |
| --- | --- | --- |
| **Landing** (`/`) | Can you guess what comes back? | A bet on five real tokens, the reason for the loss in one pool, and all pools of the study as cut coins |
| **Explore Cases** | How bad can it get? | Real tokens where the same sale lost the most in six hours |
| **Token Case** | What if I sell this one? | Dollars back and the haircut, now and six hours ago, its rank among active pools, and the transactions behind it |
| **Wallet Exposure** | What is my wallet worth in cash? | Dollars back for every position, read-only |

Each token gets one of three verdicts: **Healthy**, **Draining / Trap** or **Dead / Zombie**. When the data is missing, the screen says so instead of guessing.

## Three-minute route

| | Do this | What you see |
| --- | --- | --- |
| 1 | Look at the card below | One finding, ready for X, with its time and CoinGecko attribution |
| 2 | Open **Explore Cases** and pick a case | For $DOOM the sale returns $857, a 14% haircut. Six hours earlier it was $902. 58 of 63 active pools return more |
| 3 | Type 5000 into **Your position** | What a larger sale returns. The $DOOM pool pays $2,731, a 45% haircut |
| 4 | Open a transaction | The trade on Solscan |
| 5 | Open **Wallet Exposure** and press **Try the busiest $DOOM wallet** | Dollars back for each of its positions |

![Share card: DOOM, 14% haircut. Selling $1,000 returns $857, against $902 six hours earlier and a median of $976 in active pools](docs/screenshots/case-card.png)

| Explore Cases | Token Case | Wallet Exposure |
| --- | --- | --- |
| ![Explore Cases: a $1,000 sale of BALL returns $627, a 37% haircut](docs/screenshots/explore-cases.png) | ![Token Case for DOOM with the sale return, the baseline and a position calculator](docs/screenshots/token-case.png) | ![Wallet Exposure with the total a wallet would return and each position's verdict](docs/screenshots/wallet-exposure.png) |

## Why you can trust it

- **Every number is an estimate you can check.** The [formula](docs/ARCHITECTURE.md#sale-and-haircut) is one line, each case links its transactions, and [what was not checked](docs/ARCHITECTURE.md#what-is-checked) is written down.
- **The key stays on the server.** Every CoinGecko call goes through one paced, cached client.
- **Your wallet leaks nothing.** Only the public address is read. It is never logged, stored, returned or put in a URL, and nothing is signed.

The verdict describes the pool now. It does not predict the price.

## Run it

Node.js 24 and pnpm 11.25.0:

```sh
cp .env.example .env
pnpm install --frozen-lockfile
pnpm dev
```

Open `http://localhost:5173`. Add a CoinGecko Analyst key as `COINGECKO_API` in `.env` for the full data. A free Demo key as `COINGECKO_DEMO_API` is enough for snapshots. Without a key the app uses the slower public GeckoTerminal API, and Wallet Exposure is unavailable. The first snapshot takes a few minutes, and cases need a second one about six hours later.

There is no database: snapshots are compressed JSON files in `data/store`, and a deployment carries them with it ([Storage](docs/ARCHITECTURE.md#storage)).

`pnpm test` and `pnpm typecheck` check the code.

## How CoinGecko API is used

CoinGecko supplies every market number in the product. `{solana}` is `/onchain/networks/solana`.

| Endpoint | What it gives the reader |
| --- | --- |
| `{solana}/trending_pools`, `new_pools`, `/onchain/pools/megafilter` | The tokens each snapshot covers |
| `{solana}/pools/multi/{pools}` | Reserve, price and volume again each snapshot, so a drain is visible |
| `{solana}/tokens/{mint}`, `/pools` | A missing image, and the main pool of a token outside the snapshot |
| `{solana}/pools/{pool}/trades/range`, `/trades` | Who traded, with transaction hashes |
| `{solana}/pools/{pool}/liquidity_events` | Liquidity added and removed |
| `{solana}/tokens/{mint}/top_holders`, `/holders_chart` | Whether a busy wallet still holds, and holder growth |
| `/onchain/wallets/{address}/balances` | Wallet positions |

Cache times and limits are in [Architecture](docs/ARCHITECTURE.md#coingecko-api-and-caching).

## How Solana is used

- **Pools and tokens.** Every case is a Solana mint and its main pool on PumpSwap, Raydium, Orca, Meteora or another DEX. The sale formula follows the pool type.
- **Wallets.** Phantom, Solflare and Backpack connect through the Wallet Standard and share only the public address. A pasted address works too.
- **Transactions.** Trades and liquidity events open on Solscan by signature.
- **Metadata.** Missing token images are read from Token-2022 or Metaplex accounts over Solana RPC.

## Documents

- [Concept](docs/CONCEPT.md): the problem, the value, the path, the promises and [where Haircut comes from](docs/CONCEPT.md#where-it-comes-from).
- [Architecture](docs/ARCHITECTURE.md): how it works, the [file map](docs/ARCHITECTURE.md#file-map), the rules, the API and security.
