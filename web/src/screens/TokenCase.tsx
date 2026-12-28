import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router';
import { tokenPulse } from '@shared/links';
import type { TokenCase as Data } from '@shared/types';
import { Empty, Marked, Section, stateColor, TokenAvatar } from '@/components/common';
import { CaseBars, casePath, haircut, money, SaleCalculator, VerdictBadge } from '@/components/exit';
import { ExternalButtons } from '@/components/external';
import { LoadingPanel } from '@/components/loading';
import { Evidence, ReserveSection, TopWallets, WalletMap } from '@/components/pool';
import { ShareButton } from '@/components/share';
import { Button } from '@/components/ui/button';
import { useCases, useTokenCase } from '@/lib/api';
import { count, dateTime, usd } from '@/lib/format';

/** The classifier under the verdict: its seven states, the five signals and the recorded path. */
function UnderTheHood({ data }: { data: Data }) {
  const { token, timeline } = data;
  return (
    <details id="rules" className="panel scroll-mt-20 p-4 sm:p-5">
      <summary className="cursor-pointer text-[15px] font-semibold">The rules under this verdict <span className="ml-1 font-normal text-muted-foreground">state {token.state}, {token.score} of {token.signals.length} Zombie signals</span></summary>
      <div className="mt-4 grid grid-cols-1 gap-6 text-[13px] lg:grid-cols-2">
        <ul className="grid content-start gap-2">
          {token.signals.map((signal) => <li key={signal.key} className="flex gap-3"><span className="w-14 shrink-0 font-semibold" style={{ color: signal.hit ? 'var(--dead)' : 'var(--muted-foreground)' }}>{signal.hit ? 'Fires' : 'Clear'}</span><span className="text-foreground/85"><Marked text={signal.evidence} /></span></li>)}
        </ul>
        <div>
          <p className="font-medium">Recorded states</p>
          <ol className="mt-2 grid gap-1.5">{timeline.map((step, index) => <li key={index} className="flex items-center gap-2"><span aria-hidden="true" className="size-2 rounded-full" style={{ background: step.state === 'Launch' ? 'var(--foreground)' : stateColor[step.state] }} />{step.state}<span className="text-muted-foreground num">{dateTime(step.at)} UTC</span></li>)}</ol>
          <p className="mt-4 text-muted-foreground">24h volume {usd(token.metrics.volume.h24)}, reserve {usd(token.metrics.reserveUsd)}. <Link to="/method" className="text-primary hover:underline">Read the method</Link></p>
        </div>
      </div>
    </details>
  );
}

function Case({ data, pinned }: { data: Data; pinned: boolean }) {
  const { exitCase: read, token } = data;
  return (
    <div className="grid grid-cols-1 gap-5">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3.5">
          <TokenAvatar image={token.image} symbol={token.symbol} mint={token.mint} size={48} />
          <div className="min-w-0"><h1 className="truncate text-[26px] leading-tight font-bold tracking-tight">${token.symbol.toUpperCase()}</h1>
            <p className="text-[13px] break-words text-muted-foreground">{token.name}, read {dateTime(read.asOf)} UTC{pinned && data.archived && <> (<Link to={`/case/${token.mint}`} className="text-primary hover:underline">open the latest reading</Link>)</>}</p></div>
        </div>
        <div className="flex flex-wrap items-center gap-2"><ExternalButtons mint={token.mint} pool={token.pool} coingeckoId={data.coingeckoId} />{read.now.returnUsd != null && <ShareButton data={data} topic="exit" label="Share case card" />}</div>
      </header>
      <section id="exit-case" className="panel grid min-w-0 scroll-mt-20 gap-x-10 gap-y-8 p-5 sm:p-7 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="min-w-0">
          <VerdictBadge verdict={read.verdict} className="text-[15px]" />
          {read.now.returnUsd == null
            ? <p className="mt-4 text-[40px] leading-none font-bold tracking-tight text-muted-foreground">Unavailable</p>
            : <><p className="mt-4 text-[15px] text-muted-foreground">Selling {money(read.now.saleUsd)} returns</p>
              <p className="mt-1 flex flex-wrap items-baseline gap-x-5"><span className="font-display text-[clamp(4.5rem,3rem+7vw,8rem)] leading-[0.92] font-extrabold tracking-[-0.045em]">{money(read.now.returnUsd)}</span>
                <span className="font-display text-[clamp(1.4rem,1.1rem+1.2vw,2rem)] font-bold text-[var(--dead)]">{haircut(read.now)} haircut</span></p></>}
          <p className="mt-4 max-w-[60ch] text-[16px] leading-relaxed text-foreground/90"><Marked text={read.why} /></p>
          {read.now.returnUsd != null && <div className="mt-6 max-w-[620px]"><CaseBars read={read} /></div>}
          {read.compare && <p className="mt-4 text-[14px] text-foreground/85"><Marked text={read.compare} /></p>}
          <p className="mt-3 max-w-[75ch] text-[12.5px] leading-relaxed text-muted-foreground"><Marked text={read.caveat} /></p>
        </div>
        <div className="border-t pt-6 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8"><SaleCalculator read={read} />{read.now.returnUsd == null && <p className="text-[13px] text-muted-foreground">No sale size can be estimated for this pool.</p>}</div>
      </section>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2"><ReserveSection data={data} /><WalletMap data={data} /></div>
      <TopWallets data={data} />
      <Evidence data={data} />
      <UnderTheHood data={data} />
      <p className="text-[13px] text-muted-foreground">Deep methodology and cohort data: <a href={tokenPulse} target="_blank" rel="noreferrer" className="font-medium text-primary hover:underline">Token Pulse, the research lab</a></p>
    </div>
  );
}

/** `/case` without a mint opens the sharpest ready case. */
function FirstCase() {
  const { data, error, isPending } = useCases();
  const { hash } = useLocation();
  if (data?.cases[0]) return <Navigate to={casePath(data.cases[0]) + hash} replace />;
  return isPending ? <LoadingPanel title="Opening the sharpest case…" /> : <Empty className="h-[300px]">{error?.message ?? `No ready case among ${count(Object.values(data?.counts ?? {}).reduce((sum, n) => sum + n, 0))} tokens. Search a token to open its case.`}</Empty>;
}

export function TokenCase() {
  const { mint } = useParams();
  const [params] = useSearchParams();
  const snapshot = params.get('snapshot') ?? undefined;
  const { data, error, isPending, refetch } = useTokenCase(mint, snapshot);
  if (!mint) return <FirstCase />;
  if (isPending) return <LoadingPanel title="Reading the pool, its history and its trades…" />;
  if (!data) return <Section title="This case could not be opened"><p className="text-[14px]">{error?.message}</p><div className="mt-4 flex gap-2"><Button variant="outline" onClick={() => void refetch()}>Try again</Button><Button variant="outline" asChild><Link to="/cases">Explore Cases</Link></Button></div></Section>;
  return <Case data={data} pinned={!!snapshot} />;
}
