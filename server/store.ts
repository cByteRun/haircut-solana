import { methodology } from '../shared/methodology.ts';
import type { Meta, Metrics, State, TokenRow } from '../shared/types.ts';
import { sourceMode } from './coingecko.ts';
import { stateShort } from './copy/narratives.ts';
import type { StoredToken } from './storage/format.ts';
import { readManifest, snapshotRows, storedToken } from './storage/store.ts';

/** The questions screens ask of the snapshot store. The files behind them are in server/storage, docs/ARCHITECTURE.md#storage. */

const hour = 3600000;
export interface SnapshotRef { id: number; asOf: Date; source: string }

/** Snapshots stored in full, newest first. */
async function stored(): Promise<SnapshotRef[]> {
  return (await readManifest()).snapshots.map(({ id, asOf, source }) => ({ id, asOf: new Date(asOf), source })).reverse();
}

export const latestSnapshot = async (): Promise<SnapshotRef | null> => (await stored())[0] ?? null;
export const snapshotById = async (id: number): Promise<SnapshotRef | null> => (await stored()).find((item) => item.id === id) ?? null;

/** Version of the stored data. Every write moves it, so a server that did not write drops its caches on the next request. */
export const dataVersion = async () => String((await readManifest()).version);

const nearest = <T extends { asOf: Date }>(list: T[], target: number): T | null => {
  const distance = (item: T) => Math.abs(item.asOf.getTime() - target);
  return [...list].sort((a, b) => distance(a) - distance(b) || a.asOf.getTime() - b.asOf.getTime())[0] ?? null;
};

/** The snapshot nearest `liquidityFlow.hours` before `asOf`, within the tolerance: the earlier side of a comparison. */
const pairIn = (list: SnapshotRef[], asOf: Date) => {
  const { hours, toleranceHours } = methodology.liquidityFlow;
  const target = asOf.getTime() - hours * hour;
  return nearest(list.filter((item) => Math.abs(item.asOf.getTime() - target) <= toleranceHours * hour), target);
};
export const pairOf = async (asOf: Date) => pairIn(await stored(), asOf);

/** Most recent earlier snapshot with a classified token whose pool reserve is readable against its pair. */
export async function previousLiquiditySnapshot(asOf: Date): Promise<SnapshotRef | null> {
  const list = await stored();
  for (const candidate of list.filter((item) => item.asOf < asOf)) {
    const pair = pairIn(list, candidate.asOf);
    if (!pair) continue;
    const [now, then] = await Promise.all([snapshotRows(candidate.id), snapshotRows(pair.id)]);
    const earlier = new Map(then.map((row) => [row.mint, row]));
    if (now.some((row) => row.state !== 'Unknown' && row.metrics.reserveUsd != null
      && earlier.get(row.mint)?.metrics.reserveUsd! > 0 && earlier.get(row.mint)!.metrics.pool === row.metrics.pool)) return candidate;
  }
  return null;
}

export async function meta(snapshot: SnapshotRef | null): Promise<Meta> {
  const { taken } = await readManifest();
  return {
    asOf: snapshot?.asOf.toISOString() ?? null,
    snapshotId: snapshot?.id,
    source: sourceMode(),
    snapshots: taken,
    collecting: taken < 2,
    methodology: methodology.version,
  };
}

export async function rowsOf(snapshotId: number): Promise<TokenRow[]> {
  return (await snapshotRows(snapshotId)).map((stored) => {
    const row: TokenRow = { ...stored, reason: '' };
    row.reason = stateShort(row);
    return row;
  });
}

/** One stored reading of a token: enough for its reserve history, its states and the earlier side of a Liquidity Flow. */
export interface Reading { asOf: Date; state: State; metrics: Pick<Metrics, 'reserveUsd' | 'priceUsd' | 'pool'> }

export async function readingsOf(token: Pick<StoredToken, 'readings'> | null): Promise<Reading[]> {
  if (!token) return [];
  const times = new Map((await readManifest()).times);
  const { id, state, reserve, price, pool } = token.readings;
  return id.map((item, index) => ({
    asOf: new Date(times.get(item)!), state: state[index], metrics: { reserveUsd: reserve[index], priceUsd: price[index], pool: pool[index] },
  }));
}
/** A token's readings at every snapshot of the last `history.days`, oldest first, also at the snapshots no longer stored in full. */
export const tokenHistory = async (mint: string) => readingsOf(await storedToken(mint));

/** The newest snapshot stored in full that holds this token. */
export async function latestTokenSnapshot(mint: string): Promise<SnapshotRef | null> {
  const read = new Set((await storedToken(mint))?.readings.id);
  return (await stored()).find((item) => read.has(item.id)) ?? null;
}

/** Each mint's stored reading nearest `target`, within `toleranceMs` of it: the earlier reading of a Liquidity Flow. */
export async function observationsNear(mints: string[], target: Date, toleranceMs: number): Promise<Map<string, Reading>> {
  const found = new Map<string, Reading>();
  await Promise.all(mints.map(async (mint) => {
    const near = nearest(await tokenHistory(mint), target.getTime());
    if (near && Math.abs(near.asOf.getTime() - target.getTime()) <= toleranceMs) found.set(mint, near);
  }));
  return found;
}
