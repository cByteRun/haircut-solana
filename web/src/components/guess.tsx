import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from 'react';
import { ArrowRight, ExternalLink, RotateCcw } from 'lucide-react';
import { Link } from 'react-router';

import { methodology } from '@shared/methodology';
import type { CasesView, SaleEstimate } from '@shared/types';
import { Coin, impactMs } from '@/components/coin';
import { casePath, haircut, money } from '@/components/exit';
import { Button } from '@/components/ui/button';
import { attributedPost, dateTime } from '@/lib/format';

/** The hook: guess what a sale returns, sell, and watch the coin get cut. Real tokens, the product's own estimate. */

const CutPlayer = lazy(() => import('@/components/cut-scene'));

type Round = { ticker: string; sale: SaleEstimate & { returnUsd: number }; at: string; path: string; established: boolean };

/** Up to four ready cases with one established token in the middle, so a full return is among the answers. */
export function rounds(data: CasesView): Round[] {
  const priced = (sale: SaleEstimate): sale is Round['sale'] => sale.returnUsd != null;
  const cases = data.cases.flatMap((read): Round[] => (priced(read.now) ? [{ ticker: `$${read.symbol.toUpperCase()}`, sale: read.now, at: read.asOf, path: casePath(read), established: false }] : [])).slice(0, 4);
  const control = data.controls.flatMap((read): Round[] => (priced(read.sale) ? [{ ticker: `$${read.symbol.toUpperCase()}`, sale: read.sale, at: read.recordedAt, path: `/case/${read.mint}`, established: true }] : []))[0];
  return cases.length && control ? [...cases.slice(0, 2), control, ...cases.slice(2)] : cases;
}

/** Short enough that the link to the page always fits in a post on X. */
export function guessPost({ saleUsd, tokens, miss, worst }: { saleUsd: number; tokens: number; miss: number; worst: Round }, link: string) {
  return attributedPost([
    `I guessed what ${money(saleUsd)} of ${tokens} Solana tokens sells for. Off by ${money(miss)} a token.`,
    `${worst.ticker}: an estimated ${money(worst.sale.returnUsd)} back, read ${dateTime(worst.at)} UTC.`,
    'Your guess?',
  ], link);
}

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Runs the figure down from the sale to the return, starting when the blade lands. */
function Falling({ from, to }: { from: number; to: number }) {
  const [value, setValue] = useState(() => (still() ? to : from));
  useEffect(() => {
    if (still()) return;
    let frame = 0;
    const start = performance.now() + impactMs;
    const tick = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - start) / 650));
      setValue(from + (to - from) * (1 - (1 - t) ** 4));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [from, to]);
  return <span aria-hidden="true">{money(value)}</span>;
}

const layout = 'grid items-center gap-x-12 gap-y-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]';
const coinBox = 'mx-auto aspect-square w-[min(74vw,38svh)] lg:order-2 lg:w-[min(100%,68svh)]';

function Hook({ saleUsd }: { saleUsd: number }) {
  return <h1 className="text-[clamp(2.6rem,1.4rem+5.2vw,5.75rem)] leading-[0.95] font-extrabold tracking-[-0.045em]"><span className="block">Your {money(saleUsd)}</span> <span className="block">is not {money(saleUsd)}.</span></h1>;
}

/** The same frame while the snapshot loads, so nothing jumps when the first token arrives. */
export function GuessLoading() {
  const { saleUsd } = methodology.exitCost;
  return (
    <div className={layout}>
      <div className={coinBox}><Coin kept={1} label={money(saleUsd)} className="size-full opacity-25" /></div>
      <div className="min-w-0"><Hook saleUsd={saleUsd} /><p role="status" className="mt-5 min-h-[300px] text-[17px] text-muted-foreground sm:mt-8">Reading the latest snapshot…</p></div>
    </div>
  );
}

