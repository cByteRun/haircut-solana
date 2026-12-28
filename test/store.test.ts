import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TokenRow } from '../shared/types.ts';
import { checksum, manifestPath, storeDir, StoreUnavailable } from '../server/storage/files.ts';
import { digits, keptSnapshots, manifestFiles, packShard, packSnapshot, unpackShard, unpackSnapshot, type StoredRow, type StoredToken } from '../server/storage/format.ts';
import { readManifest, snapshotRows, storedToken, writeStore } from '../server/storage/store.ts';
import { latestSnapshot, latestTokenSnapshot, pairOf, previousLiquiditySnapshot, tokenHistory } from '../server/store.ts';
import { stateBefore, takeSnapshot } from '../server/snapshot.ts';

/** The snapshot store on disk: nothing a screen reads is lost in a file, and a write is seen whole or not at all. */

const market = vi.hoisted(() => ({ reserve: 1000, asked: [] as string[] }));
vi.mock('../server/coingecko.ts', async (original) => ({
  ...await original<typeof import('../server/coingecko.ts')>(),
  sourceMode: () => 'public',
  cg: async (path: string) => {
    market.asked.push(path);
    if (!/trending_pools|pools\/multi/.test(path)) return { data: [] };
    return { data: [{
      attributes: {
        address: 'P'.repeat(43), name: 'EX / SOL', reserve_in_usd: String(market.reserve), base_token_price_usd: '0.12345678912345', pool_created_at: '2026-12-01T00:00:00Z',
        volume_usd: { h6: '3000', h24: '12000' }, transactions: { h6: { unique_traders: 60 }, h24: { buys: 300, sells: 200, buyers: 150, sellers: 120, unique_traders: 240 } },
      },
      relationships: { base_token: { data: { id: `solana_${'M'.repeat(43)}` } }, dex: { data: { id: 'pumpswap' } } },
    }], included: [{ id: `solana_${'M'.repeat(43)}`, attributes: { symbol: 'EX', name: 'EX', coingecko_coin_id: 'example', image_url: 'missing.png' } }] };
  },
}));

const mint = 'M'.repeat(43);
let root = '';
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'store-')); vi.stubEnv('STORE_DIR', join(root, 'store')); market.reserve = 1000; market.asked = []; });
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });

const row = (patch: Partial<TokenRow> = {}): StoredRow => ({
  mint, pool: 'pool-a', symbol: 'EX', name: 'Example', image: null, dex: 'pumpswap', poolCreatedAt: null, trendingRank: null,
  metrics: { priceUsd: 0.5, reserveUsd: 1000, volume: { h6: 1, h24: null }, trades: { h24: 0 }, wallets: { h6: null, h24: 3 }, buyers24h: 2, sellers24h: null, pool: 'pool-a' },
  state: 'Alive', previousState: null, score: 1, code: 'STATE_ALIVE', why: 'Reason as written then.',
  signals: [{ key: 'turnover', label: 'Past label', value: 2.77, threshold: 2, hit: true, evidence: 'Recorded evidence' }, { key: 'cycling', label: 'Another', value: null, threshold: 0.72, hit: false, evidence: 'Missing' }],
  ...patch,
});
const info = (id: number, asOf: string) => ({ id, asOf, methodology: 'v0.14', requests: 1, errors: [] });
/** Store one snapshot per item; each holds one token with this pool and reserve. */
const seed = (items: { at: Date; pool: string; reserveUsd: number }[]) => writeStore(async (draft) => {
  const tokens = await draft.tokens();
  for (const { at, pool, reserveUsd } of items) {
    const id = draft.nextId;
    const token: StoredToken = tokens.get(mint) ?? { mint, symbol: 'EX', name: 'Example', image: null, dex: 'pumpswap', poolCreatedAt: null, firstSeenAt: at.toISOString(), coingeckoId: null,
      last: { code: null, metrics: { volume: { h6: null, h24: null }, wallets: { h6: null, h24: null } } }, readings: { id: [], state: [], reserve: [], price: [], pool: [] } };
    tokens.set(mint, token);
    token.readings.id.push(id); token.readings.state.push('Alive'); token.readings.reserve.push(reserveUsd); token.readings.price.push(1); token.readings.pool.push(pool);
    await draft.addSnapshot({ ...info(id, at.toISOString()), source: 'test' }, [row({ pool, metrics: { ...row().metrics, reserveUsd, pool } })]);
  }
});
const at = (hour: number) => new Date(Date.UTC(2026, 11, 15, hour));

