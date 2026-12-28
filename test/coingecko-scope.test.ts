import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cg, cgUncached, solana } from '../server/coingecko.ts';
import { limits } from '../server/security.ts';
import { methodology as m } from '../shared/methodology.ts';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('CoinGecko network scope', () => {
  it.each(['', 'test-analyst-key'])('blocks out-of-scope paths before transport (key: %j)', async (key) => {
    vi.stubEnv('COINGECKO_API', key);
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);

    await expect(cg('/onchain/networks/eth/trending_pools')).rejects.toMatchObject({ status: 400 });
    await expect(cg(`${solana}/../eth/trending_pools`)).rejects.toMatchObject({ status: 400 });
    await expect(cg('/onchain/pools/megafilter')).rejects.toMatchObject({ status: 400 });
    await expect(cg('/onchain/pools/megafilter', { networks: 'solana,eth' })).rejects.toMatchObject({ status: 400 });
    await expect(cgUncached('/onchain/wallets/11111111111111111111111111111111/balances', {
      networks: 'eth',
    })).rejects.toMatchObject({ status: 400 });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps the public transport on the Solana path', async () => {
    vi.stubEnv('COINGECKO_API', '');
    const fetch = vi.fn().mockResolvedValue(Response.json({ data: [] }));
    vi.stubGlobal('fetch', fetch);

    await expect(cg(`${solana}/trending_pools`)).resolves.toEqual({ data: [] });
    expect(fetch).toHaveBeenCalledWith(
      new URL('https://api.geckoterminal.com/api/v2/networks/solana/trending_pools'),
      expect.objectContaining({ redirect: 'error' }),
    );
  });
});

describe('credits kept for collection', () => {
  const read = async (left: number | undefined) => {
    vi.resetModules();
    vi.stubEnv('COINGECKO_API', 'test-analyst-key');
    const asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: URL | string | Request) => {
      const path = new URL(input instanceof Request ? input.url : input).pathname;
      asked.push(path.split('/').at(-1)!);
      return Response.json(path.endsWith('/key') ? { current_remaining_monthly_calls: left } : { data: [] });
    }));
    return { asked, ...await import('../server/coingecko.ts') };
  };

  it('stops a visitor read once only the credits of collection are left, and lets collection go on', async () => {
    const { asked, cg, cgUncached, trackCoinGeckoRequests } = await read(limits.creditsForCollection - 1);
    await expect(cg(`${solana}/tokens/a/pools`)).rejects.toMatchObject({ status: 503 });
    await expect(cgUncached(`${solana}/tokens/b/pools`)).rejects.toMatchObject({ status: 503 });
    expect(asked).toEqual(['key']);
    await expect(trackCoinGeckoRequests(() => cg(`${solana}/trending_pools`))).resolves.toEqual({ data: [] });
    expect(asked).toEqual(['key', 'trending_pools']);
  });

  it.each([limits.creditsForCollection, undefined])('reads while credits are left or unknown (%j), and asks for them once', async (left) => {
    const { asked, cg } = await read(left);
    await Promise.all([cg(`${solana}/tokens/a/pools`), cg(`${solana}/tokens/b/pools`)]);
    expect(asked.sort()).toEqual(['key', 'pools', 'pools']);
  });
});

describe('access without the Analyst plan', () => {
  /** Answers like CoinGecko; `refuse` lists hosts that do not accept the key. */
  const load = async (analyst: string, refuse: string[] = []) => {
    vi.resetModules();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubEnv('COINGECKO_API', analyst);
    vi.stubEnv('COINGECKO_DEMO_API', 'test-demo-key');
    const asked: { host: string; key: string | null }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: URL | string | Request, init?: RequestInit) => {
      const { host } = new URL(input instanceof Request ? input.url : input);
      asked.push({ host, key: new Headers(input instanceof Request ? input.headers : init?.headers).get('x-cg-demo-api-key') });
      return refuse.includes(host) ? Response.json({ status: { error_code: 10002 } }, { status: 401 }) : Response.json({ data: [] });
    }));
    return { asked, ...await import('../server/coingecko.ts') };
  };
  afterEach(() => { vi.restoreAllMocks(); });

  it('moves a snapshot to the free key when CoinGecko refuses the Analyst key', async () => {
    const { asked, access, cg, sourceMode, trackCoinGeckoRequests } = await load('ended', ['pro-api.coingecko.com']);
    await trackCoinGeckoRequests(async () => {
      await expect(cg(`${solana}/trending_pools`)).resolves.toEqual({ data: [] });
      expect([access(), sourceMode()]).toEqual(['demo', 'public']);
      await expect(cg('/onchain/pools/megafilter', { networks: 'solana' })).rejects.toMatchObject({ status: 403 });
    });
    expect(asked).toEqual([{ host: 'pro-api.coingecko.com', key: null }, { host: 'api.coingecko.com', key: 'test-demo-key' }]);
  });

  it('never spends the free key on a visitor', async () => {
    const { asked, cg } = await load('');
    await cg(`${solana}/trending_pools`);
    expect(asked).toEqual([{ host: 'api.geckoterminal.com', key: null }]);
  });
});

describe('monthly budget', () => {
  const workflow = readFileSync('.github/workflows/snapshot.yml', 'utf8');
  const { everyMinutes, trendingPages, samplePages, analyst, demo } = m.collection;
  const snapshots = Math.ceil(31 * 24 * 60 / everyMinutes);
  const cost = (plan: typeof analyst | typeof demo) => trendingPages + plan.newPages + Math.ceil(plan.known / plan.batch);
  /** Ceilings of Token Pulse, which shares the CoinGecko account. */
  const pulse = { analyst: 41869, demo: 5960 };

  it('fits both CoinGecko plans together with Token Pulse', () => {
    expect(workflow).toContain(`-lt $(( ${everyMinutes} * 60 ))`);
    expect(demo.batch).toBeLessThanOrEqual(30);
    expect(snapshots * cost(demo) + pulse.demo).toBeLessThan(10000);
    const dearest = 1 + samplePages + cost(analyst) + m.golden.candidates + m.golden.pagesTotal;
    expect(limits.creditsForCollection).toBeGreaterThanOrEqual(snapshots * dearest + pulse.analyst);
  });

  it('fits the free runner time of a private repository', () => {
    const checks = [...workflow.matchAll(/cron: '\d+ \* \* \* \*'/g)].length * 24 * 31;
    const [check, collect] = [...workflow.matchAll(/timeout-minutes: (\d+)/g)].map(([, minutes]) => Number(minutes));
    expect(workflow).toContain('runs-on: ubuntu-slim');
    expect(checks * check * 0.002 + snapshots * collect * 0.006).toBeLessThan(12);
  });
});
