import { useEffect, useState, type ReactNode } from 'react';
import { Info } from 'lucide-react';
import { isMarked, segments } from '@shared/marks';
import { coingeckoImage, iconTimeoutMs } from '@shared/icons';
import type { State } from '@shared/types';
import { Hint } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

export const stateColor: Record<State, string> = {
  Golden: 'var(--golden)', Alive: 'var(--alive)', Declining: 'var(--declining)', Zombie: 'var(--zombie)', Dormant: 'var(--dormant)', Reviving: 'var(--reviving)', Unknown: 'var(--unknown)',
};

const palette = ['var(--healthy)', 'var(--dormant)', 'var(--golden)', 'var(--inflow)', 'var(--dead)', 'var(--draining)'];
/** Server icon route: the stored image, onchain metadata, or a monogram. */
export const tokenIcon = (mint: string) => `/api/tokens/${mint}/icon`;

export function TokenAvatar({ image, symbol, mint, size = 28, className }: { image: string | null; symbol: string; mint?: string; size?: number; className?: string }) {
  const color = palette[[...symbol].reduce((sum, char) => sum + char.charCodeAt(0), 0) % palette.length];
  // The stored image first, then the server icon route (onchain metadata or a monogram), then a local monogram.
  const sources = [coingeckoImage(image), mint ? tokenIcon(mint) : null].filter((value): value is string => !!value);
  const [failed, setFailed] = useState<string[]>([]);
  const [loaded, setLoaded] = useState<string | null>(null);
  const source = sources.find((value) => !failed.includes(value));
  // A host that never answers fires no error event, so a source that has not loaded in time counts as failed.
  useEffect(() => {
    if (!source || loaded === source) return;
    const timer = setTimeout(() => setFailed((list) => (list.includes(source) ? list : [...list, source])), iconTimeoutMs);
    return () => clearTimeout(timer);
  }, [source, loaded]);
  return source ? (
    <img src={source} alt="" width={size} height={size} decoding="async" referrerPolicy="no-referrer" onLoad={() => setLoaded(source)} onError={() => setFailed((list) => [...list, source])}
      className={cn('shrink-0 rounded-full bg-muted object-cover ring-1 ring-foreground/10', className)} style={{ width: size, height: size }} />
  ) : (
    <span className={cn('grid shrink-0 place-items-center rounded-full font-bold ring-1 ring-foreground/10', className)}
      style={{ width: size, height: size, fontSize: `max(${size * 0.38}px, var(--avatar-font-min, 0px))`, background: `color-mix(in srgb, ${color} 14%, transparent)`, color }}>
      {symbol.slice(0, 2).toUpperCase()}
    </span>
  );
}

export const chartTooltipAppearance = {
  contentStyle: { background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12, color: 'var(--foreground)' },
};

export function InfoTip({ children }: { children: ReactNode }) {
  return (
    <Hint trigger={
      <button type="button" className="inline-grid size-6 shrink-0 place-items-center rounded text-muted-foreground hover:text-foreground cursor-help pointer-coarse:size-8" aria-label="About this block">
        <Info className="size-[15px]" aria-hidden="true" />
      </button>
    }>
      {children}
    </Hint>
  );
}

export function Empty({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('grid place-items-center rounded-lg border border-dashed border-border/80 px-4 py-6 text-center text-[12.5px] text-muted-foreground', className)}>{children}</div>;
}

export function SolanaMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 20" className={cn('h-4 w-5', className)} aria-hidden>
      <defs>
        <linearGradient id="sol" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#9945ff" /><stop offset="1" stopColor="#14f195" /></linearGradient>
      </defs>
      <path d="M4 1h19l-3 4H1zM1 8h19l3 4H4zM4 15h19l-3 4H1z" fill="url(#sol)" />
    </svg>
  );
}

/** Generated text. The server marks every value it took from a snapshot; those values are set in full ink. */
export function Marked({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  if (!isMarked(text)) return <>{text}</>;
  return <>{segments(text).map((part, index) => (part.marked ? <strong key={index} className="font-semibold text-foreground num">{part.text}</strong> : <span key={index}>{part.text}</span>))}</>;
}

/** One titled block of a page. `id` is the anchor share links open. */
export function Section({ id, title, tip, note, action, children, className }: {
  id?: string; title: string; tip?: ReactNode; note?: ReactNode; action?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section id={id} className={cn('panel min-w-0 scroll-mt-20 p-4 sm:p-5', className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-1 text-[18px] font-bold tracking-[-0.01em]">{title}{tip && <InfoTip>{tip}</InfoTip>}</h2>
          {note && <p className="mt-0.5 text-[13px] text-muted-foreground">{note}</p>}
        </div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}
