# Architecture

One Hono server collects Solana pools from CoinGecko, stores them as snapshots and answers three screens. The [Concept](CONCEPT.md) says why.

## How it works

```mermaid
flowchart LR
  CG[CoinGecko API] --> C[server/coingecko.ts<br/>key, pacing, cache]
  C --> S[Snapshot<br/>pools, state, reason]
  S --> DB[(JSON files<br/>data/store)]
  DB --> E[Explore Cases<br/>and Landing]
  DB --> T[Token Case]
  DB --> W[Wallet Exposure]
  C -- trades, holders, liquidity events --> T
  C -- wallet balances --> W
```

1. **Collect.** Read trending and new pools, pick each token's main pool and read known pools again.
2. **Classify.** Give each token a state and its reason. A snapshot is written whole or not at all.
3. **Price.** Pure functions turn a reserve into the dollars that come back, the rank and the verdict.
4. **Explain.** A Token Case adds trades, holders and liquidity events on request. What does not arrive within 4.5 seconds is shown as unavailable.

Decisions that shape it:

- **One door to CoinGecko.** The key, the pacing and the cache live in one file, and the browser talks to `/api` only.
- **Rules are pure functions.** The same code runs in the app, in the frozen cases and in the tests, without a network.
- **Parameters live in one file.** Every cutoff is in [methodology.ts](../shared/methodology.ts) with its meaning. The version is raised when results move.
- **No database.** Snapshots are compressed JSON files that ship with a deployment, so a hosted read needs no connection and no second service.
- **Text comes from templates.** No language model writes a finding. A sentence with a missing value or an untraced number is dropped.

