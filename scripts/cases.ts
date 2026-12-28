import { plainDeep } from '../shared/marks.ts';
import { readdirSync, readFileSync } from 'node:fs';
import { methodology } from '../shared/methodology.ts';
import type { ExitCase, LiquidityFlow, Metrics, State, StateCode, TokenRow, Trade } from '../shared/types.ts';
import { liquidityFlow } from '../server/lifecycle/liquidity.ts';
import { poolAge, scoreOf, zombieSignals } from '../server/detectors/zombie.ts';
import { classify } from '../server/lifecycle/classify.ts';
import { exitCase } from '../server/lifecycle/exit-cost.ts';

/** Holder rows stored with a case. Frozen before the Exit Case replaced holder estimates; kept as recorded. */
export interface HolderInput {
  top: { value: number | null; percentage: number | null; label: string | null }[] | null;
  /** `holders.distribution_percentage.top_10` from token info, in percent. */
  top10Percent: number | null;
  /** In cases frozen until 2026-12-28. */
  marketCapUsd?: number | null;
  fdvUsd?: number | null;
}

/** A frozen real observation, written by scripts/freeze-case.ts. */
export interface Case {
  id: string;
  group: string;
  question: string;
  token: { mint: string; symbol: string; name: string; pool: string; dex: string; launchpad?: string; sector?: string; poolCreatedAt: string | null };
  snapshot: { id: number; asOf: string; source: string; trendingRank: number | null };
  /** `code` and `reserveHigh` (the highest reserve in `reserveWindowHours` before the snapshot) from cases frozen on 2026-12-14 on. */
  previous: { asOf: string; state: State; reserveUsd: number | null; metrics?: Metrics | null; code?: StateCode | null; reserveHigh?: number | null } | null;
  transition: { from: State; to: State; reason: string } | null;
  metrics: Metrics;
  holders: HolderInput;
  tradeSample: { fetchedAt: string; minutesAfterSnapshot: number; trades: Trade[] };
  evidence: { pool: string; token: string; largestTrades: { usd: number; kind: string; wallet: string; tx: string }[]; top5WalletShare: number | null };
  /** What Haircut stored at the snapshot, under the methodology version of that time. */
  stored: { methodology: string; state: State; code: StateCode | null; score: number; why: string };
  /** The same token's observation about `liquidityFlow.hours` earlier, for Liquidity Flow. Cases frozen before it have none. */
  flowBefore?: { asOf: string; metrics: Metrics } | null;
  /** What the current methodology computes from the same inputs. */
  expected: Replay;
}

export interface Replay {
  methodology: string;
  state: State;
  code: StateCode;
  score: number;
  why: string;
  autopsyScore: number;
  autopsySignals: string[];
  /** What a `saleUsd` sale returns from the main pool, with the verdict and its sentences. */
  exit: Pick<ExitCase, 'verdict' | 'headline' | 'why' | 'caveat'> & { returnUsd: number | null; beforeUsd: number | null };
  /** Only for cases frozen with `flowBefore`. */
  liquidity?: Pick<LiquidityFlow, 'level' | 'change' | 'price' | 'depth' | 'lp' | 'tag' | 'text'>;
}

export const caseDir = 'validation/cases';

export const readCases = (): Case[] => readdirSync(caseDir).filter((file) => file.endsWith('.json')).sort()
  .map((file) => JSON.parse(readFileSync(`${caseDir}/${file}`, 'utf8')) as Case);

const cents = (value: number | null | undefined) => (value == null ? null : Math.round(value * 100) / 100);

/** Recompute everything a case pins, with no network and no store. */
export function replay(c: Case) {
  const seed = `${c.token.mint}|${c.snapshot.asOf}`;
  const state = classify(c.metrics, c.previous ? {
    state: c.previous.state, reserveUsd: c.previous.reserveUsd, metrics: c.previous.metrics ?? null,
    ...(c.previous.code !== undefined ? { code: c.previous.code } : {}), ...(c.previous.reserveHigh !== undefined ? { reserveHigh: c.previous.reserveHigh } : {}),
  } : null,
    c.token.poolCreatedAt, Date.parse(c.snapshot.asOf), seed);
  const signals = zombieSignals(c.metrics, c.tradeSample.trades, poolAge(c.token.poolCreatedAt, Date.parse(c.snapshot.asOf)));
  const before = c.flowBefore ? { pool: c.token.pool, dex: c.token.dex, metrics: c.flowBefore.metrics, asOf: new Date(c.flowBefore.asOf) } : null;
  const flow = liquidityFlow({ pool: c.token.pool, dex: c.token.dex, metrics: c.metrics, mint: c.token.mint }, before,
    new Date(c.snapshot.asOf), `${c.token.mint}|${c.snapshot.asOf}|liquidity`);
  const row = { ...c.token, image: null, metrics: c.metrics, state: state.state, score: state.score, why: state.why, reason: '' } as unknown as TokenRow;
  const exit = exitCase(row, flow, [], { asOf: c.snapshot.asOf, snapshotId: c.snapshot.id });
  const expected: Replay = {
    methodology: methodology.version, state: state.state, code: state.code, score: state.score, why: state.why,
    autopsyScore: scoreOf(signals),
    autopsySignals: signals.filter((signal) => signal.hit).map((signal) => signal.key),
    exit: { verdict: exit.verdict, returnUsd: cents(exit.now.returnUsd), beforeUsd: cents(exit.before?.sale.returnUsd), headline: exit.headline, why: exit.why, caveat: exit.caveat },
  };
  if (c.flowBefore !== undefined) {
    expected.liquidity = { level: flow.level, change: flow.change, price: flow.price, depth: flow.depth, lp: flow.lp, tag: flow.tag, text: flow.text };
  }
  // Marks only highlight snapshot values on screen; frozen cases compare the plain text.
  return plainDeep(expected);
}
