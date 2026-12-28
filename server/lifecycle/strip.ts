import { methodology as m } from '../../shared/methodology.ts';
import type { AnswerTone, Trade, WhoGroup, WhoTrades, WhoVerdict } from '../../shared/types.ts';
import { say, slot } from '../copy/render.ts';

/**
 * Who made the trade window's volume, by what each wallet did in it. Describes observed trading and names no role.
 * docs/ARCHITECTURE.md#wallets-in-the-trade-window.
 */

const groupName: Record<WhoGroup, string> = {
  entry: 'wallets that bought a large entry and held',
  buyOnly: 'wallets that only bought',
  twoWay: 'wallets that bought and sold',
  sellOnly: 'wallets that only sold',
};
const verdictOf: Record<WhoGroup, [WhoVerdict, AnswerTone]> = {
  entry: ['Large entries held', 'firm'], buyOnly: ['Bought only', 'neutral'], twoWay: ['Both sides', 'weak'], sellOnly: ['Sold only', 'watch'],
};

/** The group of one wallet in the window. A large entry is the Golden rule's; it is checked before both sides. */
export function groupOf(row: { bought: number; sold: number; buys: number; sells: number }, reserveUsd: number | null): WhoGroup {
  if (reserveUsd && row.bought >= m.golden.entryShare * reserveUsd && row.sold <= (1 - m.golden.holdConviction) * row.bought) return 'entry';
  if (row.buys > 0 && row.sells > 0) return 'twoWay';
  return row.buys > 0 ? 'buyOnly' : 'sellOnly';
}

export function whoTrades({ trades, reserveUsd, complete, seed }: {
  trades: Trade[]; reserveUsd: number | null; complete: boolean; seed: string;
}): WhoTrades {
  const key = `${seed}|who`;
  if (!trades.length) {
    return {
      verdict: 'Not read', code: 'WHO_NONE', tone: 'none', groups: [], window: null, points: [], reserveUsd,
      text: [say('WHO_NONE', 'autopsy_strip', {}, key)].filter((line): line is string => !!line),
    };
  }
  const byWallet = new Map<string, { bought: number; sold: number; buys: number; sells: number }>();
  for (const trade of trades) {
    const row = byWallet.get(trade.wallet) ?? { bought: 0, sold: 0, buys: 0, sells: 0 };
    if (trade.kind === 'buy') { row.bought += trade.usd; row.buys++; } else { row.sold += trade.usd; row.sells++; }
    byWallet.set(trade.wallet, row);
  }
  const volume = trades.reduce((sum, trade) => sum + trade.usd, 0);
  const wallets = [...byWallet].map(([wallet, row]) => ({ wallet, ...row, group: groupOf(row, reserveUsd) }));
  const groups = (['entry', 'buyOnly', 'twoWay', 'sellOnly'] as const).map((group) => {
    const members = wallets.filter((row) => row.group === group);
    const usd = members.reduce((sum, row) => sum + row.bought + row.sold, 0);
    return { key: group, usd, share: volume > 0 ? usd / volume : 0, wallets: members.length };
  });
  const ranked = [...groups].sort((a, b) => b.usd - a.usd);
  const [lead, second] = ranked;
  const leads = lead.share >= m.strip.leadShare;
  const [verdict, tone] = leads ? verdictOf[lead.key] : ['Mixed' as const, 'neutral' as const];
  const times = trades.map((trade) => Date.parse(trade.at));
  const window = {
    from: new Date(Math.min(...times)).toISOString(), to: new Date(Math.max(...times)).toISOString(),
    trades: trades.length, wallets: byWallet.size, volumeUsd: volume, complete,
  };
  const entries = groups[0].wallets;
  const text = [
    leads
      ? say('WHO_LEAD', 'autopsy_strip', {
        lead_share: slot.pct(lead.share), volume: slot.usd(volume), from: slot.time(window.from), lead: slot.text(groupName[lead.key]),
        lead_wallets: slot.count(lead.wallets), wallets: slot.count(byWallet.size),
      }, key)
      : say('WHO_MIXED', 'autopsy_strip', {
        lead_min: slot.pct(m.strip.leadShare), volume: slot.usd(volume), from: slot.time(window.from),
        lead: slot.text(groupName[lead.key]), lead_share: slot.pct(lead.share), second: slot.text(groupName[second.key]), second_share: slot.pct(second.share),
      }, key),
    entries ? say('WHO_ENTRIES', 'autopsy_strip', { entries: slot.count(entries), entry_share: slot.pct(m.golden.entryShare), hold_conviction: slot.pct(m.golden.holdConviction) }, key) : null,
  ].filter((line): line is string => !!line);
  const points = [...wallets].sort((a, b) => (b.bought + b.sold) - (a.bought + a.sold)).slice(0, m.strip.mapWallets)
    .map((row) => ({ wallet: row.wallet, boughtUsd: row.bought, soldUsd: row.sold, trades: row.buys + row.sells, group: row.group }));
  return { verdict, code: leads ? 'WHO_LEAD' : 'WHO_MIXED', tone, text, groups, window, points, reserveUsd };
}
