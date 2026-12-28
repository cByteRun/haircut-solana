import { useId } from 'react';
import { cn } from '@/lib/utils';

/**
 * One sale as a coin, the shape of the logo: the slice is the haircut, and its area is the exact share that does not
 * come back. Plain SVG, so it draws with or without the animation around it.
 */

/** The blade meets the coin this long after the press. The dollars start to fall on the same beat. */
export const impactMs = 520;

const R = 100;
/** The edge is the face repeated close enough together to read as solid. */
const edgeSteps = Array.from({ length: 12 }, (_, index) => 6 - index / 2);

/** Distance from the centre to the cut that leaves `share` of the disc beyond it. */
function cutAt(share: number) {
  if (share <= 0) return R;
  if (share >= 1) return -R;
  let low = 0;
  let high = 2 * Math.PI;
  for (let step = 0; step < 40; step++) {
    const angle = (low + high) / 2;
    if ((angle - Math.sin(angle)) / (2 * Math.PI) < share) low = angle; else high = angle;
  }
  return R * Math.cos((low + high) / 4);
}

/** The two parts of the disc, with the cut facing right. Rotated by -45° they match the logo. */
export function coinParts(share: number) {
  const d = cutAt(share);
  const h = Math.sqrt(Math.max(0, R * R - d * d));
  const disc = `M${-R} 0A${R} ${R} 0 1 1 ${R} 0A${R} ${R} 0 1 1 ${-R} 0Z`;
  return {
    d, h,
    kept: share <= 0 ? disc : share >= 1 ? '' : `M${d} ${h}A${R} ${R} 0 ${share < 0.5 ? 1 : 0} 1 ${d} ${-h}Z`,
    cut: share >= 1 ? disc : share <= 0 ? '' : `M${d} ${-h}A${R} ${R} 0 ${share > 0.5 ? 1 : 0} 1 ${d} ${h}Z`,
  };
}

export interface CoinProps {
  /** Share that comes back, 0 to 1. */
  kept: number;
  /** How far the slice has moved away, 1 at rest. */
  apart?: number;
  /** 0: the slice still looks like the coin. 1: it is striped, lost. */
  lost?: number;
  label?: string;
  sublabel?: string;
  /** A dashed line at another share, for a guess or an earlier reading. */
  mark?: number | null;
  /** Turn of the slice in degrees while it flies. */
  spin?: number;
  className?: string;
}

export function Coin({ kept, apart = 1, lost = 1, label, sublabel, mark, spin = 0, className }: CoinProps) {
  const id = useId();
  const share = 1 - kept;
  const parts = coinParts(share);
  const line = mark == null ? null : coinParts(1 - mark);
  const face = (ink: string) => (
    <g transform="rotate(45)">
      <circle r={86} fill="none" style={{ stroke: ink }} strokeOpacity={0.35} strokeWidth={1.5} strokeDasharray="1.5 4" />
      {label && <text y={sublabel ? 10 : 16} textAnchor="middle" style={{ fill: ink }} className="font-display" fontSize={label.length > 5 ? 46 : 52} fontWeight={800} letterSpacing={-2}>{label}</text>}
      {sublabel && <text y={36} textAnchor="middle" style={{ fill: ink }} fillOpacity={0.9} fontSize={15} fontWeight={600}>{sublabel}</text>}
    </g>
  );
  // The edge hangs straight down on the page, which is this direction inside the turned group.
  const edge = (path: string, fill: string) => edgeSteps.map((depth) => <path key={depth} d={path} transform={`translate(${-depth} ${depth})`} style={{ fill }} />);
  const away = 9 * apart;
  return (
    <svg viewBox="-128 -128 256 256" className={cn('block overflow-visible', className)} aria-hidden="true">
      <defs>
        <pattern id={`${id}s`} width="11" height="11" patternUnits="userSpaceOnUse"><rect width="11" height="11" style={{ fill: 'var(--cut-soft)' }} /><rect width="5.5" height="11" style={{ fill: 'var(--cut)' }} /></pattern>
        <clipPath id={`${id}k`}><path d={parts.kept || 'M0 0'} /></clipPath>
        <clipPath id={`${id}c`}><path d={parts.cut || 'M0 0'} /></clipPath>
      </defs>
      <g transform="rotate(-45)">
        {parts.kept && <>{edge(parts.kept, 'var(--kept-edge)')}<path d={parts.kept} style={{ fill: 'var(--kept)' }} /><g clipPath={`url(#${id}k)`}>{face('var(--coin-ink)')}</g></>}
        {parts.cut && (
          <g transform={`translate(${away} 0) rotate(${spin} ${(parts.d + R) / 2} 0)`}>
            {edge(parts.cut, lost > 0.5 ? 'var(--cut-edge)' : 'var(--kept-edge)')}
            <path d={parts.cut} fill={`url(#${id}s)`} />
            <path d={parts.cut} style={{ fill: 'var(--kept)' }} opacity={1 - lost} />
            <g clipPath={`url(#${id}c)`}>{face(lost > 0.5 ? 'var(--cut-ink)' : 'var(--coin-ink)')}</g>
          </g>
        )}
        {line && mark! < 1 && mark! > 0 && <line x1={line.d} x2={line.d} y1={-line.h - 14} y2={line.h + 14} style={{ stroke: 'var(--foreground)' }} strokeWidth={2.5} strokeDasharray="7 5" />}
      </g>
    </svg>
  );
}

/** The same coin for a crowd: two flat parts, moved by CSS. */
export function MiniCoin({ kept, delay }: { kept: number; delay: number }) {
  const parts = coinParts(1 - kept);
  return (
    <svg viewBox="-125 -125 250 250" className="block w-full overflow-visible" aria-hidden="true">
      <g transform="rotate(-45)"><path d={parts.kept || 'M0 0'} style={{ fill: 'var(--kept)' }} /><path d={parts.cut || 'M0 0'} className="mini-cut" style={{ transitionDelay: `${delay}ms` }} /></g>
    </svg>
  );
}
