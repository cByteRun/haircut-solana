import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import { saleEstimate } from '@shared/exit-cost';
import type { ExitCase, ExitStudy } from '@shared/types';
import { Empty, Marked, TokenAvatar } from '@/components/common';
import { Coin, MiniCoin } from '@/components/coin';
import { casePath, haircut, money } from '@/components/exit';
import { GuessGame, GuessLoading, rounds } from '@/components/guess';
import { TokenSearch } from '@/components/search';
import { Button } from '@/components/ui/button';
import { useCases } from '@/lib/api';
import { dateTime, usd } from '@/lib/format';
import { useStory } from '@/lib/story';
import { cn } from '@/lib/utils';

/** The way in: a guess the reader gets wrong, why that happens in one real pool, then the three screens that answer it. */

const small = 10;
const large = 10000;
const ticker = (read: ExitCase) => `$${read.symbol.toUpperCase()}`;
const h2 = 'text-[clamp(1.9rem,1.3rem+2.4vw,3.25rem)] leading-[1.05] font-extrabold tracking-[-0.035em] text-balance';

/** Sale sizes grow by ratio, so $10 to $100 takes as much scroll as $100 to $1,000. */
const between = (from: number, to: number, t: number) => {
  const size = from * (to / from) ** Math.min(1, t / 0.7);
  const step = 10 ** Math.max(0, Math.floor(Math.log10(size)) - 1);
  return Math.round(size / step) * step;
};

/** The pinned figure. Every frame is the product's own formula on this pool, never a drawn-in number. */
function Stage({ read, chapter, t }: { read: ExitCase; chapter: number; t: number }) {
  const { saleUsd } = read.now;
  const size = chapter === 0 ? small : chapter === 1 ? between(small, saleUsd, t) : chapter === 2 ? saleUsd : between(saleUsd, large, t);
  const sale = size === saleUsd ? read.now : saleEstimate(read.dex, read.reserveUsd, size);
  return (
    <div aria-hidden="true" className="panel p-4 sm:p-7">
      <div className="flex items-center justify-between gap-4 text-[14px]">
        <span className="flex min-w-0 items-center gap-2.5 font-semibold"><TokenAvatar image={read.image} symbol={read.symbol} mint={read.mint} size={28} /><span className="truncate">{ticker(read)}</span></span>
        <span className="flex gap-1.5">{[0, 1, 2, 3].map((step) => <span key={step} className={cn('h-1 w-6 rounded-full transition-colors duration-200', step <= chapter ? 'bg-foreground' : 'bg-input')} />)}</span>
      </div>
      <div className="mt-3 flex items-center gap-4 lg:mt-2 lg:flex-col lg:items-stretch lg:gap-0">
        <Coin kept={sale.returnUsd == null ? 1 : sale.returnUsd / size} label={money(size)} mark={chapter === 2 && read.before?.sale.returnUsd != null ? read.before.sale.returnUsd / saleUsd : null} className="w-[132px] shrink-0 lg:mx-auto lg:w-[min(300px,36svh)]" />
        <div className="min-w-0">
          <p className="text-[15px] text-muted-foreground">Selling <span className="font-semibold text-foreground num">{money(size)}</span> returns</p>
          <p className="font-display text-[clamp(3rem,1.6rem+5vw,6rem)] leading-[0.98] font-extrabold tracking-[-0.045em] num">{money(sale.returnUsd)}</p>
          <p className="mt-1 font-display text-[19px] font-bold text-[var(--dead)] num sm:text-[22px]">{haircut(sale)} haircut</p>
        </div>
      </div>
      <p className="mt-3 text-[12px] leading-snug text-muted-foreground num">{chapter === 2 && read.before ? `Dashed line: ${money(read.before.sale.returnUsd)} about ${Math.round(read.before.hours)}h earlier.` : 'Estimate from the pool reserve, before fees.'} Read {dateTime(read.asOf)} UTC.</p>
    </div>
  );
}

function Chapter({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li className="flex min-h-[62svh] flex-col justify-start pt-6 pb-[8svh] lg:min-h-[74svh] lg:justify-center lg:pt-0 lg:pb-0">
      <h3 className="max-w-[18ch] font-display text-[clamp(1.7rem,1.3rem+1.7vw,2.6rem)] leading-[1.08] font-bold tracking-[-0.03em] text-balance">{title}</h3>
      <p className="mt-4 max-w-[44ch] text-[17px] leading-relaxed text-muted-foreground">{children}</p>
    </li>
  );
}

const Figure = ({ children }: { children: ReactNode }) => <strong className="font-semibold text-foreground num">{children}</strong>;

