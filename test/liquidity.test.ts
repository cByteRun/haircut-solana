import { describe, expect, it } from 'vitest';
import { methodology as m } from '../shared/methodology.ts';
import { plain } from '../shared/marks.ts';
import type { Metrics } from '../shared/types.ts';
import { check } from '../server/copy/render.ts';
import { flowLevel, flowWindowOk, liquidityFlow, splitChange } from '../server/lifecycle/liquidity.ts';

/**
 * Liquidity Flow, docs/ARCHITECTURE.md#pool-change: the cutoffs fire at their parameters, the price and depth split
 * holds the constant-product identity, and a changed pool is not read.
 * All metrics here are synthetic.
 */

const asOf = new Date('2026-12-15T12:00:00Z');
const then = new Date(asOf.getTime() - m.liquidityFlow.hours * 3600000);
const metrics = (reserveUsd: number | null, priceUsd: number | null = 1, patch: Partial<Metrics> = {}): Metrics => ({
  priceUsd, reserveUsd,
  volume: { h6: 0, h24: 0 }, trades: { h24: 100 }, wallets: { h6: 0, h24: 40 }, buyers24h: 25, sellers24h: 20, ...patch,
});
const reading = (reserve: number | null, price: number | null = 1, dex = 'pumpswap', pool = 'P1') => ({ pool, dex, metrics: metrics(reserve, price) });
const read = (now: ReturnType<typeof reading>, before: ReturnType<typeof reading> | null) =>
  liquidityFlow(now, before ? { ...before, asOf: then } : null, asOf, 'seed');
const clean = (text: string) => check(plain(text), []).filter((problem) => problem !== 'number not traced to a slot');

describe('Liquidity Flow level', () => {
  it('Inflow at liquidityFlow.move, Outflow at −liquidityFlow.move, Steady between', () => {
    expect(flowLevel(m.liquidityFlow.move)).toBe('Inflow');
    expect(flowLevel(m.liquidityFlow.move - 0.001)).toBe('Steady');
    expect(flowLevel(-m.liquidityFlow.move)).toBe('Outflow');
    expect(flowLevel(-m.liquidityFlow.move + 0.001)).toBe('Steady');
    expect(flowLevel(null)).toBe('Unknown');
  });

  it('reads the reserve change against the same pool and says so in generated text', () => {
    const flow = read(reading(12000), reading(10000));
    expect(flow.level).toBe('Inflow');
    expect(flow.change).toBeCloseTo(0.2);
    expect(flow.hours).toBeCloseTo(m.liquidityFlow.hours);
    expect(plain(flow.text[0])).toMatch(/^Inflow: the main-pool reserve rose 20%/);
    for (const line of flow.text) expect(clean(line)).toEqual([]);
  });

  it('is Unknown without an earlier reading, with a changed pool or a zero reserve', () => {
    expect(read(reading(12000), null).level).toBe('Unknown');
    expect(read(reading(12000), reading(10000, 1, 'pumpswap', 'P2')).level).toBe('Unknown');
    expect(read(reading(12000), reading(0)).level).toBe('Unknown');
    expect(plain(read(reading(12000), null).text[0])).toMatch(/No reading of the same pool/);
  });

  it('accepts an earlier snapshot only within toleranceHours of the window', () => {
    const at = (hours: number) => new Date(asOf.getTime() - hours * 3600000);
    expect(flowWindowOk(asOf, at(m.liquidityFlow.hours + m.liquidityFlow.toleranceHours))).toBe(true);
    expect(flowWindowOk(asOf, at(m.liquidityFlow.hours + m.liquidityFlow.toleranceHours + 0.1))).toBe(false);
  });
});

describe('Price and depth split', () => {
  it('splits a constant-product reserve change so (1 + price)(1 + depth) = 1 + change', () => {
    const split = splitChange('pumpswap', 0.1, 1, 1.44)!;
    expect(split.price).toBeCloseTo(0.2);
    expect((1 + split.price) * (1 + split.depth)).toBeCloseTo(1.1);
  });

  it('reads swaps alone as no depth change: reserve with √price', () => {
    const flow = read(reading(10000 * Math.sqrt(4), 4), reading(10000, 1));
    expect(flow.depth).toBeCloseTo(0);
    expect(flow.lp).toBeNull();
  });

  it('names liquidity removed at −lpMove of depth and added at +lpMove', () => {
    const removed = read(reading(10000 * (1 - m.liquidityFlow.lpMove)), reading(10000));
    expect(removed.lp).toBe('removed');
    expect(plain(removed.text[1])).toMatch(/liquidity was removed/);
    expect(read(reading(10000 * (1 + m.liquidityFlow.lpMove)), reading(10000)).lp).toBe('added');
    expect(read(reading(10000 * (1 - m.liquidityFlow.lpMove / 2)), reading(10000)).lp).toBeNull();
  });

  it('does not split a pool outside liquidityPools', () => {
    const flow = read(reading(8000, 1, 'orca'), reading(10000, 1, 'orca'));
    expect(flow.level).toBe('Outflow');
    expect(flow.depth).toBeNull();
    expect(flow.lp).toBeNull();
    expect(plain(flow.text[1])).toMatch(/not constant-product/);
  });
});
