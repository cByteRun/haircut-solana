import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { CartesianGrid, Cell, ReferenceArea, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip as ChartTooltip, XAxis, YAxis, ZAxis } from 'recharts';
import { solscanAccount } from '@shared/links';
import { methodology } from '@shared/methodology';
import { walletMapSide } from '@shared/participants';
import type { TokenCase, WhoGroup } from '@shared/types';
import { chartTooltipAppearance, Empty, Marked, Section } from '@/components/common';
import { SolscanText } from '@/components/external';
import { ShareButton } from '@/components/share';
import { useChartWidth } from '@/lib/chart-width';
import { count, dateTime, pct, shortAddress, signedPct, time, usd } from '@/lib/format';
import { cn } from '@/lib/utils';

/** The pool and wallet evidence behind a case. */

const whoGroups: Record<WhoGroup, { label: string; color: string }> = {
  entry: { label: 'Large entry held', color: 'var(--golden)' },
  buyOnly: { label: 'Bought only', color: 'var(--alive)' },
  twoWay: { label: 'Bought and sold', color: 'var(--dormant)' },
  sellOnly: { label: 'Sold only', color: 'var(--zombie)' },
};
const groupOrder: WhoGroup[] = ['entry', 'buyOnly', 'twoWay', 'sellOnly'];

function ReserveWaterfall({ data }: { data: TokenCase }) {
  const [chart, W] = useChartWidth<SVGSVGElement>(300);
  const flow = data.flow;
  if (!flow.from || flow.change == null || !data.meta.asOf) return null;
  const start = Date.parse(flow.from);
  const end = Date.parse(data.meta.asOf);
  const { t: times, reserve: values } = data.reserveHistory;
  if (values.length < 2) return null;
  const lo = Math.min(...values) * 0.97;
  const hi = Math.max(...values) * 1.01;
  const H = 150; const top = 14; const bottom = 18; const left = 53; const right = 53;
  const y = (value: number) => top + (1 - (value - lo) / Math.max(1e-9, hi - lo)) * (H - top - bottom);
  const events = data.liquiditySource === 'coingecko' ? data.liquidity.filter((event) => Date.parse(event.at) >= start && Date.parse(event.at) <= end) : [];
  const x = (t: number) => left + ((t - start) / Math.max(1, end - start)) * (W - left - right);
  return (
    <svg ref={chart} width="100%" height={H} viewBox={`0 0 ${W} ${H}`} className="block" role="img" aria-label={`Reserve ${usd(values[0])} ${dateTime(start)} UTC to ${usd(values.at(-1))} at ${dateTime(end)} UTC`}>
      <line x1={left - 4} x2={left + 4} y1={y(values[0])} y2={y(values[0])} stroke="currentColor" strokeOpacity={0.6} strokeWidth={2} />
      <text x={left - 6} y={y(values[0]) + 3} textAnchor="end" className="fill-muted-foreground text-xs num">{usd(values[0], 0)}</text>
      {values.slice(1).map((value, index) => {
        const before = values[index];
        const up = value >= before;
        const from = times[index];
        const to = times[index + 1];
        const width = x(to) - x(from);
        const yTop = y(Math.max(value, before));
        const height = Math.max(1.5, Math.abs(y(value) - y(before)));
        return (
          <g key={index}>
            <rect x={x(from) + width * 0.18} width={width * 0.64} y={yTop} height={height} rx={1.5} fill={up ? 'var(--inflow)' : 'var(--outflow)'}>
              <title>{`${dateTime(from)} – ${dateTime(to)} UTC: ${usd(before)} → ${usd(value)} (${signedPct(before ? value / before - 1 : null)})`}</title>
            </rect>
          </g>
        );
      })}
      <line x1={W - right - 4} x2={W - right + 4} y1={y(values.at(-1)!)} y2={y(values.at(-1)!)} stroke="currentColor" strokeWidth={2} />
      <text x={W - right + 6} y={y(values.at(-1)!) + 3} className="fill-foreground text-xs font-semibold num">{usd(values.at(-1), 0)}</text>
      {events.map((event) => (
        <path key={`${event.at}${event.tx}`} d={event.kind === 'add' ? `M${x(Date.parse(event.at))} 3 l3.5 6 h-7 z` : `M${x(Date.parse(event.at))} 9 l3.5 -6 h-7 z`}
          fill={event.kind === 'add' ? 'var(--inflow)' : 'var(--outflow)'}><title>{`${dateTime(event.at)} UTC · LP ${event.kind === 'add' ? 'add' : 'remove'} ${usd(Math.abs(event.usd))}`}</title></path>
      ))}
      <text x={left} y={H - 4} className="fill-muted-foreground text-xs">{W >= 430 ? dateTime(start) : time(start)} UTC</text>
      <text x={W - right} y={H - 4} textAnchor="end" className="fill-muted-foreground text-xs">{W >= 430 ? dateTime(end) : time(end)} UTC</text>
    </svg>
  );
}

