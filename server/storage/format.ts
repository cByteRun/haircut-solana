import { methodology as m } from '../../shared/methodology.ts';
import type { GoldenEvidence, Metrics, Signal, State, StateCode, TokenRow } from '../../shared/types.ts';
import type { PriorMetrics } from '../lifecycle/classify.ts';
import type { FileRef } from './files.ts';

/**
 * What each file of the snapshot store holds, docs/ARCHITECTURE.md#storage. Rows are stored as columns: a key is written
 * once and similar values lie side by side, which is where Brotli saves most. Only fields that a screen or a rule reads
 * are kept. Numbers keep eight significant digits, so a $1,000 sale is stored to a thousandth of a cent.
 */
export const storeFormat = 1;
export const shards = 64;

export interface SnapshotEntry extends FileRef { id: number; asOf: string; source: string; tokens: number }
export interface Manifest {
  format: number;
  /** Moved by every write; servers drop their caches when it moves. */
  version: number;
  writtenAt: string | null;
  /** How many snapshots were ever taken. */
  taken: number;
  /** ID and time of every snapshot that a stored reading points at, oldest first. */
  times: [id: number, at: number][];
  /** Snapshots stored in full, oldest first. */
  snapshots: SnapshotEntry[];
  /** Shard number → file. */
  tokens: Record<string, FileRef>;
}
export const emptyManifest = (): Manifest => ({ format: storeFormat, version: 0, writtenAt: null, taken: 0, times: [], snapshots: [], tokens: {} });
export const manifestFiles = (manifest: Manifest): FileRef[] => [...manifest.snapshots, ...Object.values(manifest.tokens)];

/** A row of a snapshot. `reason` is written from the row when it is read. */
export type StoredRow = Omit<TokenRow, 'reason'>;

/** A token with every reading of the last `history.days`: one array per field, oldest first. */
export interface StoredToken {
  mint: string; symbol: string; name: string; image: string | null; dex: string; poolCreatedAt: string | null; firstSeenAt: string;
  coingeckoId: string | null;
  /** What the next snapshot classifies against, beside the last reading. */
  last: { code: StateCode | null; metrics: Omit<PriorMetrics, 'reserveUsd'> };
  readings: { id: number[]; state: State[]; reserve: (number | null)[]; price: (number | null)[]; pool: string[] };
}
/** The pool of the last reading. */
export const poolOf = (token: StoredToken) => token.readings.pool.at(-1)!;

export const digits = (value: number | null | undefined) => (value == null ? null : Number.isInteger(value) ? value : Number(value.toPrecision(8)));

/** Order is part of the format. */
const stateList: readonly State[] = ['Golden', 'Alive', 'Declining', 'Zombie', 'Dormant', 'Reviving', 'Unknown'];
const stateCode = new Map(stateList.map((state, index) => [state, index]));

const numbers = {
  price: (x: Metrics) => x.priceUsd, reserve: (x: Metrics) => x.reserveUsd, volume6: (x: Metrics) => x.volume.h6, volume24: (x: Metrics) => x.volume.h24,
  trades24: (x: Metrics) => x.trades.h24, wallets6: (x: Metrics) => x.wallets.h6, wallets24: (x: Metrics) => x.wallets.h24,
  buyers24: (x: Metrics) => x.buyers24h, sellers24: (x: Metrics) => x.sellers24h,
};
type NumberKey = keyof typeof numbers;
const texts = ['mint', 'pool', 'symbol', 'name', 'image', 'dex', 'poolCreatedAt', 'state', 'previousState', 'code', 'why', 'score', 'trendingRank'] as const;
type SnapshotFile = {
  id: number; asOf: string; methodology: string; requests: number; errors: string[];
  rows: Record<(typeof texts)[number], unknown[]>; numbers: Record<NumberKey, (number | null)[]>;
  /** Position in `rows` → Golden evidence, for the few tokens that have it. */
  golden: Record<string, GoldenEvidence>;
  signals: { heads: [Signal['key'], string, number][]; head: number[][]; value: (number | null)[][]; hit: number[][]; evidence: string[][] };
};
export interface SnapshotInfo { id: number; asOf: string; methodology: string; requests: number; errors: string[] }

export function packSnapshot(info: SnapshotInfo, rows: StoredRow[]): SnapshotFile {
  const heads = new Map<string, number>();
  const head = ({ key, label, threshold }: Signal) => {
    const name = JSON.stringify([key, label, threshold]);
    if (!heads.has(name)) heads.set(name, heads.size);
    return heads.get(name)!;
  };
  return {
    ...info,
    rows: Object.fromEntries(texts.map((key) => [key, rows.map((row) => row[key])])) as SnapshotFile['rows'],
    numbers: Object.fromEntries(Object.entries(numbers).map(([key, read]) => [key, rows.map((row) => digits(read(row.metrics)))])) as SnapshotFile['numbers'],
    golden: Object.fromEntries(rows.flatMap((row, index) => (row.metrics.golden ? [[index, row.metrics.golden]] : []))),
    signals: {
      head: rows.map((row) => row.signals.map(head)), value: rows.map((row) => row.signals.map((signal) => digits(signal.value))),
      hit: rows.map((row) => row.signals.map((signal) => Number(signal.hit))), evidence: rows.map((row) => row.signals.map((signal) => signal.evidence)),
      heads: [...heads.keys()].map((name) => JSON.parse(name)),
    },
  };
}