**Stack.** Node.js 24, TypeScript, Hono, React, Vite, Tailwind, Recharts, Satori for PNG cards, Vercel. Remotion animates the landing page and loads after it; it is free for individuals and organizations of up to three people, and a larger one needs a [license](https://www.remotion.dev/docs/license).

## File map

Every source file, what it does and the test that reads it. `pnpm test` fails when a file is missing here.

### Collect and store

| File | What it does | Test |
| --- | --- | --- |
| [coingecko.ts](../server/coingecko.ts) | The only CoinGecko client: key, pacing, retry, cache | [coingecko-scope](../test/coingecko-scope.test.ts) |
| [snapshot.ts](../server/snapshot.ts) | Collects and stores a snapshot | [store](../test/store.test.ts) |
| [pools.ts](../server/universe/pools.ts) | Reads pool fields and picks the main pool | [pools](../test/pools.test.ts), [coingecko-evidence](../test/coingecko-evidence.test.ts) |
| [golden-read.ts](../server/golden-read.ts) | Reads holders, then trades, for the Golden state | [golden-read](../test/golden-read.test.ts) |
| [tracked.ts](../server/tracked.ts) | Tokens of the frozen cases, read again in every snapshot | |
| [local-snapshot-config.ts](../server/local-snapshot-config.ts) | Interval of the local collector | |
| [store.ts](../server/store.ts) | The questions screens ask of the stored snapshots | [store](../test/store.test.ts) |
| [store.ts](../server/storage/store.ts) | Reads the [store](#storage), and one write at a time | [store](../test/store.test.ts) |
| [format.ts](../server/storage/format.ts) | What each file holds, as columns, and which snapshots stay | [store](../test/store.test.ts) |
| [files.ts](../server/storage/files.ts) | Compressed files, checksums and the lock | [store](../test/store.test.ts) |

### Rules

| File | What it does | Test |
| --- | --- | --- |
| [exit-cost.ts](../shared/exit-cost.ts) | **The formula: dollars back and the haircut** | [exit-cost](../test/exit-cost.test.ts) |
| [exit-cost.ts](../server/lifecycle/exit-cost.ts) | Verdict, rank among active pools, study, sharpest cases | [exit-cost](../test/exit-cost.test.ts) |
| [liquidity.ts](../server/lifecycle/liquidity.ts) | Reserve change in six hours, split into price and liquidity | [liquidity](../test/liquidity.test.ts) |
| [zombie.ts](../server/detectors/zombie.ts) | Five signals of empty activity | [methodology](../test/methodology.test.ts) |
| [classify.ts](../server/lifecycle/classify.ts) | Seven states | [methodology](../test/methodology.test.ts), [invariants](../test/invariants.test.ts) |
| [flow.ts](../server/lifecycle/flow.ts) | Checks of the Golden state | [golden](../test/golden.test.ts) |
| [holders.ts](../server/lifecycle/holders.ts) | Holder count over time | |
| [strip.ts](../server/lifecycle/strip.ts) | Wallet groups of the trade window | [strip](../test/strip.test.ts) |
| [traders.ts](../server/lifecycle/traders.ts) | Top wallets of the trade window | [traders](../test/traders.test.ts) |
| [exit.ts](../server/exit.ts) | Size of a position against the reserve | [methodology](../test/methodology.test.ts) |
| [controls.ts](../server/controls.ts) | The rules on eight established tokens | [controls](../test/controls.test.ts) |
| [methodology.ts](../shared/methodology.ts) | Every parameter, with its meaning | [methodology](../test/methodology.test.ts) |

### Serve

| File | What it does | Test |
| --- | --- | --- |
| [api/index.ts](../api/index.ts) | Vercel entry point | |
| [index.ts](../server/index.ts) | Local server and collection timer | |
| [app.ts](../server/app.ts) | Routes and cache headers | [api](../test/api.test.ts) |
| [security.ts](../server/security.ts) | Origin check, rate limits, security headers | [security](../test/security.test.ts) |
| [cases.ts](../server/views/cases.ts) | Data of Explore Cases and Landing | |
| [case.ts](../server/views/case.ts) | Data of a Token Case | |
| [cached.ts](../server/views/cached.ts), [read-cache.ts](../server/read-cache.ts) | Shared reads, dropped when the data changes | [read-cache](../test/read-cache.test.ts) |
| [wallet.ts](../server/wallet.ts) | Wallet Exposure | [wallet](../test/wallet.test.ts) |
| [icons.ts](../server/icons.ts) | Token images: CoinGecko, then onchain metadata, then a monogram | [security](../test/security.test.ts) |
| [templates.ts](../server/copy/templates.ts) | All wording of findings | [copy](../test/copy.test.ts) |
| [narratives.ts](../server/copy/narratives.ts) | Picks the values a sentence needs | [copy](../test/copy.test.ts) |
| [render.ts](../server/copy/render.ts) | Fills a sentence and drops it when a check fails | [copy](../test/copy.test.ts) |
| [card.ts](../server/media/card.ts) | PNG cards and X drafts | [exit-cost](../test/exit-cost.test.ts) |
| [unfurl.ts](../server/media/unfurl.ts) | Share page with preview tags | [unfurl](../test/unfurl.test.ts) |

### Shared by server and browser

| File | What it does | Test |
| --- | --- | --- |
| [types.ts](../shared/types.ts) | Shapes of the API | |
| [links.ts](../shared/links.ts) | Links to Solscan, GeckoTerminal and CoinGecko, built only from valid addresses | [links](../test/links.test.tsx) |
| [share.ts](../shared/share.ts) | Length and footer of a post | [unfurl](../test/unfurl.test.ts), [coin](../test/coin.test.ts) |
| [marks.ts](../shared/marks.ts) | Marks measured values inside a sentence | [copy](../test/copy.test.ts) |
| [participants.ts](../shared/participants.ts) | Position of a wallet on the map | |
| [icons.ts](../shared/icons.ts) | Host and time limit of token images | |

### Browser

| File | What it does | Test |
| --- | --- | --- |
| [main.tsx](../web/src/main.tsx) | Routes: `/`, `/cases`, `/case/{mint}`, `/wallet`, `/method` | |
| [Landing.tsx](../web/src/screens/Landing.tsx) | The bet, the story of one pool, all pools as coins | |
| [Cases.tsx](../web/src/screens/Cases.tsx) | Explore Cases | |
| [TokenCase.tsx](../web/src/screens/TokenCase.tsx) | Token Case | |
| [Wallet.tsx](../web/src/screens/Wallet.tsx) | Wallet Exposure | |
| [Method.tsx](../web/src/screens/Method.tsx) | Method page | |
| [guess.tsx](../web/src/components/guess.tsx) | The guess game and its X draft | [coin](../test/coin.test.ts) |
| [cut-scene.tsx](../web/src/components/cut-scene.tsx) | Remotion animation of the cut | |
| [coin.tsx](../web/src/components/coin.tsx) | The coin, cut to the exact share | [coin](../test/coin.test.ts) |
| [exit.tsx](../web/src/components/exit.tsx) | Cut bar, dollars, verdict badge, case cards | |
| [pool.tsx](../web/src/components/pool.tsx) | Reserve chart, wallet map, top wallets, transactions | |
| [search.tsx](../web/src/components/search.tsx) | Token search | |
| [share.tsx](../web/src/components/share.tsx) | Share dialog | |
| [shell.tsx](../web/src/components/shell.tsx) | Header, tabs, theme button, footer | |
| [common.tsx](../web/src/components/common.tsx) | Avatar, section, tooltip and empty state | |
| [loading.tsx](../web/src/components/loading.tsx) | Loading panel | [loading](../test/loading.test.tsx) |
| [external.tsx](../web/src/components/external.tsx) | Buttons to explorers | [links](../test/links.test.tsx) |
| [coingecko-attribution.tsx](../web/src/components/coingecko-attribution.tsx) | CoinGecko attribution | |
| [button.tsx](../web/src/components/ui/button.tsx), [dialog.tsx](../web/src/components/ui/dialog.tsx), [input.tsx](../web/src/components/ui/input.tsx), [tooltip.tsx](../web/src/components/ui/tooltip.tsx) | Base controls | |
| [api.ts](../web/src/lib/api.ts) | Requests to `/api` | |
| [wallet.ts](../web/src/lib/wallet.ts) | Read-only wallet connection | [security](../test/security.test.ts) |
| [format.ts](../web/src/lib/format.ts) | Dollars, percent, dates, attributed post | [format](../test/format.test.ts) |
| [story.ts](../web/src/lib/story.ts), [scroll.ts](../web/src/lib/scroll.ts) | Scroll position of the landing story, links to a section | |
| [theme.ts](../web/src/lib/theme.ts), [theme.js](../web/public/theme.js) | Light and dark theme | |
| [chart-width.ts](../web/src/lib/chart-width.ts), [utils.ts](../web/src/lib/utils.ts) | Small helpers | |
| [globals.css](../web/src/styles/globals.css) | Colors, type and motion | |

### Scripts and data

| File | What it does | Test |
| --- | --- | --- |
| [snapshot.ts](../scripts/snapshot.ts) | `pnpm snapshot`: collect once | |
| [cases.ts](../scripts/cases.ts), [freeze-case.ts](../scripts/freeze-case.ts), [replay-cases.ts](../scripts/replay-cases.ts) | Freeze a real observation and replay it | [cases](../test/cases.test.ts) |
| [controls.ts](../scripts/controls.ts) | `pnpm validate:controls`: score the established tokens | |
| [invariants.ts](../scripts/invariants.ts) | The [state rules](#states-under-the-verdict) written a second time, to check the first | [invariants](../test/invariants.test.ts) |
| [check-formats.ts](../scripts/check-formats.ts), [link-check.ts](../scripts/link-check.ts) | Compare page, card and post; open every external link | |
| [usage.ts](../scripts/usage.ts), [cache-audit.ts](../scripts/cache-audit.ts), [storage-audit.ts](../scripts/storage-audit.ts) | CoinGecko credits, response sizes, a check of every stored file | |
| [store-release.ts](../scripts/store-release.ts) | `pnpm store:pull` and `store:push`: the store in the `store` release on GitHub | |
| [audit-mobile.mjs](../scripts/audit-mobile.mjs) | Screens at phone and desktop sizes | |
| [coingecko-mcp.mjs](../scripts/coingecko-mcp.mjs) | Starts the CoinGecko MCP server for a coding agent on Windows | |
| [validation/](../validation) | Frozen cases, control recordings and results | |
| [snapshot.yml](../.github/workflows/snapshot.yml) | At most once in 300 minutes: collect, check, deploy | [coingecko-scope](../test/coingecko-scope.test.ts) |
| [docs.test.ts](../test/docs.test.ts), [post.ts](../test/post.ts) | Check of these documents; helper for post length | |

## The rules

Version `v0.14`. The cutoffs are judgment values and are not calibrated.

### Sale and haircut

**S** is the sale in dollars and **Q** is half of the main pool's `reserve_in_usd`.

```text
return      = S × Q ÷ (Q + S)
haircut     = S ÷ (Q + S)
price after = (Q ÷ (Q + S))² of the price before
```

| Pool | Reading |
| --- | --- |
| PumpSwap, Raydium AMM, Raydium CP | Exact before fees, given the reported reserve |
| Orca, Raydium CLMM, Meteora and others | Rough, shown with a notice and left out of every comparison |
| Launch curve, or no reserve | Unavailable |

Swap fees, transfer taxes and routes through other pools are not included. The result has not been compared with executed sales.

**Baseline.** A token is compared with up to 100 active constant-product pools of the same snapshot. A pool joins by its state, never by what it returns. Active states need $1,000 of reserve, so part of the gap between active and dead pools comes from the rule. **Study.** The same sale in every constant-product pool: the median of active pools against dead ones.

### Main pool

The largest pool with trades in 24 hours and at least 5% of the token's largest reserve. Without one, the pool with the largest reserve.

### Pool change

The reserve against the same pool about six hours earlier. A move of 10% is Inflow or Outflow. Swaps alone move a constant-product reserve with the square root of the price, so the rest of the change, beyond 5%, is liquidity added or removed. A changed pool or a missing reading gives Unknown.

### Verdict

The first row that fits decides.

| Verdict | When |
| --- | --- |
| Dead / Zombie | State Zombie or Dormant |
| Not enough data | State Unknown |
| Draining / Trap | Liquidity removed, Outflow, state Declining, or $1,000 is more than 35% of the reserve |
| Healthy | None of the above |

### States under the verdict

Checked from top to bottom. Exact values are in [methodology.ts](../shared/methodology.ts).

| State | When |
| --- | --- |
| Unknown | No reserve or 24h trade count |
| Dormant | No trade in 24h |
| Unknown | Reserve under `minLifecycleReserve`, or under `minTrades24h` trades |
| Zombie | `zombieScore` of five signals fire |
| Reviving | Before: Dormant, Declining, or no earlier state and 18h without volume. Now: the 6h hourly rate is `revivalRate` times the earlier 18h, or volume returned after silence. Also `revivalWallets` of the day's wallets in the last 6h and an age of `revivalAgeHours` |
| Declining | Reserve `reserveDrop` below its high of `reserveWindowHours`. Or, from `declineAgeHours` of age, the 6h rate at or under `declineRate` of the 24h rate in two readings in a row. It stays until the rate is above `declineHoldRate` |
| Golden | Alive, passed six checks on trades and holders, and its large entries still held at the next snapshot. A failed check returns it to Alive |
| Alive | Everything else |

| Zombie signal | Value, over 24h |
| --- | --- |
| Repeating trades | Trades ÷ wallets |
| Same wallets buy and sell | (Buyers + sellers − wallets) ÷ wallets |
| Top five wallets dominate | Their volume ÷ volume of the trades read |
| Turnover above liquidity | Volume ÷ reserve |
| No new wallets | Wallets of the last 6h ÷ wallets of 24h, while volume holds and the pool is a day old |

A signal without its input is empty, not failed. A snapshot holds no single trades, so the top-five signal is empty there and the score reaches 4 at most.

### Wallets in the trade window

A Token Case reads the main pool's last 24 hours of trades, up to 1,000. Each wallet joins one group by what it did: a large entry held, bought and sold, bought only, sold only. An address is a route, not a person.

### Wallet Exposure

The 20 largest tokens of a wallet, each sold on its own into its main pool. SOL, stablecoins and tokens with under $1,000 in all pools are left out and counted in the notes. Totals include only positions with an estimate. Staked, lent and LP positions are not in the balances.

### Text and cards

Wording lives in [templates.ts](../server/copy/templates.ts). A sentence is dropped when a value is missing, when a number is not one of its measured values, or when it holds a forbidden word such as scam or rug. A Token Case exports three PNG cards with an X draft: the sale, the pool reserve and the wallet map. The landing page has a text draft only. Wallet Exposure exports nothing.

## API

| Endpoint | Answer |
| --- | --- |
| `GET /api/cases` | Study, verdict counts, ready cases and established tokens |
| `GET /api/tokens` | Tokens of the newest snapshot, for search, as columns |
| `GET /api/tokens/{mint}` | One case. `snapshot` opens a stored reading |
| `GET /api/tokens/{mint}/share` | X draft of a card. `topic` is `exit`, `liquidity` or `wallets` |
| `GET /api/tokens/{mint}/icon` | Token image |
| `GET /api/share/token/{mint}`, `…/card.png` | Share page and the PNG card |
| `POST /api/wallet` | Wallet Exposure. Body `{"address": "…"}`; the address is not returned |
| `POST /api/snapshots/refresh` | Collection, local only |

## CoinGecko API and caching

The server picks how to reach CoinGecko for every request:

| Access | When | Pace | What it reads |
| --- | --- | --- | --- |
| Analyst | `COINGECKO_API` | Up to four requests at once, 150 ms apart | Everything |
| Demo, free | `COINGECKO_DEMO_API`, for snapshots only | Up to four at once, 700 ms apart | Trending, new and known pools |
| Keyless | Neither key works | One at a time, 2.6 seconds apart | The same, and trades of a case, from the public GeckoTerminal API |

All back off on rate limits. When CoinGecko refuses a key, the next access takes over and the key is tried again in an hour, so an ended Analyst plan does not stop snapshots. Launch samples, Golden, holders, liquidity events and Wallet Exposure need Analyst and are unavailable without it. `pnpm usage` shows the credits left. What each endpoint gives the reader is in the [README](../README.md#how-coingecko-api-is-used).

| Data | Cached for |
| --- | --- |
| Pools, for a snapshot | 5 min |
| Trades | 15 min, 6 h for a past snapshot |
| Pools of one token | 10 min |
| Wallet balances | 10 min, under a hash of the address |
| Liquidity events | 30 min |
| Holders | 60 min |
| Token image | 24 h |

**Collection.** Locally every `SNAPSHOT_INTERVAL_MINUTES`, 300 by default, 0 to stop. A Vercel function cannot write files, so a hosted app gets snapshots by deployment: once the repository variable `SNAPSHOTS` is `on`, GitHub Actions pulls the store, collects, checks it and deploys it, at most once in 300 minutes. By hand it is `pnpm snapshot` and `vercel deploy --prod`.

### Budget

The app has to run for years inside free monthly quotas. A month below has 31 days and at most 149 snapshots, one in 300 minutes (`collection.everyMinutes`). Retries are not counted.

| Quota | One snapshot | Ceiling of a month |
| --- | --- | --- |
| CoinGecko Analyst, 500,000 credits | about 95 requests, at most 162 | 24,138 |
| CoinGecko Demo, 10,000 credits | at most 25 | 3,725, and Token Pulse 5,960 on the same account |
| GitHub Actions, $12 of runner time in private repositories, free in public ones | at most 8 minutes, where a run is stopped | $10.13 with 1,488 one-minute checks on the small runner |
| Vercel Hobby, 100 deployments a day | 1 deployment | 5 a day |
| Vercel Hobby, 10 GB of deployments kept | the store, 28 MB, and the code | set the retention below |

- **What a snapshot reads.** `collection` in [methodology.ts](../shared/methodology.ts) sets it for each access. With an Analyst key: the state of the key, 23 lists, 18 requests for 900 known pools, up to 40 holder counts and at most 80 pages of trades, only for tokens whose holders grew. With a Demo key: 10 lists and 15 requests for 450 known pools.
- **Why 300 minutes.** The pool change needs a snapshot 6h ± 1h earlier. GitHub started 100 of about 580 scheduled runs of Token Pulse between December 16 and 28, 2026. Applied to those starts, one snapshot in 300 minutes leaves such a pair for 49% of snapshots, in 120 minutes for 44% and in 360 for 38%. Without a pair, Explore Cases shows the last snapshot that has one.
- **A failed attempt counts,** so an outage is not retried at every start.
- **Visitors cannot stop collection.** When 70,000 credits are left in the month (`limits.creditsForCollection`), live trades, holders and wallet checks pause and say so; stored cases still open. The number is read from the account, so it also covers Token Pulse, which shares the key and needs up to 41,869. Visitors never spend the Demo key.
- **The repository does not grow.** The store is a file of the `store` release, and the newest three stay.
- **The schedule stays on.** GitHub stops the schedule of a public repository after 60 days without activity. Each collection asks to enable it again.
- **Old deployments are deleted by Vercel.** It keeps them for 30 days by default, about 150 copies of the store, and a team over 10 GB can be blocked from deploying. Set the project's Deployment Retention to 7 days or less, about 35 copies.

## Answers and caching

Sizes are of the snapshot of 2026-12-27 with 1,341 tokens, as Vercel sends them with Brotli. `pnpm cache:audit` measures them again.

| Answer | Size | Vercel CDN | Browser |
| --- | --- | --- | --- |
| Cases | 4 KB | 7 days | 2 min, then ETag |
| Search list | 65 KB | 7 days | 2 min, then ETag |
| A live case | up to about 11 KB | 15 min, up to 15 more while it refreshes | ETag |
| A past case with all its trades | up to about 11 KB | 7 days | ETag |
| PNG card of a named snapshot | about 70 KB | 7 days | 1 day |
| Token image | | 7 days, a monogram 1 hour | 1 day, a monogram 1 hour |
| Wallet, errors | | Never | Never |

- **A deployment empties the CDN cache,** and only a deployment brings new snapshots, so a long time there never shows an old one.
- **Only what a screen reads is sent.** The search list opens on a keystroke and holds six columns; everything about one token waits for its case.
- **Eight significant digits.** A $1,000 sale stays exact to a thousandth of a cent.
- **`null` stays.** It means unavailable, and removing it saves nothing after Brotli.
- **No images in JSON.** A card is a PNG on its own URL, the one that X shows too.
- **On Vercel the function sends plain JSON,** so the CDN can pick Brotli. The local server sends gzip.

## Security and privacy

Each row is checked in [security.test.ts](../test/security.test.ts).

| Promise | How |
| --- | --- |
| The key stays private | Only the server reads `COINGECKO_API` and `COINGECKO_DEMO_API`. No tracked file holds a key |
| No one else spends it | Write routes accept the app's own origin. Wallet checks: 6 a minute and 60 a day per connection, 2,000 a day in total. The client accepts Solana paths only |
| Wallet addresses stay private | Sent in a POST body. Never logged, stored, returned or put in a URL. No signature |
| Token creators run nothing here | Images come from known hosts, are checked by their first bytes, and are never SVG |
| Pages resist injection | Scripts, styles, fonts and requests from the app only |

Limits and caches in memory are per process, so several hosted instances each keep their own.

## Storage

`data/store`, or the folder in `STORE_DIR`. The whole history of 2026-12-28, 104,592 tokens and 492,317 readings, takes 28 MB.

| File | Holds |
| --- | --- |
| `manifest.json` | Format, version, the time of every snapshot, and the name, size and SHA-256 of every other file |
| `snapshots/{time}-{id}-{hash}.json.br` | One snapshot in full: each token with its state, reason, signals and metrics |
| `tokens/{shard}-{hash}.json.br` | 1 of 64 shards by mint: name, image, and each token's state, reserve, price and pool at every snapshot |

- **Columns.** A file lists values field by field, not token by token. A name is written once and like values lie together, so Brotli packs a snapshot a third smaller than rows under gzip. Token files are written again each time and use a faster level.
- **Atomic.** A file's name holds its hash, so a file never changes. A write adds new files, replaces the manifest last and then removes files no longer named. A reader sees the store before the write or after it.
- **One writer.** `data/store.lock` holds the PID of the process that writes. Reading needs no lock. A hosted deployment never writes.
- **Reads stay small.** The shared screens open the manifest and up to four snapshots. A case opens one shard more.

**Retention.** Every reading stays for 35 days. In full stay the newest 72 snapshots, then one per six hours for 14 days, then one a day. A link to a snapshot that is no longer kept in full says so. The numbers are `history` in [methodology.ts](../shared/methodology.ts).

`pnpm storage:audit` reads every file and fails on damage, an unknown file, or a store too large to deploy.

## What is checked

| Question | Result |
| --- | --- |
| Is the arithmetic right? | Hand-worked pools and limits pass. Not compared with executed sales |
| Do real observations reproduce? | 11 of 11 frozen cases |
| Are the state rules coded right? | A second version of the state rules agrees on 6,000 boundary inputs and every frozen case |
| Do they stay quiet on healthy markets? | 8 of 8 established tokens, from JUP to ORCA. Expectations were hashed before scoring. The first run gave 7 of 8 and led to a rule fix |
| Is a state right in the eyes of a person? | Not checked, no hand labels |
| Does a state predict what comes next? | Not supported in [forward tests](https://github.com/cByteRun/coingecko-long-tail-analytics/blob/main/docs/VALIDATION_FORWARD.md), so Haircut makes no forecast |

A change that moves a frozen case fails `pnpm test`. When it is intended, run `pnpm validate:replay --write` and say why in the commit.
