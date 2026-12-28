import { describe, expect, it } from 'vitest';
import { bondingCurves, haircutOf, saleEstimate } from '../shared/exit-cost.ts';
import { plain } from '../shared/marks.ts';
import { methodology as m } from '../shared/methodology.ts';
import { fitsPost } from './post.ts';
import type { LiquidityFlow, State, TokenCase, TokenRow } from '../shared/types.ts';
import { baselineReturns, exitCase, exitStudy, sharpestCases, verdictOf } from '../server/lifecycle/exit-cost.ts';
import { liquidityFlow } from '../server/lifecycle/liquidity.ts';
import { cardPng, shareModel } from '../server/media/card.ts';
import { readCases, replay } from '../scripts/cases.ts';

/** Exit cost, docs/ARCHITECTURE.md#sale-and-haircut. Synthetic pools, plus the frozen real cases where named. */
const asOf = '2026-12-19T07:48:00.000Z';
const at = { asOf, snapshotId: 1 };
const row = (mint: string, state: State, reserveUsd: number | null, dex = 'pumpswap') =>
  ({ mint, pool: `pool-${mint}`, dex, symbol: 'TEST', name: 'Test', image: null, state, score: 0, why: '', reason: 'Synthetic reason.', metrics: { reserveUsd } }) as unknown as TokenRow;
const flow = (patch: Partial<LiquidityFlow>) => ({ level: 'Steady', from: null, hours: null, reserveBefore: null, reserveNow: null, change: null, depth: null, lp: null, ...patch }) as LiquidityFlow;

describe('saleEstimate', () => {
  it('returns S·Q/(Q+S) with half the reserve as the quote side', () => {
    // Quote side $1,000, sale $1,000: half comes back and the price falls to a quarter.
    expect(saleEstimate('pumpswap', 2000, 1000)).toMatchObject({ model: 'exact', returnUsd: 500, lossUsd: 500, lossShare: 0.5, priceDrop: 0.75 });
  });

  it('matches a swap that keeps x·y constant', () => {
    const [quote, tokens, price] = [6000, 3_000_000, 0.002];
    const sold = 1000 / price;
    expect(saleEstimate('raydium', quote * 2, 1000).returnUsd).toBeCloseTo(quote - quote * tokens / (tokens + sold), 9);
  });

  it('never returns more than the quote side or the position, and falls as the reserve falls', () => {
    let last = Infinity;
    for (const reserve of [1e7, 1e5, 1e4, 1e3, 10, 0]) {
      const { returnUsd } = saleEstimate('pumpswap', reserve);
      expect(returnUsd!).toBeLessThanOrEqual(Math.min(reserve / 2, m.exitCost.saleUsd));
      expect(returnUsd!).toBeLessThan(last);
      last = returnUsd!;
    }
  });

  it('is unavailable on a launch curve and without a reserve, and a rough guide on other pools', () => {
    for (const dex of bondingCurves) expect(saleEstimate(dex, 50000)).toMatchObject({ model: 'curve', returnUsd: null });
    for (const reserve of [null, Number.NaN, -1]) expect(saleEstimate('pumpswap', reserve)).toMatchObject({ model: 'none', returnUsd: null });
    expect(saleEstimate('orca', 50000).model).toBe('rough');
  });
});

describe('verdictOf', () => {
  it('folds seven states and the pool reading into one verdict, first rule first', () => {
    const removed = flow({ level: 'Outflow', lp: 'removed' });
    expect(verdictOf(row('a', 'Zombie', 1e6), removed)).toEqual({ verdict: 'Dead', code: 'ZOMBIE' });
    expect(verdictOf(row('a', 'Dormant', 1e6))).toEqual({ verdict: 'Dead', code: 'DORMANT' });
    expect(verdictOf(row('a', 'Unknown', 1e6), removed)).toEqual({ verdict: 'Unknown', code: 'UNKNOWN' });
    expect(verdictOf(row('a', 'Golden', 1e6), removed)).toEqual({ verdict: 'Draining', code: 'LP_REMOVED' });
    expect(verdictOf(row('a', 'Alive', 1e6), flow({ level: 'Outflow' }))).toEqual({ verdict: 'Draining', code: 'OUTFLOW' });
    expect(verdictOf(row('a', 'Declining', 1e6))).toEqual({ verdict: 'Draining', code: 'DECLINING' });
    for (const state of ['Golden', 'Alive', 'Reviving'] as const) expect(verdictOf(row('a', state, 1e6)).verdict).toBe('Healthy');
  });

  it('calls a trading pool a trap only past the Low exit limit', () => {
    const limit = m.exitCost.saleUsd / m.exit.medium;
    expect(verdictOf(row('a', 'Alive', limit)).code).toBe('HEALTHY');
    expect(verdictOf(row('a', 'Alive', limit - 1)).code).toBe('THIN');
    expect(verdictOf(row('a', 'Alive', limit - 1, 'pump-fun')).code).toBe('HEALTHY');
  });
});

