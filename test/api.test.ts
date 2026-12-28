import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../server/app.ts';
import { CoinGeckoError } from '../server/coingecko.ts';
import { StoreUnavailable } from '../server/storage/files.ts';
import { cachedCase, cachedCases, cachedSearch, syncReads } from '../server/views/cached.ts';

/** HTTP contracts of the screen reads: cache headers, revalidation, old links and errors that name no internals. */
vi.mock('../server/views/cached.ts', async (original) => ({
  ...await original<typeof import('../server/views/cached.ts')>(),
  cachedCase: vi.fn(), cachedCases: vi.fn(), cachedSearch: vi.fn(), syncReads: vi.fn(),
}));

const mint = 'Qs37PWxDELar6hguZk5yo7Tp1rmaPUrxbZ9b2U6pump';
const path = `/api/tokens/${mint}?snapshot=2292`;
afterEach(() => { vi.resetAllMocks(); vi.restoreAllMocks(); });

describe('edge cache', () => {
  it('keeps shared snapshot reads a week at the edge, which a deployment empties, and two minutes in the browser', async () => {
    vi.mocked(cachedCases).mockResolvedValue({ cases: [] } as never);
    vi.mocked(cachedSearch).mockResolvedValue({ tokens: [] } as never);
    for (const url of ['/api/cases', '/api/tokens']) {
      const response = await app.request(url);
      expect(response.headers.get('cache-control'), url).toBe('private, max-age=120');
      expect(response.headers.get('cdn-cache-control'), url).toBe('public, s-maxage=604800, stale-while-revalidate=604800');
    }
  });

  it('answers 304 without a body for an unchanged snapshot', async () => {
    vi.mocked(cachedCases).mockResolvedValue({ cases: [] } as never);
    const etag = (await app.request('/api/cases')).headers.get('etag');
    expect(etag).toMatch(/^W\//);
    const unchanged = await app.request('/api/cases', { headers: { 'if-none-match': etag! } });
    expect(unchanged.status).toBe(304);
    expect(await unchanged.text()).toBe('');
  });

  it('keeps a live case five minutes at the edge and a finished past one a week', async () => {
    const read = async (archived: boolean, window: object | null) => {
      vi.mocked(cachedCase).mockResolvedValueOnce({ archived, who: { window } } as never);
      return (await app.request(path)).headers.get('cdn-cache-control');
    };
    expect(await read(false, {})).toBe('public, s-maxage=900, stale-while-revalidate=900');
    expect(await read(true, null)).toBe('public, s-maxage=900, stale-while-revalidate=900');
    expect(await read(true, { complete: false })).toBe('public, s-maxage=900, stale-while-revalidate=900');
    expect(await read(true, { complete: true })).toBe('public, s-maxage=604800, stale-while-revalidate=604800');
  });

  it('leaves compression to the edge on Vercel, which then can use Brotli', async () => {
    vi.mocked(cachedCases).mockResolvedValue({ cases: Array.from({ length: 400 }, () => 'a case') } as never);
    const read = async () => (await app.request('/api/cases', { headers: { 'accept-encoding': 'gzip, br' } })).headers.get('content-encoding');
    expect(await read()).toBe('gzip');
    vi.stubEnv('VERCEL', '1');
    expect(await read()).toBeNull();
    vi.unstubAllEnvs();
  });

  it('sends eight digits and keeps null, which a screen shows as unavailable', async () => {
    vi.mocked(cachedCases).mockResolvedValue({ price: 0.12345678912345, missing: null, zero: 0 } as never);
    expect(await (await app.request('/api/cases')).text()).toBe('{"price":0.12345679,"missing":null,"zero":0}');
  });

  it('never keeps a wallet check at the edge', async () => {
    const wallet = await app.request('http://app.test/api/wallet', { method: 'POST' });
    expect(wallet.headers.get('cdn-cache-control')).toBeNull();
    expect(wallet.headers.get('cache-control')).toBe('no-store');
  });
});

describe('errors', () => {
  it('returns an uncached 503 while the snapshot store is unavailable', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(syncReads).mockRejectedValueOnce(new StoreUnavailable('Cannot read tokens/07.json.br'));
    const response = await app.request(path);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'Stored snapshots are temporarily unavailable. Try again shortly.' });
    expect(response.headers.get('cdn-cache-control')).toBeNull();
    expect(cachedCase).not.toHaveBeenCalled();
  });

  it.each([
    [new CoinGeckoError(429, 'upstream rate limit'), 429, 'CoinGecko rate limit reached. Try again in a minute.'],
    [new CoinGeckoError(502, 'upstream failed'), 502, 'Unable to retrieve CoinGecko data. Try again shortly.'],
    [Object.assign(new Error('internal failure'), { status: 429 }), 500, 'Unable to complete this request. Try again shortly.'],
  ])('classifies %s as HTTP %i', async (error, status, message) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(cachedCase).mockRejectedValueOnce(error);
    const response = await app.request(path);
    expect(cachedCase).toHaveBeenCalledExactlyOnceWith(mint, 2292);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: message });
  });
});

it('serves an empty store, then reads it again in the same process when it can', async () => {
  const directory = join(mkdtempSync(join(tmpdir(), 'api-retry-')), 'store');
  vi.stubEnv('STORE_DIR', directory);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const real = await vi.importActual<typeof import('../server/views/cached.ts')>('../server/views/cached.ts');
  vi.mocked(syncReads).mockImplementation(real.syncReads);
  vi.mocked(cachedCases).mockImplementation(real.cachedCases);
  try {
    mkdirSync(directory);
    writeFileSync(join(directory, 'manifest.json'), '{ damaged');
    expect((await app.request('/api/cases')).status).toBe(503);
    rmSync(directory, { recursive: true });
    const recovered = await app.request('/api/cases');
    expect(recovered.status).toBe(200);
    expect(await recovered.json()).toMatchObject({ study: null, cases: [], meta: { asOf: null } });
  } finally {
    vi.unstubAllEnvs();
  }
});