export function ReserveSection({ data }: { data: TokenCase }) {
  const { flow } = data;
  return (
    <Section id="reserve" title="Pool reserve" action={flow.change != null && <ShareButton data={data} topic="liquidity" />}
      tip={`The main pool's USD reserve at each stored snapshot over about ${methodology.liquidityFlow.hours} hours. On an x·y=k pool the change splits into a price part and a depth part; depth is liquidity added or removed. It shows where USD entered or left, not why.`}
      note={flow.change == null ? 'Change unavailable: this pool has no stored reading about six hours earlier.' : <Marked text={flow.text[0]} />}>
      <ReserveWaterfall data={data} />
      {(flow.price != null || flow.depth != null) && (
        <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-3 text-[13px]">
          <div><dt className="text-muted-foreground">Reserve change</dt><dd className="text-[19px] font-semibold num">{signedPct(flow.change)}</dd></div>
          {flow.price != null && <div><dt className="text-muted-foreground">From price</dt><dd className="text-[19px] font-semibold num">{signedPct(flow.price)}</dd></div>}
          {flow.depth != null && <div><dt className="text-muted-foreground">From liquidity {flow.lp === 'removed' ? 'removed' : flow.lp === 'added' ? 'added' : 'moved'}</dt><dd className="text-[19px] font-semibold num">{signedPct(flow.depth)}</dd></div>}
        </dl>
      )}
    </Section>
  );
}

/**
 * Wallet map: each of the window's busiest wallets by its net side (sold only ← bought and sold → bought only) and its
 * window volume against the pool reserve. A swarm in the middle is wallets trading both ways; large points to the right
 * bought and kept. Observed trading; the map names no role.
 */
export function WalletMap({ data }: { data: TokenCase }) {
  const { who } = data;
  const reserve = who.reserveUsd;
  const rows = who.points.map((point) => {
    const volume = point.boughtUsd + point.soldUsd;
    const net = volume > 0 ? (point.boughtUsd - point.soldUsd) / volume : 0;
    return { ...point, volume, net, x: walletMapSide(net, point.wallet), y: reserve ? volume / reserve : volume };
  });
  const yLabel = reserve ? (value: number) => pct(value, value < 0.01 ? 2 : 1) : (value: number) => usd(value, 0);
  return (
    <Section id="wallet-map" title="Wallet map" action={rows.length >= 2 && <ShareButton data={data} topic="wallets" />}
      tip={`The ${methodology.strip.mapWallets} busiest wallets of the trade window. Across: bought minus sold, over the wallet's window volume. Up: the wallet's volume ${reserve ? 'as a share of the pool reserve' : 'in USD'}, log scale. Point size: window volume. A wallet is an address, not a person, and no role is named.`}
      note={who.window ? <>{count(who.window.wallets)} wallets traded {usd(who.window.volumeUsd)} from {dateTime(who.window.from)} to {dateTime(who.window.to)} UTC{who.window.complete ? '' : ' (sample)'}</> : 'Trades unavailable: CoinGecko returned none for this window.'}>
      <>
        {rows.length < 2 ? <p className="py-10 text-center text-[13px] text-muted-foreground">Too few wallets to map.</p> : <>
          <ResponsiveContainer width="100%" height={290}>
            <ScatterChart margin={{ top: 8, right: 8, bottom: 4, left: 0 }}>
              <CartesianGrid stroke="var(--border)" />
              <ReferenceArea x1={-methodology.traders.evenShare} x2={methodology.traders.evenShare} fill="var(--dormant)" fillOpacity={0.12} />
              <ReferenceLine x={0} stroke="var(--input)" strokeDasharray="3 3" />
              <XAxis type="number" dataKey="x" domain={[-1.1, 1.1]} ticks={[-1, -0.5, 0, 0.5, 1]} tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }} axisLine={false} tickLine={false}
                tickFormatter={(value: number) => (value === -1 ? 'Sold only' : value === 1 ? 'Bought only' : value === 0 ? 'Even' : '')} />
              <YAxis type="number" dataKey="y" scale="log" domain={['auto', 'auto']} tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }} axisLine={false} tickLine={false} width={46} tickFormatter={yLabel} />
              <ZAxis type="number" dataKey="volume" range={[18, 420]} />
              <ChartTooltip {...chartTooltipAppearance} cursor={{ strokeDasharray: '3 3' }}
                content={({ payload }) => {
                  const row = payload?.[0]?.payload as (typeof rows)[number] | undefined;
                  if (!row) return null;
                  return (
                    <div style={chartTooltipAppearance.contentStyle} className="px-2.5 py-1.5">
                      <p className="font-mono text-[12px] font-semibold">{shortAddress(row.wallet)}</p>
                      <p style={{ color: whoGroups[row.group].color }}>{whoGroups[row.group].label}</p>
                      <p className="num">Bought {usd(row.boughtUsd)} · Sold {usd(row.soldUsd)}</p>
                      <p className="num">{count(row.trades)} trades{reserve ? ` · ${pct(row.volume / reserve, 2)} of reserve` : ''}</p>
                    </div>
                  );
                }} />
              <Scatter data={rows} isAnimationActive={false} onClick={(point) => { const wallet = (point as unknown as { wallet?: string }).wallet; const href = wallet ? solscanAccount(wallet) : null; if (href) window.open(href, '_blank', 'noopener'); }} className="cursor-pointer">
                {rows.map((row) => <Cell key={row.wallet} fill={whoGroups[row.group].color} fillOpacity={0.7} stroke={whoGroups[row.group].color} />)}
              </Scatter>
            </ScatterChart>
          </ResponsiveContainer>
          <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[12px]">
            {groupOrder.map((key) => (
              <li key={key} className="flex items-center gap-1.5 text-muted-foreground"><span className="size-2.5 rounded-full" style={{ background: whoGroups[key].color }} />{whoGroups[key].label}
                <span className="num text-foreground">{count(rows.filter((row) => row.group === key).length)}</span></li>
            ))}
            <li className="ml-auto text-muted-foreground">Click a point to open the wallet on Solscan</li>
          </ul>
        </>}
      </>
    </Section>
  );
}

