import coinGeckoMark from '@/assets/providers/coingecko.png?inline';
import geckoTerminalMark from '@/assets/providers/geckoterminal.png?inline';
import solscanMark from '@/assets/providers/solscan.png?inline';
import { tokenLinks, type LinkKey } from '@shared/links';
import { cn } from '@/lib/utils';

/**
 * Where to go next for one token: the main pool's chart and trades on GeckoTerminal, the mint on Solscan and, when
 * CoinGecko lists the coin, its CoinGecko page. The URLs come from `shared/links.ts`, which offers a link only when it
 * resolves to this token's page; an unavailable one is drawn disabled and its tooltip says to check it by hand.
 * Interface copy only.
 */

const look: Record<LinkKey, string> = {
  gt: 'text-[var(--gecko)] hover:bg-accent',
  solscan: 'text-[var(--solscan)] hover:bg-accent',
  cg: 'text-[var(--gecko)] hover:bg-accent',
};

const providerMarks: Record<LinkKey, string> = { gt: geckoTerminalMark, solscan: solscanMark, cg: coinGeckoMark };

export function ProviderMark({ provider, size = 16 }: { provider: LinkKey; size?: number }) {
  return <img src={providerMarks[provider]} alt="" width={size} height={size} className="shrink-0" />;
}

type TokenSources = { mint: string; pool?: string | null; coingeckoId?: string | null; className?: string };


export function ExternalButtons({ mint, pool, coingeckoId, className, compact = false }: TokenSources & { compact?: boolean }) {
  const buttonClass = cn(
    'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md border bg-background/40 font-semibold transition-colors',
    compact ? 'min-h-7 min-w-7 px-1.5 text-[12px]' : 'min-h-10 min-w-10 px-2.5 text-[13px] pointer-coarse:min-h-11 pointer-coarse:min-w-11',
  );
  return (
    <span className={cn('inline-flex items-center gap-1.5', compact ? 'flex-nowrap' : 'flex-wrap', className)}>
      {tokenLinks(mint, pool, coingeckoId).map(({ key, href, title, missing, label }) => {
        const content = <><ProviderMark provider={key} size={compact ? 14 : 18} />{!compact && <span className="hidden sm:inline">{label}</span>}</>;
        return href ? (
          <a key={key} href={href} target="_blank" rel="noreferrer" title={title} aria-label={title}
            onClick={(event) => event.stopPropagation()} className={cn(buttonClass, look[key])}>
            {content}
          </a>
        ) : (
          <span key={key} role="link" aria-disabled="true" title={`${title}. ${missing}`} aria-label={`${title}. ${missing}`} data-link={key}
            onClick={(event) => event.stopPropagation()}
            className={cn(buttonClass, 'cursor-not-allowed border-dashed text-muted-foreground opacity-60')}>
            {content}{!compact && <span className="hidden text-[12px] font-normal sm:inline">· unavailable</span>}
          </span>
        );
      })}
    </span>
  );
}


/** Account addresses stay visible as evidence at every viewport width. */
export function SolscanText({ href, children, className }: { href: string | null; children: string; className?: string }) {
  if (!href) return <span className={className} title="Invalid Solana address">{children}</span>;
  return (
    <a href={href} target="_blank" rel="noreferrer" aria-label={`Open ${children} on Solscan`}
      className={cn('inline-flex min-h-7 items-center gap-1.5 pointer-coarse:min-h-10', className)}>
      {children}<ProviderMark provider="solscan" size={14} />
      <span className="hidden font-sans sm:inline">Solscan</span>
    </a>
  );
}
