import { describe, expect, it } from 'vitest';
import { poolAge, scoreOf, zombieSignals } from '../server/detectors/zombie.ts';
import { classify } from '../server/lifecycle/classify.ts';
import { flowsOf } from '../server/lifecycle/liquidity.ts';
import { mainPool, normalizeList } from '../server/universe/pools.ts';
import type { TokenRow } from '../shared/types.ts';

/** From CoinGecko pool fields to the main pool, its reserve change and its state. */

const now = { id: 42, asOf: new Date('2026-12-15T12:00:00Z') };
const then = { id: 41, asOf: new Date('2026-12-15T06:00:00Z') };
const mint = (index: number) => '1'.repeat(31) + index;
const pool = (index: number) => 'J' + '1'.repeat(42) + index;

// Illustrative CoinGecko payloads. Symbols collide, and the snapshots intentionally return different row orders.
function responseRow(index: number, poolIndex: number, reserve: number, price = 1, active = true) {
  return {
    attributes: {
      address: pool(poolIndex), name: 'DUP / SOL', reserve_in_usd: String(reserve),
      base_token_price_usd: String(price), price_change_percentage: { h24: '80' },
      pool_created_at: '2026-12-01T00:00:00Z', volume_usd: { h1: '20000', h24: '400000' },
      transactions: { h24: { buys: active ? 600 : 0, sells: active ? 400 : 0, buyers: 900, sellers: 600, unique_traders: 1500 } },
    },
    relationships: { base_token: { data: { id: `solana_${mint(index)}` } }, dex: { data: { id: 'pumpswap' } } },
  };
}
function observations(data: ReturnType<typeof responseRow>[]): TokenRow[] {
  return normalizeList({ data }).map((row) => ({
    ...row, metrics: { ...row.metrics, pool: row.pool },
    trendingRank: null, previousState: null,
    state: row.mint === mint(1) ? 'Zombie' : 'Alive', code: row.mint === mint(1) ? 'STATE_ZOMBIE' : 'STATE_ALIVE',
    score: row.mint === mint(1) ? 3 : 0, signals: [], why: '', reason: '',
  }));
}
describe('CoinGecko pool responses, including adversarial ones', () => {
  it('selects an active representative pool without substituting a dust pool', () => {
    const idle = responseRow(1, 1, 100000, 1, false);
    const dust = responseRow(1, 2, 4999);
    const eligible = responseRow(1, 3, 5000);
    expect(mainPool(normalizeList({ data: [dust, idle, eligible] }))).toMatchObject({
      mint: mint(1), pool: pool(3), metrics: { reserveUsd: 5000, trades: { h24: 1000 }, wallets: { h24: 1500 } },
    });
    expect(mainPool(normalizeList({ data: [dust, idle] }))?.pool).toBe(pool(1));
  });

  it('takes activity and reserve from one pool even when an idle pool reports more volume', () => {
    const idle = responseRow(1, 1, 100000, 1, false);
    const active = responseRow(1, 2, 50000);
    idle.attributes.volume_usd.h24 = '9000000';
    active.attributes.volume_usd.h24 = '12345';
    for (const data of [[idle, active], [active, idle]]) {
      expect(mainPool(normalizeList({ data }))).toMatchObject({
        pool: pool(2), metrics: { reserveUsd: 50000, volume: { h24: 12345 }, trades: { h24: 1000 } },
      });
    }
  });

  it('treats omitted swap counts as unread activity even with reported wallets and volume', () => {
    const large = responseRow(1, 1, 100000);
    const small = responseRow(1, 2, 50000);
    const { buyers, sellers, unique_traders } = large.attributes.transactions.h24;
    const [unread, active] = normalizeList({
      data: [{ ...large, attributes: { ...large.attributes, transactions: { h24: { buyers, sellers, unique_traders } } } }, small],
    });
    expect(unread.metrics).toMatchObject({ trades: { h24: null }, wallets: { h24: 1500 } });
    expect(mainPool([unread, active])?.pool).toBe(pool(2));
  });

  it('leaves a mint unread when the same pool address appears under a different mint', () => {
    const earlier = observations([responseRow(1, 1, 40000)]);
    const current = observations([responseRow(2, 1, 60000)]);
    const flows = flowsOf(current, { asOf: then.asOf, rows: earlier }, now.asOf);
    expect(flows.get(mint(2))).toMatchObject({ level: 'Unknown', reserveBefore: null, reserveNow: 60000, change: null });
  });

  it('uses the earlier reserve as the base even when the same dollars return', () => {
    const base = observations([responseRow(1, 1, 100000)]);
    const lower = observations([responseRow(1, 1, 50000)]);
    const later = new Date(+now.asOf + (+now.asOf - +then.asOf));
    expect(flowsOf(lower, { asOf: then.asOf, rows: base }, now.asOf).get(mint(1))).toMatchObject({
      level: 'Outflow', reserveBefore: 100000, reserveNow: 50000, change: -0.5,
    });
    expect(flowsOf(base, { asOf: now.asOf, rows: lower }, later).get(mint(1))).toMatchObject({
      level: 'Inflow', reserveBefore: 50000, reserveNow: 100000, change: 1,
    });
  });

  it('preserves a measured Outflow when CoinGecko omits the price needed to infer LP change', () => {
    const [earlier] = observations([responseRow(1, 1, 100000)]);
    const missingPrice = responseRow(1, 1, 60000);
    missingPrice.attributes.base_token_price_usd = '';
    const current = observations([missingPrice]);
    const flow = flowsOf(current, { asOf: then.asOf, rows: [earlier] }, now.asOf).get(mint(1))!;
    expect(flow).toMatchObject({ level: 'Outflow', change: -0.4, price: null, depth: null, lp: null });
  });

  it('detects price-masked depth loss in a pool with flat reported reserve', () => {
    const earlier = observations([responseRow(1, 1, 80000, 1)]);
    const current = observations([responseRow(1, 1, 80000, 4)]);
    const flow = flowsOf(current, { asOf: then.asOf, rows: earlier }, now.asOf).get(mint(1));
    expect(flow).toMatchObject({ level: 'Steady', change: 0, price: 1, depth: -0.5, lp: 'removed' });
  });

  it('distinguishes omitted transaction counts from explicitly zero swaps', () => {
    const idle = responseRow(1, 1, 100000, 1, false);
    const omitted = { ...idle, attributes: { ...idle.attributes, transactions: {} } };
    const [unread, dormant] = normalizeList({ data: [omitted, idle] });
    const state = ({ metrics, poolCreatedAt }: typeof unread) => classify(metrics, null, poolCreatedAt, +now.asOf, 'test');
    expect(state(unread)).toMatchObject({ state: 'Unknown', code: 'STATE_UNKNOWN_NO_DATA' });
    expect(state(dormant)).toMatchObject({ state: 'Dormant', code: 'STATE_DORMANT' });
  });

  it('counts concentration in the trade audit without changing the snapshot score', () => {
    const [row] = normalizeList({ data: [responseRow(1, 1, 100000)] });
    const stored = classify(row.metrics, null, row.poolCreatedAt, +now.asOf, 'test');
    const trades = [600, 300, 50, 20, 10, 10, 10].map((usd, index) => ({
      usd, wallet: index < 2 ? 'same-sender' : `sender-${index}`,
      at: now.asOf.toISOString(), kind: 'buy' as const, tx: `swap-${index}`,
    }));
    const audit = zombieSignals(row.metrics, trades, poolAge(row.poolCreatedAt, +now.asOf));
    expect(stored).toMatchObject({ score: 0, state: 'Alive' });
    expect(stored.signals.find(({ key }) => key === 'concentration')).toMatchObject({ value: null, hit: false });
    expect(audit.filter(({ hit }) => hit)).toEqual([expect.objectContaining({ key: 'concentration', value: 0.99 })]);
    expect(scoreOf(audit)).toBe(1);
  });
});