describe('format', () => {
  it('returns every field of a row, with nulls, old labels, thresholds and Golden evidence', () => {
    const golden = { read: 'setup', readAt: 'x', from: 'a', to: 'b', trades: 1, complete: true, setupAt: 'x', flow1h: null, flow6h: null, entries: [], holders: null, holderChange: null } as const;
    const rows = [row(), row({ mint: 'other', trendingRank: 3, previousState: 'Zombie', metrics: { ...row().metrics, golden: { ...golden, entries: [] } } })];
    expect(unpackSnapshot(JSON.parse(JSON.stringify(packSnapshot(info(1, 'now'), rows))))).toEqual(rows);
  });

  it('returns every reading of a token, also after its main pool changed', () => {
    const token = (name: string, pool: string[]): StoredToken => ({ mint: name, symbol: 's', name: 'n', image: null, dex: 'd', poolCreatedAt: null, firstSeenAt: 'f', coingeckoId: null,
      last: { code: 'STATE_ALIVE', metrics: { volume: { h6: 1, h24: 2 }, wallets: { h6: null, h24: 4 } } },
      readings: { id: pool.map((_, index) => 7 + index * 3), state: pool.map((_, index) => (index ? 'Zombie' : 'Unknown')), reserve: pool.map((_, index) => (index ? index : null)), price: pool.map(() => 0.1), pool } });
    const tokens = [token('a', ['p', 'q', 'p']), token('b', ['r'])];
    expect([...unpackShard(JSON.parse(JSON.stringify(packShard(tokens)))).values()]).toEqual(tokens);
  });

  it('keeps eight digits and tells a missing number from zero', () => {
    expect([digits(1234.567891234), digits(0.000012345678912), digits(123456789012), digits(0), digits(null)]).toEqual([1234.5679, 0.000012345679, 123456789012, 0, null]);
  });
});

describe('retention', () => {
  const hourly = (count: number, end: number) => Array.from({ length: count }, (_, index) => ({ id: index + 1, asOf: new Date(end - (count - 1 - index) * 3600000).toISOString() }));

  it('keeps the newest whole, then one per six hours, then one a day, for 35 days', () => {
    const end = Date.UTC(2026, 11, 28, 23);
    const list = hourly(24 * 40, end);
    const kept = keptSnapshots(list);
    const ages = list.filter(({ id }) => kept.has(id)).map(({ asOf }) => (end - Date.parse(asOf)) / 3600000);
    expect(ages.filter((age) => age < 72)).toHaveLength(72);
    const steps = (from: number, to: number) => new Set(ages.filter((age) => age >= from && age < to).sort((a, b) => a - b).map((age, index, all) => (index ? age - all[index - 1] : null)).slice(1));
    expect([...steps(72, 14 * 24)]).toEqual([6]);
    expect([...steps(15 * 24, 35 * 24)]).toEqual([24]);
    expect(Math.max(...ages)).toBeLessThanOrEqual(35 * 24);
  });

  it('thins nothing because of an outage: the newest stay however old they are', () => {
    const list = [...hourly(72, Date.UTC(2026, 11, 10)).slice(1), { id: 73, asOf: '2026-12-20T00:00:00.000Z' }];
    expect(keptSnapshots(list).size).toBe(72);
  });
});