export function unpackSnapshot({ rows, numbers: n, golden, signals }: SnapshotFile): StoredRow[] {
  return rows.mint.map((_, index) => {
    const text = Object.fromEntries(texts.map((key) => [key, rows[key][index]])) as Pick<StoredRow, (typeof texts)[number]>;
    const metrics: Metrics = {
      priceUsd: n.price[index], reserveUsd: n.reserve[index], volume: { h6: n.volume6[index], h24: n.volume24[index] }, trades: { h24: n.trades24[index] },
      wallets: { h6: n.wallets6[index], h24: n.wallets24[index] }, buyers24h: n.buyers24[index], sellers24h: n.sellers24[index], pool: text.pool,
      ...(golden[index] ? { golden: golden[index] } : {}),
    };
    return {
      ...text, metrics, signals: signals.head[index].map((at, position) => {
        const [key, label, threshold] = signals.heads[at];
        return { key, label, value: signals.value[index][position], threshold, hit: !!signals.hit[index][position], evidence: signals.evidence[index][position] };
      }),
    };
  });
}

const tokenTexts = ['mint', 'symbol', 'name', 'image', 'dex', 'poolCreatedAt', 'firstSeenAt', 'coingeckoId'] as const;
type ShardFile = {
  tokens: Record<(typeof tokenTexts)[number], unknown[]>; last: StoredToken['last'][];
  /** Pools of each token in order of appearance, and how many readings it has. */
  pools: string[][]; count: number[];
  /** Readings of all tokens in a row. `id` holds the step from the token's previous reading, `pool` the place in `pools`. */
  id: number[]; state: number[]; reserve: (number | null)[]; price: (number | null)[]; pool: number[];
};

export function packShard(tokens: StoredToken[]): ShardFile {
  const pools = tokens.map((token) => [...new Set(token.readings.pool)]);
  return {
    tokens: Object.fromEntries(tokenTexts.map((key) => [key, tokens.map((token) => token[key])])) as ShardFile['tokens'],
    last: tokens.map((token) => token.last), pools, count: tokens.map((token) => token.readings.id.length),
    id: tokens.flatMap(({ readings }) => readings.id.map((id, index) => id - (readings.id[index - 1] ?? 0))),
    state: tokens.flatMap(({ readings }) => readings.state.map((state) => stateCode.get(state)!)),
    reserve: tokens.flatMap(({ readings }) => readings.reserve.map(digits)), price: tokens.flatMap(({ readings }) => readings.price.map(digits)),
    pool: tokens.flatMap(({ readings }, index) => readings.pool.map((pool) => pools[index].indexOf(pool))),
  };
}

export function unpackShard(file: ShardFile): Map<string, StoredToken> {
  let at = 0;
  return new Map(file.count.map((count, index) => {
    const from = at;
    at += count;
    let id = 0;
    const token: StoredToken = {
      ...Object.fromEntries(tokenTexts.map((key) => [key, file.tokens[key][index]])) as Pick<StoredToken, (typeof tokenTexts)[number]>,
      last: file.last[index],
      readings: {
        id: file.id.slice(from, at).map((step) => (id += step)), state: file.state.slice(from, at).map((code) => stateList[code]),
        reserve: file.reserve.slice(from, at), price: file.price.slice(from, at), pool: file.pool.slice(from, at).map((place) => file.pools[index][place]),
      },
    };
    return [token.mint, token];
  }));
}

/** Stable shard of a mint (FNV-1a). Changing it needs a new `storeFormat`. */
export function shardOf(mint: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < mint.length; index++) hash = Math.imul(hash ^ mint.charCodeAt(index), 0x01000193) >>> 0;
  return hash % shards;
}

const hour = 3600000;
/**
 * Snapshots that stay in full: the newest `recent`, however old, so an outage thins nothing; then the newest of each
 * `slotHours` of the UTC day for `slotDays`; then the newest of each day, up to `days`. `list` is ordered by time.
 */
export function keptSnapshots(list: { id: number; asOf: string }[], rule = m.history): Set<number> {
  const kept = new Set(list.slice(-rule.recent).map(({ id }) => id));
  const latest = Date.parse(list.at(-1)?.asOf ?? '');
  const slots = new Map<string, number>();
  for (const { id, asOf } of list) {
    const at = Date.parse(asOf);
    const age = (latest - at) / hour;
    if (age > rule.days * 24) { kept.delete(id); continue; }
    const size = (age <= rule.slotDays * 24 ? rule.slotHours : 24) * hour;
    slots.set(`${size}|${Math.floor(at / size)}`, id);
  }
  for (const id of slots.values()) kept.add(id);
  return kept;
}
