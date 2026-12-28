import { useState } from 'react';
import { CircleCheck, CircleHelp, Skull, TrendingDown } from 'lucide-react';
import { Link } from 'react-router';
import { haircutOf, saleEstimate } from '@shared/exit-cost';
import type { ExitCase, ExitStudy, Verdict } from '@shared/types';
import { Marked, TokenAvatar } from '@/components/common';
import { Input } from '@/components/ui/input';
import { useChartWidth } from '@/lib/chart-width';
import { pct } from '@/lib/format';
import { cn } from '@/lib/utils';

/** What a sale returns, in dollars: the one reading every screen leads with. */

export const verdicts: Record<Verdict, { label: string; color: string; icon: typeof Skull }> = {
  Healthy: { label: 'Healthy', color: 'var(--healthy)', icon: CircleCheck },
  Draining: { label: 'Draining / Trap', color: 'var(--draining)', icon: TrendingDown },
  Dead: { label: 'Dead / Zombie', color: 'var(--dead)', icon: Skull },
  Unknown: { label: 'Not enough data', color: 'var(--unknown)', icon: CircleHelp },
};

export const money = (value: number | null | undefined) => (value == null ? 'unavailable' : value > 0 && value < 0.5 ? '<$1' : `$${Math.round(value).toLocaleString('en-US')}`);

export function VerdictBadge({ verdict, className }: { verdict: Verdict; className?: string }) {
  const { label, color, icon: Icon } = verdicts[verdict];
  return <span className={cn('inline-flex items-center gap-1.5 text-[13px] font-semibold whitespace-nowrap', className)} style={{ color }}><Icon aria-hidden="true" className="size-4" />{label}</span>;
}

export const haircut = (sale: { saleUsd: number; returnUsd: number | null }) => { const cut = haircutOf(sale); return cut == null ? 'unavailable' : pct(cut, cut > 0 && cut < 0.1 ? 1 : 0); };

/** One sale at full width: solid is what comes back, striped is the haircut the pool keeps. */
export function CutBar({ value, of, className }: { value: number | null; of: number; className?: string }) {
  if (value == null) return <span className={cn('block rounded-[4px] bg-muted', className)} />;
  const kept = Math.max(0, Math.min(100, value / of * 100));
  return <span aria-hidden="true" className={cn('flex gap-[3px]', className)}>{kept > 0.3 && <span className="block h-full rounded-[4px] bg-[var(--kept)]" style={{ width: `${kept}%` }} />}{kept < 99.7 && <span className="cut block h-full min-w-[3px] flex-1 rounded-[4px]" />}</span>;
}

/** A labelled sale: its return in dollars over its cut. */
export function SaleBar({ label, value, of, strong }: { label: string; value: number | null; of: number; strong?: boolean }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1.5 text-[13px]">
      <span className={strong ? 'font-medium' : 'text-muted-foreground'}>{label}</span>
      <span className={cn('num', strong ? 'text-[17px] font-semibold' : 'font-medium')}>{money(value)}</span>
      <CutBar value={value} of={of} className={cn('col-span-2', strong ? 'h-4' : 'h-2')} />
    </div>
  );
}

export function CaseBars({ read }: { read: ExitCase }) {
  return (
    <div className="grid gap-3.5">
      {read.before && <SaleBar label={`${Math.round(read.before.hours)}h earlier`} value={read.before.sale.returnUsd} of={read.now.saleUsd} />}
      <SaleBar strong label="At this snapshot" value={read.now.returnUsd} of={read.now.saleUsd} />
      {read.baseline && <SaleBar label={`Median of ${read.baseline.pools} active Solana pools`} value={read.baseline.medianUsd} of={read.now.saleUsd} />}
    </div>
  );
}

const cell = 7;
const step = cell + 2;

/**
 * Every pool of the study as one square, placed by what the same sale returns: active pools stack up from the axis, dead
 * pools hang below it. Position separates the groups, so colour is never the only cue.
 */