function Story({ read }: { read: ExitCase }) {
  const list = useRef<HTMLOListElement>(null);
  const { chapter, t } = useStory(list);
  const { now, before } = read;
  const tiny = saleEstimate(read.dex, read.reserveUsd, small);
  const big = saleEstimate(read.dex, read.reserveUsd, large);
  return (
    <section id="problem" aria-labelledby="problem-title" className="scroll-mt-20">
      <h2 id="problem-title" className={h2}><span className="block">Your balance is a price.</span> <span className="block">A sale is a different number.</span></h2>
      <div className="mt-8 grid gap-x-16 lg:mt-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        {/* First in the source on a phone, where it pins above the text; on a wide screen it moves to the right. */}
        <div className="sticky top-[100px] z-10 self-start bg-background pt-2 pb-4 sm:top-[56px] lg:top-[max(88px,calc(50svh-250px))] lg:order-2 lg:my-[10svh] lg:pt-0 lg:pb-0"><Stage read={read} chapter={chapter} t={t} /></div>
        <ol ref={list} className="min-w-0">
          <Chapter title="The chart price is for a tiny sale.">Sell <Figure>{money(small)}</Figure> of {ticker(read)} and the haircut is <Figure>{haircut(tiny)}</Figure>. At that size the price you see is close to the price you get.</Chapter>
          <Chapter title="A real sale moves its own pool.">Each token you sell lowers the price of the next one. Sell <Figure>{money(now.saleUsd)}</Figure> and this pool returns <Figure>{money(now.returnUsd)}</Figure>. The missing <Figure>{haircut(now)}</Figure> is the haircut.</Chapter>
          <Chapter title="The pool can change while you hold.">{before
            ? <>About {Math.round(before.hours)} hours earlier the same sale returned <Figure>{money(before.sale.returnUsd)}</Figure>. The pool reserve went from <Figure>{usd(before.reserveUsd)}</Figure> to <Figure>{usd(read.reserveUsd)}</Figure>.</>
            : <>An earlier reading of this pool is unavailable, so its change is not shown.</>}</Chapter>
          <Chapter title="A bigger sale takes a bigger cut.">Sell <Figure>{money(large)}</Figure> into the same pool and <Figure>{money(big.returnUsd)}</Figure> comes back. <Link to={casePath(read)} className="inline-flex min-h-11 items-center gap-1.5 font-medium text-primary hover:underline">Open the {ticker(read)} case <ArrowRight className="size-4" aria-hidden="true" /></Link></Chapter>
        </ol>
      </div>
    </section>
  );
}

/** One coin per pool, each cut to what that pool returns, in a wave when the group scrolls into view. */
function PoolGroup({ group, saleUsd }: { group: ExitStudy['groups'][number]; saleUsd: number }) {
  const field = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!field.current) return;
    const watch = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setSeen(true); watch.disconnect(); } }, { rootMargin: '0px 0px -30% 0px' });
    watch.observe(field.current);
    return () => watch.disconnect();
  }, []);
  return (
    <div>
      <div className="flex items-end justify-between gap-6 border-b pb-3"><span className="text-[16px]"><strong className="font-semibold">{group.pools} {group.label.toLowerCase()}</strong><span className="block text-muted-foreground">median return</span></span><span className="font-display text-[clamp(2.75rem,2rem+3vw,4.5rem)] leading-none font-extrabold tracking-[-0.045em] num">{money(group.medianUsd)}</span></div>
      <div ref={field} role="img" aria-label={`${group.label}: ${group.underHalf} of ${group.pools} return less than half`} className={cn('mt-5 grid grid-cols-[repeat(auto-fill,minmax(30px,1fr))] gap-1.5 sm:grid-cols-[repeat(auto-fill,minmax(38px,1fr))]', seen && 'is-cut')}>
        {[...group.returns].sort((a, b) => b - a).map((value, index) => <MiniCoin key={index} kept={value / saleUsd} delay={index * 11} />)}
      </div>
    </div>
  );
}

function Market({ study }: { study: ExitStudy }) {
  return (
    <section aria-labelledby="market-title">
      <h2 id="market-title" className={cn(h2, 'max-w-[22ch]')}><Marked text={study.headline} /></h2>
      <p className="mt-5 max-w-[62ch] text-[17px] leading-relaxed text-pretty text-muted-foreground">Each coin is one real pool and the same {money(study.saleUsd)} sale. What stays blue comes back. <Marked text={study.body} /></p>
      <div className="mt-10 grid gap-x-14 gap-y-10 md:grid-cols-2">{study.groups.map((group) => <PoolGroup key={group.key} group={group} saleUsd={study.saleUsd} />)}</div>
      <p className="mt-6 max-w-[80ch] text-[13px] leading-relaxed text-muted-foreground"><Marked text={study.scope} /> <Link to="/cases#baseline" className="font-medium text-primary hover:underline">See the distribution</Link></p>
    </section>
  );
}

