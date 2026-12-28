import { methodology as m } from '../../shared/methodology.ts';
import type { CasesView, Verdict } from '../../shared/types.ts';
import { latestControls } from '../controls.ts';
import { baselineReturns, exitCase, exitStudy, sharpestCases, verdictOf } from '../lifecycle/exit-cost.ts';
import { saleEstimate } from '../../shared/exit-cost.ts';
import { flowsOf } from '../lifecycle/liquidity.ts';
import { latestSnapshot, meta, pairOf, previousLiquiditySnapshot, rowsOf, type SnapshotRef } from '../store.ts';

/** Rows of a snapshot with their Liquidity Flow against the reading about `liquidityFlow.hours` earlier. */
export async function rowsWithFlow(snapshot: SnapshotRef) {
  const [rows, then] = await Promise.all([rowsOf(snapshot.id), pairOf(snapshot.asOf)]);
  const before = then && { asOf: then.asOf, rows: await rowsOf(then.id) };
  return { rows, flows: flowsOf(rows, before, snapshot.asOf), paired: !!before };
}

/** Explore Cases: the study on the newest snapshot, and the sharpest cases of the newest one that can be compared. */
export async function casesView(): Promise<CasesView> {
  const snapshot = await latestSnapshot();
  const info = await meta(snapshot);
  const controls = latestControls();
  const base = {
    meta: info, hours: m.liquidityFlow.hours,
    controls: (controls?.results ?? []).filter((row) => row.reserveUsd != null).map((row) => ({
      symbol: row.symbol, mint: row.mint, reserveUsd: row.reserveUsd!, sale: saleEstimate('', row.reserveUsd), recordedAt: controls!.recordedAt,
    })),
  };
  const counts: Record<Verdict, number> = { Healthy: 0, Draining: 0, Dead: 0, Unknown: 0 };
  if (!snapshot) return { ...base, study: null, casesAt: null, counts, cases: [] };
  const newest = await rowsWithFlow(snapshot);
  for (const row of newest.rows) counts[verdictOf(row, newest.flows.get(row.mint)).verdict]++;
  // After a gap in collection the newest snapshot has nothing to compare with: read the last one that does, dated.
  let read = { snapshot, ...newest };
  if (!newest.paired) {
    const earlier = await previousLiquiditySnapshot(snapshot.asOf);
    if (earlier) read = { snapshot: earlier, ...await rowsWithFlow(earlier) };
  }
  const at = { asOf: read.snapshot.asOf.toISOString(), snapshotId: read.snapshot.id };
  const baseline = baselineReturns(read.rows, at.asOf);
  const cases = sharpestCases(read.rows.map((row) => exitCase(row, read.flows.get(row.mint), baseline, at)));
  return {
    ...base, counts, cases, casesAt: read.paired ? at.asOf : null,
    study: exitStudy(newest.rows, { asOf: snapshot.asOf.toISOString(), snapshotId: snapshot.id }),
  };
}