export function PoolStrip({ study }: { study: ExitStudy }) {
  const [box, width] = useChartWidth<HTMLDivElement>(900);
  const [hover, setHover] = useState<{ key: string; bin: number } | null>(null);
  const bins = width < 620 ? 10 : 20;
  const binWidth = width / bins;
  const columns = Math.max(1, Math.floor((binWidth - 6) / step));
  const counts = (key: 'active' | 'dead') => {
    const list = Array.from({ length: bins }, () => 0);
    for (const value of study.groups.find((group) => group.key === key)?.returns ?? []) list[Math.min(bins - 1, Math.floor(value / study.saleUsd * bins))]++;
    return list;
  };
  const groups = { active: counts('active'), dead: counts('dead') };
  const rows = (list: number[]) => Math.ceil(Math.max(1, ...list) / columns);
  const up = rows(groups.active) * step + 6;
  const down = rows(groups.dead) * step + 6;
  const axis = 26;
  const height = up + axis + down;
  const edge = (bin: number) => money(study.saleUsd / bins * bin);
  const shown = hover && { ...hover, n: groups[hover.key as 'active' | 'dead'][hover.bin], total: study.groups.find((group) => group.key === hover.key)!.pools };
  return (
    <figure className="min-w-0">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-6 gap-y-1 text-[13px]">
        {study.groups.map((group) => (
          <span key={group.key} className="flex items-center gap-2"><span aria-hidden="true" className="size-2.5 rounded-[2px]" style={{ background: group.key === 'active' ? 'var(--healthy)' : 'var(--dead)' }} />
            <span className="font-medium">{group.pools} {group.label.toLowerCase()}</span> <span className="text-muted-foreground">{group.key === 'active' ? 'above' : 'below'} the line, median {money(group.medianUsd)}</span></span>
        ))}
        <span className="text-muted-foreground sm:ml-auto" aria-live="polite">{shown ? `${shown.n} of ${shown.total} ${shown.key} pools return ${edge(shown.bin)} to ${edge(shown.bin + 1)}` : 'One square is one pool'}</span>
      </div>
      <div ref={box} className="min-w-0">
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block max-w-full" role="img"
          aria-label={study.groups.map((group) => `${group.label}: ${group.pools} pools, median return ${money(group.medianUsd)}, ${group.underHalf} return less than half`).join('. ')} onMouseLeave={() => setHover(null)}>
          {(['active', 'dead'] as const).map((key) => groups[key].map((n, bin) => (
            <g key={`${key}${bin}`} onMouseEnter={() => setHover({ key, bin })}>
              <rect x={bin * binWidth} y={key === 'active' ? 0 : up + axis} width={binWidth} height={key === 'active' ? up : down} fill={hover?.key === key && hover.bin === bin ? 'var(--muted)' : 'transparent'} />
              {Array.from({ length: n }, (_, index) => {
                const x = bin * binWidth + 3 + (index % columns) * step;
                const row = Math.floor(index / columns);
                return <rect key={index} x={x} y={key === 'active' ? up - 4 - cell - row * step : up + axis + 4 + row * step} width={cell} height={cell} rx={1.5} fill={key === 'active' ? 'var(--healthy)' : 'var(--dead)'} />;
              })}
            </g>
          )))}
          <line x1={0} x2={width} y1={up} y2={up} stroke="var(--border)" />
          <line x1={0} x2={width} y1={up + axis} y2={up + axis} stroke="var(--border)" />
          {[0, 0.25, 0.5, 0.75, 1].map((at) => (
            <text key={at} x={at * width} y={up + 17} textAnchor={at === 0 ? 'start' : at === 1 ? 'end' : 'middle'} className="fill-muted-foreground text-[12px] num">
              {at === 0 ? 'returns $0' : money(study.saleUsd * at)}
            </text>
          ))}
        </svg>
      </div>
      <figcaption className="mt-3 max-w-[95ch] text-[12.5px] leading-relaxed text-muted-foreground"><Marked text={study.scope} /></figcaption>
    </figure>
  );
}