const answers = [
  { to: '/case', question: 'What if I sell this one?', answer: 'Dollars back for your size, now and about six hours ago, with the transactions behind it.', screen: 'Token Case' },
  { to: '/wallet', question: 'What is my wallet worth in cash?', answer: 'Dollars back for every position. Only the public address is read, and nothing is signed.', screen: 'Wallet Exposure' },
  { to: '/cases', question: 'How bad can it get?', answer: 'Real tokens where the same sale lost the most in about six hours.', screen: 'Explore Cases' },
];

const facts = [
  ['An estimate', 'Worked out from the reserve CoinGecko reports for the main pool, before fees and routing. It is not a quote.'],
  ['A reading, not a forecast', 'It describes the pool at the time shown. When an input is missing, the screen says unavailable.'],
  ['Read-only', 'A wallet address is never stored, logged or put in a URL. No signature or transaction is requested.'],
];

export function Landing() {
  const { data, isPending } = useCases();
  const game = useMemo(() => (data ? rounds(data) : []), [data]);
  const read = data?.cases.find((item) => item.now.returnUsd != null && item.before) ?? data?.cases.find((item) => item.now.returnUsd != null);
  return (
    <div className="grid grid-cols-1 gap-28 pb-16 sm:gap-40">
      <section className="flex min-h-[calc(100svh-150px)] flex-col justify-center sm:min-h-[calc(100svh-120px)]">
        {game.length ? <GuessGame list={game} /> : isPending ? <GuessLoading /> : (
          <div>
            <h1 className="max-w-[14ch] text-[clamp(2.75rem,1.2rem+6.2vw,6.25rem)] leading-[0.96] font-extrabold tracking-[-0.045em] text-balance">Can you sell it before the liquidity is gone?</h1>
            <p className="mt-6 max-w-[50ch] text-[17px] leading-relaxed text-muted-foreground sm:text-[19px]">Haircut shows how many dollars a Solana token really returns when you sell it.</p>
            <div className="mt-8 max-w-[620px]"><TokenSearch inline /></div>
          </div>
        )}
        <a href="#problem" className="mt-4 inline-flex min-h-11 items-center gap-2 self-start text-[15px] font-medium hover:underline">Where does the money go? <ArrowDown className="size-4" aria-hidden="true" /></a>
      </section>
      {read ? <Story read={read} /> : <section id="problem" className="scroll-mt-20">{isPending ? <div className="h-[60svh] rounded-xl bg-muted motion-safe:animate-pulse" role="status" aria-label="Reading the latest snapshot" /> : <Empty className="min-h-[240px]">The worked example is unavailable. Search a token to see its sale.</Empty>}</section>}
      {data?.study && <Market study={data.study} />}
      <section aria-labelledby="answers-title">
        <h2 id="answers-title" className={cn(h2, 'max-w-[18ch]')}>Know the number before you sell.</h2>
        <ul className="mt-10 border-t">{answers.map(({ to, question, answer, screen }) => (
          <li key={to} className="border-b"><Link to={to} className="group grid items-center gap-x-10 gap-y-2 py-7 transition-colors hover:text-primary md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_170px]">
            <span className="font-display text-[clamp(1.4rem,1.2rem+0.9vw,2rem)] leading-tight font-bold tracking-[-0.025em]">{question}</span>
            <span className="max-w-[48ch] text-[16px] leading-relaxed text-muted-foreground">{answer}</span>
            <span className="inline-flex min-h-11 items-center gap-2 text-[15px] font-semibold text-primary md:justify-self-end">{screen} <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-1" aria-hidden="true" /></span>
          </Link></li>
        ))}</ul>
      </section>
      <section aria-labelledby="facts-title" className="grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <div><h2 id="facts-title" className="text-[clamp(1.6rem,1.3rem+1.1vw,2.2rem)] leading-tight font-bold tracking-[-0.03em]">What the number is</h2><Link to="/method" className="mt-2 inline-flex min-h-11 items-center text-[15px] font-medium text-primary hover:underline">Read the method</Link></div>
        <dl className="grid gap-6">{facts.map(([term, text]) => <div key={term} className="grid gap-x-8 gap-y-1 sm:grid-cols-[180px_minmax(0,1fr)]"><dt className="text-[16px] font-semibold">{term}</dt><dd className="max-w-[56ch] text-[16px] leading-relaxed text-muted-foreground">{text}</dd></div>)}</dl>
      </section>
      <section id="start" aria-labelledby="start-title" className="scroll-mt-24 border-t pt-14">
        <h2 id="start-title" className={cn(h2, 'max-w-[18ch]')}>Can you sell it before the liquidity is gone?</h2>
        <p className="mt-4 text-[17px] text-muted-foreground">Pick a token you hold and see what a sale returns.</p>
        <div className="mt-7 flex max-w-[820px] flex-col gap-3 sm:flex-row"><div className="flex-1"><TokenSearch inline /></div><Button asChild variant="outline" className="h-14 px-6 text-[16px]"><Link to="/wallet">Check a wallet</Link></Button></div>
      </section>
    </div>
  );
}
