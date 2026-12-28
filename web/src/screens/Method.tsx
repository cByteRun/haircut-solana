import { tokenPulse } from '@shared/links';
import { methodology } from '@shared/methodology';
import type { Verdict } from '@shared/types';
import { Section } from '@/components/common';
import { money, VerdictBadge } from '@/components/exit';
import { pct } from '@/lib/format';

const docs = 'https://github.com/cByteRun/haircut-solana/blob/main/docs/';
const flow = methodology.liquidityFlow;
const rules: [Verdict, string][] = [
  ['Dead', `Zombie: it trades, but at least ${methodology.zombieScore} of 5 empty-activity signals fire. Or Dormant: no trade in 24 hours.`],
  ['Draining', `The pool lost liquidity, or ${pct(flow.move, 0)} or more of its reserve in about ${flow.hours} hours. Or reserve or volume fell enough to read as Declining. Or ${money(methodology.exitCost.saleUsd)} is more than ${pct(methodology.exit.medium, 0)} of the whole reserve.`],
  ['Healthy', 'It trades, and none of the rules above applies.'],
  ['Unknown', 'Too little trading or reserve to judge. Nothing is guessed.'],
];

export function Method() {
  return (
    <div className="grid gap-5">
      <header className="mb-3"><h1 className="text-[clamp(2rem,1.4rem+2vw,3rem)] leading-tight font-bold tracking-[-0.035em]">Method and validation</h1>
        <p className="mt-3 max-w-[62ch] text-[16px] leading-relaxed text-muted-foreground">One formula, three verdicts and a baseline picked by state, never by result.</p></header>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Section title="What a sale returns">
          <p className="rounded-lg bg-muted px-4 py-3 font-mono text-[14px] leading-relaxed">return = S × Q ÷ (Q + S)<br />haircut = S ÷ (Q + S)<br />price after = (Q ÷ (Q + S))²</p>
          <p className="mt-3 text-[14px] leading-relaxed text-foreground/85">S is the sale in dollars and Q is half of the pool reserve that CoinGecko reports. This is exact before fees on x·y=k pools: PumpSwap, Raydium and Raydium CPMM. On concentrated pools it is a rough guide. A token still on a launch curve is shown as unavailable.</p>
          <p className="mt-3 text-[13px]"><a className="inline-flex min-h-8 items-center text-primary hover:underline pointer-coarse:min-h-11" href={`${docs}ARCHITECTURE.md#the-rules`}>Full rules and parameters</a></p>
        </Section>
        <Section title="The baseline">
          <p className="text-[14px] leading-relaxed text-foreground/85">Every token is compared with all active x·y=k pools of the same snapshot, up to {methodology.exitCost.baselinePools}. A pool joins by its state alone, never by how much a sale returns. Below {methodology.exitCost.minPools} pools no comparison is shown.</p>
          <p className="mt-3 text-[14px] leading-relaxed text-foreground/85">Active states already require {money(methodology.minLifecycleReserve)} of reserve, so a baseline pool cannot be empty. That limit is part of the rule.</p>
        </Section>
      </div>
      <Section title="Three verdicts" note="Seven internal states and the pool's six-hour change map to what you see. The first rule that fits decides.">
        <dl className="divide-y">{rules.map(([verdict, text]) => <div key={verdict} className="grid gap-1 py-3 sm:grid-cols-[180px_minmax(0,1fr)]"><dt><VerdictBadge verdict={verdict} /></dt><dd className="text-[14px] leading-relaxed text-foreground/85">{text}</dd></div>)}</dl>
      </Section>
      <Section id="origin" title="Where the rules were tested">
        <p className="max-w-[80ch] text-[14px] leading-relaxed text-foreground/85">The states under the verdicts come from Token Pulse, the research project Haircut was split from. There they were locked with a SHA-256 hash before their outcome and graded after 24 and 48 hours. Every result is published, including the tests that failed.</p>
        <p className="mt-3 text-[13px]"><a className="inline-flex min-h-8 items-center text-primary hover:underline pointer-coarse:min-h-11" href={`${tokenPulse}/blob/main/docs/VALIDATION_FORWARD.md`}>Read the forward tests</a></p>
      </Section>
    </div>
  );
}