describe('baseline', () => {
  const active = Array.from({ length: m.exitCost.baselinePools + 40 }, (_, index) => row(`m${index}`, 'Alive', 2000 + index * 1000));

  it('picks pools by state and pool type, never by depth', () => {
    const shallow = row('shallow', 'Alive', 1000);
    const outside = [row('z', 'Zombie', 5e6), row('d', 'Declining', 5e6), row('u', 'Unknown', 5e6), row('o', 'Alive', 5e6, 'orca'), row('c', 'Alive', 5e6, 'pump-fun'), row('n', 'Alive', null)];
    expect(baselineReturns([shallow, ...outside], asOf)).toEqual([saleEstimate('pumpswap', 1000).returnUsd]);
  });

  it('draws the same sample in any order, capped at baselinePools', () => {
    const sample = baselineReturns(active, asOf);
    expect(sample).toHaveLength(m.exitCost.baselinePools);
    expect(baselineReturns([...active].reverse(), asOf)).toEqual(sample);
  });

  it('counts how many pools return more, and shows nothing below minPools', () => {
    const returns = baselineReturns(active, asOf);
    const read = exitCase(row('x', 'Alive', 20000), null, returns, at);
    expect(read.baseline).toMatchObject({ pools: returns.length, better: returns.filter((value) => value > read.now.returnUsd!).length });
    const few = exitCase(row('x', 'Alive', 20000), null, returns.slice(0, m.exitCost.minPools - 1), at);
    expect(few.baseline).toBeNull();
    expect(few.compare).toBeNull();
  });
});

describe('cases and study', () => {
  const drained = (mint: string, before: number, now: number, state: State = 'Alive') =>
    exitCase(row(mint, state, now), flow({ level: 'Outflow', from: '2026-12-19T01:48:00.000Z', hours: 6, reserveBefore: before, reserveNow: now, change: now / before - 1 }), [], at);

  it('ranks draining and dead pools by the dollars a sale lost, and leaves healthy and unread ones out', () => {
    const list = [drained('small', 20000, 18000), drained('large', 20000, 2000), exitCase(row('fine', 'Alive', 1e6), flow({}), [], at), exitCase(row('new', 'Zombie', 10), null, [], at)];
    expect(sharpestCases(list).map((item) => item.mint)).toEqual(['large', 'small']);
    expect(plain(list[1].headline)).toMatch(/\$1,?000/);
  });

  it('compares active with dead pools, and gives no study on a thin sample', () => {
    const many = (state: State, reserve: number, count: number = m.exitCost.minPools) => Array.from({ length: count }, (_, index) => row(`${state}${index}`, state, reserve));
    const study = exitStudy([...many('Alive', 40000), ...many('Dormant', 10)], at)!;
    expect(study.groups.map((group) => [group.key, group.pools, group.underHalf])).toEqual([['active', m.exitCost.minPools, 0], ['dead', m.exitCost.minPools, m.exitCost.minPools]]);
    expect(exitStudy([...many('Alive', 40000), ...many('Dormant', 10, m.exitCost.minPools - 1)], at)).toBeNull();
  });
});

describe('frozen real cases', () => {
  for (const c of readCases()) {
    const { state, score, why } = replay(c);
    const token = { ...row(c.token.mint, state, c.metrics.reserveUsd, c.token.dex), pool: c.token.pool, symbol: c.token.symbol, name: c.token.name, score, why, metrics: c.metrics };
    const before = c.flowBefore ? { pool: c.token.pool, dex: c.token.dex, metrics: c.flowBefore.metrics, asOf: new Date(c.flowBefore.asOf) } : null;
    const reading = liquidityFlow(token, before, new Date(c.snapshot.asOf), 's');
    const read = exitCase(token, reading, [], { asOf: c.snapshot.asOf, snapshotId: c.snapshot.id });

    it(`${c.id} ${c.token.symbol} has a verdict with its reason, and its X draft fits`, async () => {
      expect(read.headline && read.why && read.caveat).toBeTruthy();
      expect(`${read.headline} ${read.why}`).not.toMatch(/undefined|NaN|\{\{/);
      const view = { exitCase: read, token, flow: reading, who: { window: null, groups: [], points: [] } } as unknown as TokenCase;
      const card = shareModel(view, 'exit');
      const png = await cardPng(view, 'exit');
      if (read.now.returnUsd == null) return expect([card, png]).toEqual([null, null]);
      expect(fitsPost(card!.post)).toBe(true);
      expect(card!.post.join(' ')).toMatch(/Estimate/);
      expect(png!.subarray(1, 4).toString()).toBe('PNG');
      expect(png!.length).toBeGreaterThan(8000);
    });
  }
});

describe('haircut', () => {
  it('is the share of the sale that does not come back', () => {
    // $1,000 into a $2,000 reserve: Q = 1,000, so half returns.
    expect(haircutOf(saleEstimate('pumpswap', 2000))).toBeCloseTo(0.5, 12);
    expect(haircutOf(saleEstimate('pumpswap', 0))).toBe(1);
  });
  it('is unavailable without a return', () => {
    expect(haircutOf(saleEstimate('pumpswap', null))).toBeNull();
    expect(haircutOf(saleEstimate('pump-fun', 2000))).toBeNull();
  });
});