export function GuessGame({ list }: { list: Round[] }) {
  const [at, setAt] = useState(0);
  const [guess, setGuess] = useState(list[0].sale.saleUsd);
  const [sold, setSold] = useState(false);
  const [misses, setMisses] = useState<number[]>([]);
  const [done, setDone] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const touched = useRef(false);
  const round = list[at];
  const { saleUsd, returnUsd } = round.sale;
  // The control a reader just used is replaced, so focus moves to what took its place.
  useEffect(() => { if (touched.current) panel.current?.focus({ preventScroll: true }); }, [sold, at, done]);

  const sell = () => { touched.current = true; setMisses((all) => [...all, Math.abs(guess - returnUsd)]); setSold(true); };
  const open = (index: number) => { setAt(index); setGuess(list[index].sale.saleUsd); setSold(false); };
  const next = () => { if (at + 1 < list.length) open(at + 1); else setDone(true); };
  const again = () => { setMisses([]); setDone(false); open(0); };

  const miss = misses.length ? misses.reduce((sum, value) => sum + value, 0) / misses.length : 0;
  const back = list.reduce((sum, item) => sum + item.sale.returnUsd, 0);
  const paid = list.reduce((sum, item) => sum + item.sale.saleUsd, 0);
  const worst = list.reduce((low, item) => (item.sale.returnUsd / item.sale.saleUsd < low.sale.returnUsd / low.sale.saleUsd ? item : low));
  const post = guessPost({ saleUsd, tokens: list.length, miss, worst }, new URL('/', location.origin).href);

  return (
    <div className={layout}>
      <div className={coinBox}>
        <Suspense fallback={<Coin kept={1} label={money(saleUsd)} sublabel={round.ticker} className="size-full" />}>
          <CutPlayer ticker={round.ticker} label={money(saleUsd)} kept={returnUsd / saleUsd} guess={guess / saleUsd} sold={sold} round={at + (misses.length ? 1 : 0) * 100} />
        </Suspense>
      </div>
      <div className="min-w-0">
        <Hook saleUsd={saleUsd} />
        <div ref={panel} tabIndex={-1} className="mt-5 min-h-[262px] outline-none sm:mt-8" aria-live="polite">
          {done ? (
            <div className="rise">
              <p className="text-[17px] text-muted-foreground">You were off by</p>
              <p className="font-display text-[clamp(3.6rem,2.6rem+4vw,6rem)] leading-none font-extrabold tracking-[-0.045em] num">{money(miss)} <span className="text-[20px] font-bold tracking-tight">a token</span></p>
              <p className="mt-3 max-w-[46ch] text-[16px] leading-relaxed text-muted-foreground">{list.length} sales worth {money(paid)} return an estimated <strong className="font-semibold text-foreground num">{money(back)}</strong>.</p>
              <div className="mt-5 flex flex-wrap gap-2.5">
                <Button asChild className="h-12 px-5 text-[16px]"><a href="#start">Check my token <ArrowRight /></a></Button>
                <Button asChild variant="outline" className="h-12 px-5 text-[16px]"><a href={`https://x.com/intent/tweet?text=${encodeURIComponent(post)}`} target="_blank" rel="noreferrer"><ExternalLink /> Dare a friend on X</a></Button>
                <Button variant="ghost" className="h-12 px-4 text-[16px]" onClick={again}><RotateCcw /> Again</Button>
              </div>
            </div>
          ) : sold ? (
            <div>
              <p className="text-[17px] text-muted-foreground">Selling {money(saleUsd)} of <strong className="font-semibold text-foreground">{round.ticker}</strong> returns</p>
              <p className="font-display text-[clamp(4rem,2.8rem+5vw,7rem)] leading-none font-extrabold tracking-[-0.045em] num"><Falling key={at} from={saleUsd} to={returnUsd} /><span className="sr-only">{money(returnUsd)}</span></p>
              <div className="rise" style={{ '--rise-delay': `${impactMs + 500}ms` } as CSSProperties}>
                <p className="mt-2 text-[17px] leading-relaxed"><span className="font-semibold text-[var(--dead)] num">{haircut(round.sale)} haircut.</span> <span className="text-muted-foreground">You said {money(guess)}, so you were off by <strong className="font-semibold text-foreground num">{money(Math.abs(guess - returnUsd))}</strong>.{round.established && ' Deep pools give almost all of it back.'}</span></p>
                <div className="mt-5 flex flex-wrap items-center gap-2.5"><Button onClick={next} className="h-12 px-6 text-[16px]">{at + 1 < list.length ? 'Next token' : 'See my score'} <ArrowRight /></Button><Button asChild variant="ghost" className="h-12 px-4 text-[16px]"><Link to={round.path}>Open this case</Link></Button></div>
              </div>
            </div>
          ) : (
            <div>
              <label htmlFor="guess" className="block text-[17px] leading-snug sm:text-[20px]">You sell {money(saleUsd)} of <strong className="font-semibold">{round.ticker}</strong>. How much comes back?</label>
              <p className="mt-2 font-display text-[clamp(2.6rem,2rem+2.4vw,4rem)] leading-none font-extrabold tracking-[-0.04em] num" aria-hidden="true">{money(guess)}</p>
              <input id="guess" type="range" min={0} max={saleUsd} step={saleUsd / 100} value={guess} onChange={(event) => { touched.current = true; setGuess(Number(event.target.value)); }} aria-valuetext={`${money(guess)} comes back`}
                className="guess mt-3 block w-full max-w-[520px]" style={{ '--at': guess / saleUsd } as CSSProperties} />
              <Button onClick={sell} className="mt-4 h-14 w-full max-w-[520px] text-[18px]">Sell it</Button>
            </div>
          )}
        </div>
        <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground num">{done ? 'Estimates from each pool reserve, before fees.' : <>Token {at + 1} of {list.length}. Estimate from the pool reserve, before fees. Read {dateTime(round.at)} UTC.{guess < saleUsd && ' The dashed line is your guess.'}</>}</p>
      </div>
    </div>
  );
}