export function TopWallets({ data }: { data: TokenCase }) {
  const { traders } = data;
  const [all, setAll] = useState(false);
  const rows = all ? traders.rows : traders.rows.slice(0, 5);
  return (
    <Section id="top-wallets" title="Top wallets" note={<Marked text={traders.text[0]} />}>
      {!traders.rows.length ? <Empty>Trades unavailable for this window.</Empty> : <>
        <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full min-w-[720px] text-[12.5px]">
              <thead><tr className="text-[12px] text-muted-foreground">
                <th className="py-1 text-left font-normal">Wallet</th><th className="text-right font-normal">Bought</th><th className="text-right font-normal">Sold</th>
                <th className="text-right font-normal">Net</th><th className="text-right font-normal">Trades</th><th className="text-right font-normal">Share of volume</th><th className="pl-3 text-left font-normal">Group</th>{traders.holdersRead && <th className="pl-3 text-left font-normal">Holds now</th>}
              </tr></thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.wallet} className="border-t border-border">
                    <td className="py-1.5"><SolscanText href={solscanAccount(row.wallet)} className="font-mono text-[12px] hover:text-primary">{shortAddress(row.wallet)}</SolscanText></td>
                    <td className="text-right num text-alive">{usd(row.boughtUsd)}</td>
                    <td className="text-right num text-zombie">{usd(row.soldUsd)}</td>
                    <td className={cn('text-right num font-semibold', row.side === 'buy' ? 'text-alive' : row.side === 'sell' ? 'text-zombie' : 'text-muted-foreground')}>
                      {row.side === 'even' ? <span className="mr-1 rounded border border-border px-1 text-[12px] font-medium">≈ even</span> : null}{row.netUsd > 0 ? '+' : row.netUsd < 0 ? '−' : ''}{usd(Math.abs(row.netUsd))}</td>
                    <td className="text-right num text-muted-foreground">{count(row.buys)} / {count(row.sells)}</td>
                    <td className="text-right num">{pct(row.share)}</td>
                    <td className="pl-3 text-[12px]">{row.group === 'entry' ? <span className="rounded border border-golden/45 bg-golden/10 px-1.5 py-px font-semibold text-golden">Large entry held</span>
                      : row.group === 'twoWay' ? <span className="rounded border border-dormant/45 bg-dormant/10 px-1.5 py-px text-dormant">Two-way</span> : <span className="text-muted-foreground">One way</span>}</td>
                    {traders.holdersRead && <td className="pl-3 text-[12px]">{row.holder
                      ? <span className="inline-flex items-center gap-1 rounded-full border border-golden/40 bg-golden/10 px-2 py-0.5 text-golden">#{row.holder.rank ?? '–'} holder · {pct(row.holder.percentage != null ? row.holder.percentage / 100 : null)}{row.holder.valueUsd != null && <> · {usd(row.holder.valueUsd)}</>}</span>
                      : <span className="text-muted-foreground">Not in top 10</span>}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
        </div>
        {traders.rows.length > 5 && <button type="button" onClick={() => setAll(!all)} className="mt-2 min-h-11 cursor-pointer text-[14px] font-medium text-primary hover:underline">{all ? 'Show five' : `Show all ${traders.rows.length}`}</button>}
      </>}
    </Section>
  );
}

export function Evidence({ data }: { data: TokenCase }) {
  return (
    <Section id="evidence" title="Transactions and readings" note="The largest liquidity changes and trades behind this case, latest first.">
      {!data.evidence.length ? <Empty>No liquidity change or trade was read for this window.</Empty> : (
        <ul className="divide-y">
          {data.evidence.map((item, index) => (
            <li key={index} className="grid gap-x-4 gap-y-0.5 py-2.5 text-[13px] sm:grid-cols-[120px_130px_minmax(0,1fr)_auto]">
              <span className="text-muted-foreground num">{dateTime(item.at)}</span>
              <span className="font-medium">{item.kind}</span>
              <span className="text-foreground/85"><Marked text={item.detail} /></span>
              {item.url ? <a href={item.url} target="_blank" rel="noreferrer" className="inline-flex min-h-7 items-center gap-1 text-primary hover:underline pointer-coarse:min-h-10">Solscan <ArrowUpRight className="size-3.5" /></a>
                : <span className="text-muted-foreground">Stored snapshots</span>}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
