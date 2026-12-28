import { describe, expect, it } from 'vitest';
import { methodology as m } from '../shared/methodology.ts';
import type { GoldenEvidence } from '../shared/types.ts';
import { cleanFlow, entryHolds, flowEdge, holdEvidence, holderChange, setupEvidence } from '../server/lifecycle/flow.ts';

/** Golden evidence, docs/ARCHITECTURE.md#states-under-the-verdict. Synthetic, illustrative data. */
const h = 3600000;
const base = Date.parse('2026-12-13T00:00:00Z');
const at = (hour: number) => new Date(base + hour * h);
const evidence: GoldenEvidence = {
  read: 'setup', readAt: at(0).toISOString(), from: at(-6).toISOString(), to: at(0).toISOString(), trades: 300, complete: true, setupAt: at(0).toISOString(),
  flow1h: { buyUsd: 1300, sellUsd: 1000, wallets: 60, twoWay: 6 }, flow6h: { buyUsd: 13000, sellUsd: 10000, wallets: 400, twoWay: 40 },
  entries: [{ wallet: 'W1', boughtUsd: 4000, soldUsd: 0, entryShare: 0.02 }, { wallet: 'W2', boughtUsd: 3500, soldUsd: 0, entryShare: 0.0175 }],
  holders: 5000, holderChange: 0.05,
};

describe('Golden evidence from trades', () => {
  const trade = (minutesAgo: number, wallet: string, kind: 'buy' | 'sell', usd: number) => ({ at: new Date(base - minutesAgo * 60000).toISOString(), wallet, kind, usd, tx: `${wallet}${minutesAgo}` });

  it('clean flow leaves two-way wallets out of the sums and counts them', () => {
    const flow = cleanFlow([trade(10, 'A', 'buy', 100), trade(20, 'A', 'sell', 90), trade(30, 'B', 'buy', 50), trade(40, 'C', 'sell', 20)], base - h);
    expect(flow).toEqual({ buyUsd: 50, sellUsd: 20, wallets: 3, twoWay: 1 });
    expect(flowEdge(flow)).toBeCloseTo(1.5);
    expect(flowEdge({ buyUsd: 10, sellUsd: 0, wallets: 1, twoWay: 0 })).toBe(Infinity);
    expect(flowEdge({ buyUsd: 0, sellUsd: 0, wallets: 1, twoWay: 1 })).toBeNull();
  });

  it('a large entry bought entryShare of the reserve and holds while it sold at most 1 − holdConviction', () => {
    const reserve = 100000;
    const big = m.golden.entryShare * reserve;
    const read = setupEvidence({
      trades: [trade(100, 'E1', 'buy', big), trade(90, 'E2', 'buy', big - 1), trade(80, 'E3', 'buy', big * 2), trade(70, 'E3', 'sell', big)],
      complete: true, from: new Date(base - 6 * h).toISOString(), to: new Date(base).toISOString(), reserveUsd: reserve, holders: null, at: new Date(base).toISOString(),
    });
    expect(read.entries.map((entry) => entry.wallet)).toEqual(['E3', 'E1']);
    expect(read.entries.map(entryHolds)).toEqual([false, true]);
    const later = holdEvidence({
      previous: read, trades: [{ ...trade(-10, 'E1', 'sell', big * (1 - m.golden.holdConviction) + 1), at: new Date(base + 10 * 60000).toISOString() }],
      complete: true, from: new Date(base).toISOString(), to: new Date(base + 15 * 60000).toISOString(), reserveChange: 0, at: new Date(base + 15 * 60000).toISOString(),
    });
    expect(later.read).toBe('hold');
    expect(later.entries.find((entry) => entry.wallet === 'E1')!.soldUsd).toBeGreaterThan(0);
    expect(entryHolds(later.entries.find((entry) => entry.wallet === 'E1')!)).toBe(false);
  });

  it('TRADE-03 does not replace a sold setup entry with a new follow-up buyer', () => {
    const atSetup = new Date(base).toISOString();
    const atHold = new Date(base + h).toISOString();
    const previous = { ...evidence, entries: [{ wallet: 'A', boughtUsd: 10000, soldUsd: 0, entryShare: 0.1 }] };
    const later = holdEvidence({
      previous, trades: [trade(-10, 'A', 'sell', 10000), trade(-20, 'B', 'buy', 100000)],
      complete: true, from: atSetup, to: atHold, at: atHold, reserveChange: 0,
    });
    expect(later.entries.map(({ wallet }) => wallet)).toEqual(['A']);
    expect(later.entries.filter(entryHolds)).toEqual([]);
  });

  it('holder change compares the newest reading with the newest one at least holderHours older', () => {
    const points = [{ t: base - 7 * h, holders: 100 }, { t: base - 6 * h, holders: 1000 }, { t: base - h, holders: 1020 }, { t: base, holders: 1030 }];
    expect(holderChange(points).holders).toBe(1030);
    expect(holderChange(points).change).toBeCloseTo(0.03, 10);
    expect(holderChange(points.slice(2)).change).toBeNull();
  });
});
