# Haircut repository instructions

**Haircut shows what a Solana token really sells for.** The question is: *can you sell it before the liquidity is gone?* [Concept](docs/CONCEPT.md) owns the question, the users and the scope. Before adding anything, ask whether it helps a holder see what a sale returns. If not, leave it out.

## Scope

- Three tabs, Explore Cases, Token Case and Wallet Exposure, one landing page that explains the problem, and one method page. No sidebar, feed or screener. Research belongs in Token Pulse.
- Every screen answers in dollars for a stated sale, with the haircut in percent.
- Label every sale figure as an estimate. Name the real number of pools in a baseline. Show unavailable when an input is missing, never zero or a guess.
- Do not predict, advise, or infer wallet roles, intent or manipulation.
- Wallet Exposure is read-only. The address travels in a POST body and is never logged, stored, returned or put in a URL.
- Real CoinGecko data only. Every CoinGecko call goes through `server/coingecko.ts`.

## Development

Node.js 24 and pnpm 11.25.0. `pnpm install --frozen-lockfile`, then `pnpm dev`. Before finishing, run `pnpm typecheck`, `pnpm test` and `pnpm build`, and look at the changed screen at 390 and 1440 px. Keep credentials in `.env`. Keep `data/` out of Git.

**Snapshot store.** `data/store` holds compressed JSON files, described in [Architecture](docs/ARCHITECTURE.md#storage). Any process may read it, one writes at a time. Never edit its files by hand and never delete the lock of a live process. To try a change on real data, copy the directory and pass `STORE_DIR=<copy>`.

## Documents

Two documents in `docs/`, and no others. A new fact goes into one of the files below, or into a comment next to the code.

| Document | Owns | Update when |
| --- | --- | --- |
| [README](README.md) | Problem, route, setup, integrations | A screen or a command changes |
| [Concept](docs/CONCEPT.md) | Question, value, path, promises, look | The scope or the look changes |
| [Architecture](docs/ARCHITECTURE.md) | File map, rules, API, security, storage, checks | A file, a rule, a route, a table or a limit changes |

- **File map.** Add, move or remove a source file and its row in the same change. Name a test only when it reads that file.
- **Rules.** Values live in `shared/methodology.ts` with their meaning. Raise the version there and in Architecture when results move.
- **Wording.** Findings are written only in `server/copy/templates.ts`.

Write in English, in plain words. Describe what the code does now. `pnpm test` checks the file map, the version and every link. Keep the README headings `How CoinGecko API is used` and `How Solana is used`.
