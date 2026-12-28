import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import type { CasesView } from '@shared/types';
import { Empty, Marked, Section, TokenAvatar } from '@/components/common';
import { CaseBars, casePath, CaseRow, haircut, money, PoolStrip, VerdictBadge } from '@/components/exit';
import { LoadingPanel } from '@/components/loading';
import { TokenSearch } from '@/components/search';
import { Button } from '@/components/ui/button';
import { useCases } from '@/lib/api';
import { count, dateTime } from '@/lib/format';

/** The worked example: one real token, its sale and its haircut. */
function LeadCase({ read }: { read: CasesView['cases'][number] }) {
  return (
    <article className="panel grid min-w-0 gap-x-12 gap-y-7 p-5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="flex min-w-0 items-center gap-2.5"><TokenAvatar image={read.image} symbol={read.symbol} mint={read.mint} size={30} /><span className="truncate text-[15px] font-semibold">${read.symbol.toUpperCase()}</span></span>
          <VerdictBadge verdict={read.verdict} />
        </div>
        <p className="mt-6 text-[15px] text-muted-foreground">Selling {money(read.now.saleUsd)} returns</p>
        <p className="mt-1 font-display text-[84px] leading-[0.95] font-extrabold tracking-[-0.045em] sm:text-[108px]">{money(read.now.returnUsd)}</p>
        <p className="mt-2 font-display text-[24px] font-bold text-[var(--dead)]">{haircut(read.now)} haircut</p>
      </div>
      <div className="flex min-w-0 flex-col justify-between gap-6">
        <CaseBars read={read} />
        <div><p className="text-[14px] leading-snug text-foreground/85"><Marked text={read.why} /></p>
          <Link to={casePath(read)} className="mt-3 inline-flex min-h-11 items-center gap-2 text-[14px] font-medium text-primary hover:underline">Open the case <ArrowRight className="size-4" /></Link>
          <p className="mt-1 text-[12.5px] text-muted-foreground num">Read {dateTime(read.asOf)} UTC. Estimate from the pool reserve, before fees.</p></div>
      </div>
    </article>
  );
}

function VerdictCounts({ data }: { data: CasesView }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3">
      {(['Healthy', 'Draining', 'Dead', 'Unknown'] as const).map((verdict) => (
        <div key={verdict}><dt><VerdictBadge verdict={verdict} /></dt><dd className="mt-0.5 text-[22px] font-semibold num">{count(data.counts[verdict])}</dd></div>
      ))}
    </dl>
  );
}

export function Cases() {
  const { data, error, isPending, refetch } = useCases();
  if (isPending) return <LoadingPanel title="Reading the latest snapshot…" />;
  if (!data) return <Empty className="h-[300px]"><div className="space-y-3"><p>{error?.message ?? 'Cases unavailable.'}</p><Button variant="outline" onClick={() => void refetch()}>Try again</Button></div></Empty>;
  const { study, controls } = data;
  const [lead, ...rest] = data.cases;
  return (
    <div className="grid grid-cols-1 gap-14 sm:gap-20">
      <section className="pt-2 sm:pt-8">
        <h1 className="max-w-[18ch] text-[clamp(2.4rem,1.4rem+4.2vw,4.75rem)] leading-[0.98] font-extrabold tracking-[-0.04em] text-balance">Can you sell it before the liquidity is gone?</h1>
        <p className="mt-5 max-w-[52ch] text-[17px] leading-relaxed text-muted-foreground">Pick a Solana token and see what a {money(study?.saleUsd ?? 1000)} sale really returns. The haircut is the part the pool keeps.</p>
        <div className="mt-7 max-w-[620px]"><TokenSearch inline /></div>
      </section>
      <section aria-labelledby="lead-title">
        <h2 id="lead-title" className="text-[clamp(1.5rem,1.2rem+1.1vw,2.1rem)] leading-tight font-bold tracking-[-0.025em]">How bad can it get?</h2>
        <p className="mt-2 mb-5 max-w-[62ch] text-[15px] leading-relaxed text-muted-foreground">Real tokens where the same sale lost the most in about {data.hours} hours.</p>
        {lead ? <LeadCase read={lead} /> : <Empty className="min-h-[300px]">No draining or dead pool has a reading six hours earlier yet. Cases appear when one does.</Empty>}
      </section>
      {study && (
        <section id="baseline" aria-label="What the sale returns in every pool" className="scroll-mt-20">
          <h2 className="max-w-[30ch] text-[clamp(1.5rem,1.2rem+1.1vw,2.1rem)] leading-tight font-bold tracking-[-0.025em]"><Marked text={study.headline} /></h2>
          <p className="mt-2 mb-7 max-w-[62ch] text-[15px] leading-relaxed text-muted-foreground"><Marked text={study.body} /></p>
          <PoolStrip study={study} />
        </section>
      )}
      {rest.length > 0 && (
        <section id="cases" className="scroll-mt-20">
          <h2 className="text-[24px] font-bold tracking-[-0.02em]">More haircuts</h2>
          <p className="mt-1 text-[13.5px] text-muted-foreground">Draining and dead pools where the same sale lost the most in about {data.hours} hours{data.casesAt && <>, read {dateTime(data.casesAt)} UTC</>}.</p>
          <ul className="panel mt-4 divide-y overflow-hidden">{rest.map((read) => <CaseRow key={read.mint} read={read} />)}</ul>
        </section>
      )}
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Every token in the snapshot" note="Three verdicts, plus tokens with too little data to judge."><VerdictCounts data={data} /></Section>
        {controls.length > 0 && (
          <Section title="Established tokens as a control" note={<>The same {money(study?.saleUsd ?? 1000)} sale, recorded {dateTime(controls[0].recordedAt)} UTC with the same rules.</>}>
            <dl className="grid grid-cols-4 gap-x-4 gap-y-3">{controls.map((control) => <div key={control.mint}><dt className="text-[13px] text-muted-foreground">{control.symbol}</dt><dd className="text-[17px] font-semibold num">{money(control.sale.returnUsd)}</dd></div>)}</dl>
          </Section>
        )}
      </div>
    </div>
  );
}
