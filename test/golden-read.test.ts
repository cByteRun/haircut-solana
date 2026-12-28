import { beforeEach, expect, it, vi } from 'vitest';
import { methodology as m } from '../shared/methodology.ts';
import { readGolden, type GoldenInput } from '../server/golden-read.ts';

/** What the Golden check spends: trades cost up to `golden.pages` requests, so they are read only when they can matter. */
const source = vi.hoisted(() => ({ asked: [] as string[], holders: [] as [string, number][], next: undefined as string | undefined }));
vi.mock('../server/coingecko.ts', async (original) => ({
  ...await original<typeof import('../server/coingecko.ts')>(),
  sourceMode: () => 'pro',
  cg: async (path: string) => {
    source.asked.push(path.split('/').at(-1)!);
    if (path.endsWith('/holders_chart')) return { data: { attributes: { token_holders_list: source.holders } } };
    return { data: [{ attributes: { block_timestamp: '2026-12-13T11:30:00Z', kind: 'buy', volume_in_usd: '900', tx_from_address: 'W', tx_hash: 't' } }], meta: { next_cursor: source.next } };
  },
}));
beforeEach(() => { source.asked = []; source.next = undefined; });

const now = new Date('2026-12-13T12:00:00Z');
const input: GoldenInput = {
  mint: 'M', pool: 'P', score: 0, previous: null,
  metrics: { priceUsd: 1, reserveUsd: m.golden.minReserve, volume: { h6: 1, h24: 4 }, trades: { h24: 50 }, wallets: { h6: 5, h24: 9 }, buyers24h: 5, sellers24h: 4 },
};
const holders = (growth: number): [string, number][] => [['2026-12-13T05:00:00Z', 1000], ['2026-12-13T12:00:00Z', Math.round(1000 * (1 + growth))]];

it('reads no trades for a token whose holders did not grow enough: it cannot be a setup', async () => {
  source.holders = holders(m.golden.holderGrowth / 2);
  const { evidence } = await readGolden([input], now);
  expect(source.asked).toEqual(['holders_chart']);
  expect(evidence.get('M')).toMatchObject({ read: 'setup', trades: 0, complete: false, entries: [] });
});

it('reads the trades of a token whose holders grew', async () => {
  source.holders = holders(m.golden.holderGrowth * 2);
  const { evidence } = await readGolden([input], now);
  expect(source.asked).toEqual(['holders_chart', 'range']);
  expect(evidence.get('M')).toMatchObject({ trades: 1, complete: true, entries: [{ wallet: 'W' }] });
});

it('stops at the pages of one snapshot, and what it could not finish is not complete', async () => {
  source.holders = holders(m.golden.holderGrowth * 2);
  source.next = 'more';
  const many = Array.from({ length: m.golden.candidates }, (_, index) => ({ ...input, mint: `M${index}`, pool: `P${index}` }));
  const { evidence } = await readGolden(many, now);
  expect(source.asked.filter((path) => path === 'range')).toHaveLength(m.golden.pagesTotal);
  expect([...evidence.values()].some(({ complete }) => complete)).toBe(false);
});
