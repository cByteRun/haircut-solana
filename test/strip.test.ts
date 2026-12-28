import { describe, expect, it } from 'vitest';
import { methodology as m } from '../shared/methodology.ts';
import { plain } from '../shared/marks.ts';
import type { Trade } from '../shared/types.ts';
import { groupOf, whoTrades } from '../server/lifecycle/strip.ts';

/** Decision strip rules, docs/ARCHITECTURE.md#wallets-in-the-trade-window. All trades and counts here are synthetic. */
const trade = (wallet: string, kind: 'buy' | 'sell', usd: number, minute = 0): Trade =>
  ({ wallet, kind, usd, at: new Date(Date.UTC(2026, 11, 15, 10, minute)).toISOString(), tx: `${wallet}${minute}${kind}` } as Trade);

describe('whoTrades', () => {
  it('groups a large entry before both sides, by the Golden rule', () => {
    const reserve = 10000;
    expect(groupOf({ bought: m.golden.entryShare * reserve, sold: 0, buys: 1, sells: 0 }, reserve)).toBe('entry');
    expect(groupOf({ bought: m.golden.entryShare * reserve, sold: m.golden.entryShare * reserve, buys: 1, sells: 1 }, reserve)).toBe('twoWay');
    expect(groupOf({ bought: 10, sold: 0, buys: 1, sells: 0 }, reserve)).toBe('buyOnly');
    expect(groupOf({ bought: 0, sold: 10, buys: 0, sells: 1 }, reserve)).toBe('sellOnly');
  });

  it('names the group that made at least strip.leadShare of the volume', () => {
    const trades = [trade('a', 'buy', 60), trade('a', 'sell', 60, 1), trade('b', 'buy', 40, 2), trade('c', 'sell', 40, 3)];
    const who = whoTrades({ trades, reserveUsd: 1e6, complete: true, seed: 's' });
    expect(who.verdict).toBe('Both sides');
    expect(who.groups.find((group) => group.key === 'twoWay')!.share).toBeCloseTo(0.6);
    expect(who.groups.reduce((sum, group) => sum + group.share, 0)).toBeCloseTo(1);
    expect(plain(who.text[0])).toMatch(/60% of the \$200 traded/);
  });

  it('reads Mixed below strip.leadShare and Not read without trades', () => {
    const trades = [trade('a', 'buy', 45), trade('b', 'sell', 35, 1), trade('c', 'buy', 10, 2), trade('c', 'sell', 10, 3)];
    expect(whoTrades({ trades, reserveUsd: 1e6, complete: true, seed: 's' }).verdict).toBe('Mixed');
    const none = whoTrades({ trades: [], reserveUsd: 1e6, complete: false, seed: 's' });
    expect(none.verdict).toBe('Not read');
    expect(none.text).toHaveLength(1);
  });

  it('keeps at most strip.mapWallets wallets for the map, busiest first', () => {
    const trades = Array.from({ length: m.strip.mapWallets + 10 }, (_, index) => trade(`w${index}`, 'buy', index + 1, index % 60));
    const who = whoTrades({ trades, reserveUsd: 1e6, complete: true, seed: 's' });
    expect(who.points).toHaveLength(m.strip.mapWallets);
    expect(who.points[0].boughtUsd).toBe(m.strip.mapWallets + 10);
  });
});
