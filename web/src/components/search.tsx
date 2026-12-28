import { useId, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { useNavigate } from 'react-router';
import { TokenAvatar } from '@/components/common';
import { VerdictBadge } from '@/components/exit';
import { Input } from '@/components/ui/input';
import { useSearch } from '@/lib/api';
import { cn } from '@/lib/utils';

/** Finds a token by symbol, name or mint. Any Solana mint opens a case, in the snapshot or read live. */
export function TokenSearch({ autoFocus, onDone, inline }: { autoFocus?: boolean; onDone?: () => void; inline?: boolean }) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [focused, setFocused] = useState(false);
  const navigate = useNavigate();
  const id = useId();
  const index = useSearch(focused || !!query);
  const text = query.trim();
  const isMint = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text);
  const results = useMemo(() => {
    const list = index.data ?? [];
    const q = text.toLowerCase();
    if (!q) return list.filter((row) => row.trendingRank != null).sort((a, b) => a.trendingRank! - b.trendingRank!).slice(0, 6);
    const rank = (symbol: string) => (symbol === q ? 0 : symbol.startsWith(q) ? 1 : 2);
    return list.filter((row) => row.symbol.toLowerCase().includes(q) || row.name.toLowerCase().includes(q) || row.mint === text || (isMint && text.startsWith(row.pool)))
      .sort((a, b) => rank(a.symbol.toLowerCase()) - rank(b.symbol.toLowerCase())).slice(0, 8);
  }, [index.data, text, isMint]);
  const options = [...results.map((row) => row.mint), ...(isMint && !results.some((row) => row.mint === text) ? [text] : [])];
  const go = (mint: string | undefined) => { if (!mint) return; setQuery(''); setFocused(false); onDone?.(); navigate(`/case/${mint}`); };
  const open = !inline || focused;
  return (
    <div className="relative" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
      <Search aria-hidden="true" className="pointer-events-none absolute left-4 size-4 text-muted-foreground" style={{ top: inline ? 20 : 14 }} />
      <Input autoFocus={autoFocus} value={query} role="combobox" aria-expanded={open && options.length > 0} aria-controls={id} aria-activedescendant={open && options[active] ? `${id}-${active}` : undefined}
        aria-label="Search a token or paste a Solana mint" placeholder="Token symbol or Solana mint" autoComplete="off" spellCheck={false} className={cn('pl-11 text-[16px]', inline ? 'h-14 bg-card text-[17px]' : 'h-11')}
        onFocus={() => setFocused(true)} onChange={(event) => { setQuery(event.target.value); setActive(0); setFocused(true); }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') { event.preventDefault(); go(options[active]); }
          if (event.key === 'ArrowDown') { event.preventDefault(); setActive((at) => Math.min(options.length - 1, at + 1)); }
          if (event.key === 'ArrowUp') { event.preventDefault(); setActive((at) => Math.max(0, at - 1)); }
          if (event.key === 'Escape' && inline) setFocused(false);
        }} />
      {open && (
        <div id={id} role="listbox" aria-label="Tokens" className={cn('grid gap-0.5 overflow-y-auto scrollbar-thin', inline ? 'absolute inset-x-0 top-15 z-30 max-h-[360px] rounded-lg border bg-popover p-1.5 shadow-xl' : 'mt-2 max-h-[380px]')}>
          {index.isPending && <p className="px-2 py-3 text-[13px] text-muted-foreground">Loading tokens…</p>}
          {index.error && !isMint && <p className="px-2 py-3 text-[13px]">Token list unavailable. Paste a mint to open its case.</p>}
          {index.data && !options.length && <p className="px-2 py-3 text-[13px] text-muted-foreground">No token in the snapshot matches. Paste its mint to read it live.</p>}
          {options.map((mint, at) => {
            const row = results[at];
            return (
              <button key={mint} id={`${id}-${at}`} type="button" role="option" aria-selected={at === active} tabIndex={-1} onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setActive(at)} onClick={() => go(mint)}
                className={cn('flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 text-left', at === active && 'bg-accent')}>
                {row ? <><TokenAvatar image={null} mint={row.mint} symbol={row.symbol} size={26} /><span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-medium">{row.symbol}</span><span className="block truncate text-[12px] text-muted-foreground">{row.name}</span></span><VerdictBadge verdict={row.verdict} className="text-[12px]" /></>
                  : <span className="truncate text-[14px]">Read {mint} live</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
