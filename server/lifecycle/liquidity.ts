import { methodology as m } from '../../shared/methodology.ts';
import type { FlowLevel, LiquidityFlow, Metrics, TokenRow } from '../../shared/types.ts';
import { say, slot } from '../copy/render.ts';
import { entryHolds } from './flow.ts';

/**
 * Liquidity Flow, docs/ARCHITECTURE.md#pool-change. Pure functions over two stored readings of the same main pool.
 * The reserve of a pool is the USD on both sides; a rise means USD entered the pool, by buying into it or by a liquidity
 * provider adding to it, and a fall means it left. On a constant-product pool (x·y = k) the reserve moves with √price for
 * swaps alone, so the rest is a change of depth (k): liquidity added or removed. No state rule reads any of this.
 */

type Reading = Pick<TokenRow, 'pool' | 'dex' | 'metrics'> & Partial<Pick<TokenRow, 'mint'>>;
type Before = Pick<TokenRow, 'pool' | 'dex'> & { metrics: Pick<Metrics, 'reserveUsd' | 'priceUsd' | 'pool'>; asOf: Date };

const hour = 3600000;
const window = (hours: number | null) => (hours == null ? null : `${Math.round(hours)}h`);

/** Flow level of a reserve change: Inflow at `move` or more, Outflow at −`move` or less. */
export function flowLevel(change: number | null): FlowLevel {
  if (change == null || !Number.isFinite(change)) return 'Unknown';
  return change >= m.liquidityFlow.move ? 'Inflow' : change <= -m.liquidityFlow.move ? 'Outflow' : 'Steady';
}

/**
 * Split a reserve change on a constant-product pool into the price part (√ of the price ratio − 1) and the depth part.
 * Null on other pools or without both prices.
 */
export function splitChange(dex: string, change: number | null, priceBefore: number | null, priceNow: number | null) {
  if (change == null || !(priceBefore! > 0) || !(priceNow! > 0) || !(m.liquidityPools as readonly string[]).includes(dex)) return null;
  const price = Math.sqrt(priceNow! / priceBefore!) - 1;
  const depth = (1 + change) / (1 + price) - 1;
  return { price, depth };
}

/** Liquidity Flow of one token: `now` against `before`, read at `beforeAt`, for a snapshot at `asOf`. */
export function liquidityFlow(now: Reading, before: Before | null, asOf: Date, seed: string): LiquidityFlow {
  const { metrics } = now;
  // The pool a reading came from: stored with each observation from v0.11, else the token's current main pool.
  const samePool = before && (before.metrics.pool ?? before.pool) === (metrics.pool ?? now.pool);
  const reserveBefore = samePool ? before.metrics.reserveUsd : null;
  const reserveNow = metrics.reserveUsd;
  const change = reserveBefore && reserveBefore > 0 && reserveNow != null ? reserveNow / reserveBefore - 1 : null;
  const level = flowLevel(change);
  const hours = samePool ? (asOf.getTime() - before.asOf.getTime()) / hour : null;
  const split = level === 'Unknown' ? null : splitChange(now.dex, change, before?.metrics.priceUsd ?? null, metrics.priceUsd);
  const lp = split && split.depth >= m.liquidityFlow.lpMove ? 'added' : split && split.depth <= -m.liquidityFlow.lpMove ? 'removed' : null;
  const golden = metrics.golden;
  const entries = golden?.entries.length ? { held: golden.entries.filter(entryHolds).length, of: golden.entries.length } : null;
  const params = { window: slot.text(window(hours)), flow_move: slot.pct(m.liquidityFlow.move), flow_hours: slot.text(`${m.liquidityFlow.hours}h`) };
  const levelSlots = { ...params, change: slot.pct(change == null ? null : Math.abs(change)), before: slot.usd(reserveBefore), after: slot.usd(reserveNow) };
  const code = `LIQ_${level.toUpperCase()}`;
  const text = [
    say(code, 'liquidity_flow', level === 'Steady' ? { ...levelSlots, change: slot.change(change) } : levelSlots, seed),
    level === 'Unknown' ? null : lp ? say(`LIQ_LP_${lp.toUpperCase()}`, 'liquidity_flow', { depth: slot.pct(Math.abs(split!.depth)) }, seed)
      : split ? say('LIQ_SPLIT', 'liquidity_flow', { price: slot.change(split.price), depth: slot.change(split.depth) }, seed)
        : say('COV_LIQ_NO_SPLIT', 'liquidity_flow', {}, seed),
    say('LIQ_SIDES', 'liquidity_flow', { buyers: slot.count(metrics.buyers24h), sellers: slot.count(metrics.sellers24h) }, seed),
    entries ? say('LIQ_ENTRIES', 'liquidity_flow', { held: slot.count(entries.held), of: slot.count(entries.of) }, seed) : null,
  ].filter((line): line is string => !!line);
  return {
    level, from: samePool ? before.asOf.toISOString() : null, hours, reserveBefore, reserveNow, change,
    price: split?.price ?? null, depth: split?.depth ?? null, lp,
    buyers: metrics.buyers24h, sellers: metrics.sellers24h, entries,
    tag: say(code, 'liquidity_tag', { change: slot.change(change) }, seed) ?? level, text,
  };
}

/** Liquidity Flow of every row of a snapshot against an earlier snapshot's rows. */
export function flowsOf(rows: Reading[], before: { asOf: Date; rows: Reading[] } | null, asOf: Date) {
  const earlier = new Map((before?.rows ?? []).map((row) => [row.mint, row]));
  const seed = asOf.toISOString();
  return new Map(rows.map((row) => {
    const then = earlier.get(row.mint);
    return [row.mint!, liquidityFlow(row, then && before ? { ...then, asOf: before.asOf } : null, asOf, `${row.mint}|${seed}|liquidity`)];
  }));
}

/** An earlier snapshot is usable for a flow when it sits within `toleranceHours` of `hours` before the reading. */
export const flowWindowOk = (asOf: Date, before: Date) =>
  Math.abs((asOf.getTime() - before.getTime()) / hour - m.liquidityFlow.hours) <= m.liquidityFlow.toleranceHours;