describe('writes', () => {
  it('names each file by its content, replaces the manifest last and sweeps what it no longer names', async () => {
    await seed([{ at: at(1), pool: 'a', reserveUsd: 100 }]);
    const [before] = Object.values((await readManifest()).tokens);
    await seed([{ at: at(2), pool: 'a', reserveUsd: 200 }]);
    const manifest = await readManifest();
    expect(manifest).toMatchObject({ version: 2, taken: 2 });
    const files = manifestFiles(manifest);
    for (const { file, sha256 } of files) expect(checksum(readFileSync(join(storeDir(), file)))).toBe(sha256);
    expect(readdirSync(join(storeDir(), 'tokens'))).toHaveLength(1);
    expect(files.map(({ file }) => file)).not.toContain(before.file);
  });

  it('keeps the old store when a write fails, and lets the next one in', async () => {
    await seed([{ at: at(1), pool: 'a', reserveUsd: 100 }]);
    const before = readFileSync(manifestPath(), 'utf8');
    await expect(writeStore(async (draft) => { (await draft.tokens()).clear(); throw new Error('collection failed'); })).rejects.toThrow('collection failed');
    expect(readFileSync(manifestPath(), 'utf8')).toBe(before);
    expect(await storedToken(mint)).not.toBeNull();
    await seed([{ at: at(2), pool: 'a', reserveUsd: 100 }]);
  });

  it('refuses a second writer while the first one lives and takes over the lock of a dead one', async () => {
    await seed([{ at: at(1), pool: 'a', reserveUsd: 100 }]);
    const lock = `${storeDir()}.lock`;
    writeFileSync(lock, String(process.ppid));
    await expect(seed([{ at: at(2), pool: 'a', reserveUsd: 100 }])).rejects.toThrow(StoreUnavailable);
    expect(readFileSync(lock, 'utf8')).toBe(String(process.ppid));
    writeFileSync(lock, '999999999');
    await seed([{ at: at(2), pool: 'a', reserveUsd: 100 }]);
    expect((await readManifest()).taken).toBe(2);
  });

  it('never writes on a hosted deployment, and says when it was built without a store', async () => {
    vi.stubEnv('VERCEL', '1');
    await expect(readManifest()).rejects.toThrow(StoreUnavailable);
    await expect(writeStore(async () => undefined)).rejects.toThrow('does not write');
  });

  it('drops readings past the last day of history, and a token with none left', async () => {
    await seed([{ at: new Date('2026-11-01T00:00:00Z'), pool: 'a', reserveUsd: 1 }, { at: at(1), pool: 'a', reserveUsd: 2 }]);
    expect((await tokenHistory(mint)).map(({ metrics }) => metrics.reserveUsd)).toEqual([2]);
    expect((await readManifest()).times).toHaveLength(1);
  });
});

it('skips an unpaired latest snapshot and a pool switch to find the newest readable pair', async () => {
  await seed([{ at: at(1), pool: 'pool-a', reserveUsd: 100 }, { at: at(7), pool: 'pool-a', reserveUsd: 125 }, { at: at(8), pool: 'pool-b', reserveUsd: 90 }, { at: at(18), pool: 'pool-b', reserveUsd: 110 }]);
  expect((await previousLiquiditySnapshot(at(18)))?.asOf).toEqual(at(7));
  expect(await previousLiquiditySnapshot(at(7))).toBeNull();
  expect(await pairOf(at(18))).toBeNull();
  expect((await latestTokenSnapshot(mint))?.asOf).toEqual(at(18));
});

describe('collection', () => {
  it('stores a snapshot that the next one classifies against and that every reader finds', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at(1) });
    const first = await takeSnapshot();
    expect(first).toMatchObject({ id: 1, tokens: 1, transitions: 0 });
    vi.setSystemTime(at(7));
    market.reserve = 10;
    const second = await takeSnapshot();
    expect(second).toMatchObject({ id: 2, tokens: 1, transitions: 1 });
    expect((await latestSnapshot())?.asOf).toEqual(at(7));
    const [then] = await snapshotRows(1);
    const [now] = await snapshotRows(2);
    expect(now).toMatchObject({ mint, symbol: 'EX', previousState: then.state, metrics: { reserveUsd: 10, priceUsd: 0.12345679, pool: 'P'.repeat(43) } });
    const token = await storedToken(mint);
    expect(token).toMatchObject({ coingeckoId: 'example', firstSeenAt: at(1).toISOString(), last: { code: now.code } });
    expect(token!.readings).toMatchObject({ id: [1, 2], reserve: [1000, 10], state: [then.state, now.state] });
    expect(market.asked.filter((path) => path.includes('/tokens/'))).toEqual([]);
  });

  it('names the state before the current one, not the reading before', () => {
    expect([stateBefore(['Alive', 'Zombie', 'Zombie']), stateBefore(['Alive', 'Alive']), stateBefore(['Alive', 'Zombie', 'Alive'])]).toEqual(['Alive', null, 'Zombie']);
  });
});