export const casePath = (read: Pick<ExitCase, 'mint' | 'snapshotId'>) => `/case/${read.mint}${read.snapshotId != null ? `?snapshot=${read.snapshotId}` : ''}`;

/** One ready case: the return six hours earlier, now, and where it stands against the baseline. */
export function CaseRow({ read }: { read: ExitCase }) {
  return (
    <li>
      <Link to={casePath(read)} className="group grid items-center gap-x-5 gap-y-2 px-4 py-4 transition-colors hover:bg-accent/60 sm:px-5 md:grid-cols-[minmax(150px,1fr)_260px_minmax(0,1.5fr)]">
        <span className="flex min-w-0 items-center gap-3">
          <TokenAvatar image={read.image} symbol={read.symbol} mint={read.mint} size={36} />
          <span className="min-w-0"><span className="block truncate text-[15px] font-semibold group-hover:underline">${read.symbol.toUpperCase()}</span><VerdictBadge verdict={read.verdict} className="text-[12px]" /></span>
        </span>
        <span className="flex items-baseline gap-2 num">
          {read.before && <span className="text-[15px] text-muted-foreground">{money(read.before.sale.returnUsd)} →</span>}
          <span className="font-display text-[26px] leading-none font-bold tracking-tight">{money(read.now.returnUsd)}</span><span className="text-[13px] font-medium text-[var(--dead)]">{haircut(read.now)} haircut</span>
        </span>
        <span className="min-w-0 text-[13px] leading-snug text-muted-foreground"><span className="block text-foreground/90"><Marked text={read.why} /></span>
          {read.baseline && <span className="mt-0.5 block num">Worse than {read.baseline.better} of {read.baseline.pools} active pools</span>}</span>
      </Link>
    </li>
  );
}

const ladder = [100, 1000, 10000];

/** The same formula for a size the reader types, computed in the browser: nothing is sent. */
export function SaleCalculator({ read }: { read: ExitCase }) {
  const [text, setText] = useState('5000');
  const size = Math.min(1e9, Number(text.replace(/[^\d.]/g, '')) || 0);
  if (read.now.returnUsd == null) return null;
  const mine = size > 0 ? saleEstimate(read.dex, read.reserveUsd, size) : null;
  return (
    <div>
      <label className="block text-[13px] font-medium" htmlFor="sale-size">Your position</label>
      <div className="mt-1.5 flex items-center gap-2"><span aria-hidden="true" className="text-muted-foreground">$</span>
        <Input id="sale-size" inputMode="decimal" value={text} onChange={(event) => setText(event.target.value)} className="h-11 max-w-[160px] text-[16px] num" autoComplete="off" /></div>
      <p className="mt-3 text-[13px] text-muted-foreground" aria-live="polite">{mine?.returnUsd != null
        ? <>returns <strong className="text-[22px] font-semibold text-foreground num">{money(mine.returnUsd)}</strong><br />a haircut of <span className="font-medium text-[var(--dead)]">{haircut(mine)}</span></> : 'Enter a size in dollars.'}</p>
      <table className="mt-4 w-full text-[13px] num">
        <thead><tr className="text-left text-muted-foreground"><th className="py-1 font-normal">Sell</th><th className="font-normal">Returns</th><th className="text-right font-normal">Haircut</th></tr></thead>
        <tbody>{ladder.map((amount) => {
          const sale = saleEstimate(read.dex, read.reserveUsd, amount);
          return <tr key={amount} className="border-t"><td className="py-1.5">{money(amount)}</td><td className="font-medium">{money(sale.returnUsd)}</td><td className="text-right">{haircut(sale)}</td></tr>;
        })}</tbody>
      </table>
    </div>
  );
}
