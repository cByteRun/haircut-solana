import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Wallet as WalletIcon } from 'lucide-react';
import { Link } from 'react-router';
import type { WalletExposure, WalletHolding } from '@shared/types';
import { Empty, Marked, TokenAvatar } from '@/components/common';
import { CutBar, haircut, money, SaleBar, VerdictBadge } from '@/components/exit';
import { LoadingPanel } from '@/components/loading';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { checkWallet } from '@/lib/api';
import { shortAddress } from '@/lib/format';
import { connectAddress, useWallets, type StandardWallet } from '@/lib/wallet';

/** The busiest wallet of the $DOOM case (snapshot 2668), so the check can be tried without sharing a personal address. */
const sampleWallet = 'GoneDviiDx7cnXg3e72LMJh6a2k3NZPpr3i7eMJoJUTu';

function Holding({ holding }: { holding: WalletHolding }) {
  const verdict = holding.case?.verdict ?? 'Unknown';
  const { sale, saleBefore } = holding;
  return (
    <li>
      <Link to={`/case/${holding.mint}`} className="group grid items-center gap-x-6 gap-y-2.5 px-4 py-3.5 transition-colors hover:bg-accent/60 sm:px-5 md:grid-cols-[minmax(150px,1fr)_minmax(0,1.5fr)_minmax(0,1.5fr)]">
        <span className="flex min-w-0 items-center gap-3"><TokenAvatar image={holding.image} symbol={holding.symbol} mint={holding.mint} size={34} />
          <span className="min-w-0"><span className="block truncate text-[15px] font-semibold group-hover:underline">{holding.symbol}</span><VerdictBadge verdict={verdict} className="text-[12px]" /></span></span>
        <SaleBar strong label={`Sells ${money(holding.valueUsd)} for`} value={sale?.returnUsd ?? null} of={holding.valueUsd} />
        <span className="min-w-0 text-[13px] leading-snug text-muted-foreground">{holding.case ? <Marked text={holding.case.why} /> : 'CoinGecko lists no Solana pool for this token.'}
          {saleBefore?.returnUsd != null && sale?.returnUsd != null && Math.abs(saleBefore.returnUsd - sale.returnUsd) >= 1 && <span className="block num">Six hours earlier: {money(saleBefore.returnUsd)}</span>}</span>
      </Link>
    </li>
  );
}

function Result({ data, label, onReset }: { data: WalletExposure; label: string; onReset: () => void }) {
  const { totals } = data;
  return (
    <div className="grid grid-cols-1 gap-6">
      <section aria-live="polite">
        <p className="text-[14px] text-muted-foreground">Wallet {label} <button type="button" onClick={onReset} className="ml-2 min-h-11 cursor-pointer text-primary hover:underline">Check another</button></p>
        {totals.read > 0 && <><p className="mt-3 text-[15px] text-muted-foreground">Selling {totals.read} positions priced at {money(totals.valueUsd)} returns</p>
          <h1 className="mt-1 text-[clamp(3.8rem,2.6rem+6vw,7rem)] leading-[0.95] font-extrabold tracking-[-0.05em] num">{money(totals.returnUsd)}</h1>
          <CutBar value={totals.returnUsd} of={totals.valueUsd} className="mt-5 h-5 max-w-[620px]" /><p className="mt-2 text-[14px] text-muted-foreground">Haircut <span className="font-semibold text-[var(--dead)]">{haircut({ saleUsd: totals.valueUsd, returnUsd: totals.returnUsd })}</span></p></>}
        <p className="mt-4 max-w-[62ch] text-[16px] leading-relaxed text-foreground/90">{totals.read > 0 ? <>{money(totals.lossUsd)} stays in the pools. </> : <><Marked text={data.headline} /> </>}<Marked text={data.body} /></p>
        <dl className="mt-5 flex flex-wrap gap-x-8 gap-y-3">{data.verdicts.map((group) => <div key={group.verdict}><dt><VerdictBadge verdict={group.verdict} /></dt><dd className="mt-0.5 text-[15px] num"><strong className="text-[20px] font-semibold">{group.count}</strong> <span className="text-muted-foreground">{money(group.valueUsd)}</span></dd></div>)}</dl>
      </section>
      {data.holdings.length ? <section><h2 className="text-[20px] font-semibold tracking-tight">Positions, largest loss first</h2><ul className="panel mt-4 divide-y overflow-hidden">{data.holdings.map((holding) => <Holding key={holding.mint} holding={holding} />)}</ul></section> : <Empty>No position to show.</Empty>}
      <ul className="grid max-w-[85ch] gap-1 text-[12.5px] leading-relaxed text-muted-foreground">{data.notes.map((note) => <li key={note}><Marked text={note} /></li>)}</ul>
    </div>
  );
}

export function Wallet() {
  const wallets = useWallets();
  const [text, setText] = useState('');
  const [address, setAddress] = useState('');
  const [connectError, setConnectError] = useState('');
  const check = useMutation({ mutationFn: checkWallet, gcTime: 0 });
  const heading = useRef<HTMLDivElement>(null);
  const run = (value: string) => { setAddress(value); setConnectError(''); check.mutate(value); };
  const connect = async (wallet: StandardWallet) => {
    try { run(await connectAddress(wallet)); } catch (error) { setConnectError(error instanceof Error ? error.message : 'The wallet did not share an address.'); }
  };
  const submit = (event: FormEvent) => { event.preventDefault(); if (text.trim()) run(text.trim()); };
  useEffect(() => { if (check.data) heading.current?.focus({ preventScroll: true }); }, [check.data]);
  if (check.data) {
    // The label shortens the base58 part of what was typed; the address itself is not kept anywhere.
    const label = shortAddress(address.split(/[^1-9A-HJ-NP-Za-km-z]+/).find((part) => part.length >= 32 && part.length <= 44) ?? address);
    return <div ref={heading} tabIndex={-1} className="outline-none"><Result data={check.data} label={label} onReset={() => { check.reset(); setAddress(''); setText(''); }} /></div>;
  }
  if (check.isPending) return <LoadingPanel title="Reading the holdings and their pools…" wait="Usually under 15 seconds" />;
  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)] lg:pt-4">
      <section className="min-w-0">
        <h1 className="max-w-[18ch] text-[clamp(2.1rem,1.3rem+2.9vw,3.6rem)] leading-[1.04] font-bold tracking-[-0.04em] text-balance">What would your wallet really sell for?</h1>
        <p className="mt-5 max-w-[56ch] text-[17px] leading-relaxed text-muted-foreground">Each position is priced against the pool it has to be sold into, now and six hours ago.</p>
        <label htmlFor="wallet-address" className="mt-7 block text-[14px] font-medium">Solana wallet</label>
        <form onSubmit={submit} className="mt-2 flex max-w-[620px] flex-col gap-2 sm:flex-row">
          <Input id="wallet-address" value={text} onChange={(event) => setText(event.target.value)} placeholder="Wallet address or explorer link" className="h-11 flex-1 font-mono text-[16px]" autoComplete="off" spellCheck={false} />
          <Button type="submit" size="lg" className="h-11" disabled={!text.trim()}>Check exposure</Button>
        </form>
        {(check.error || connectError) && <p role="alert" className="mt-3 text-[14px]" style={{ color: 'var(--dead)' }}>{check.error?.message ?? connectError}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          {wallets.map((wallet) => <Button key={wallet.name} variant="outline" onClick={() => void connect(wallet)}><img src={wallet.icon} alt="" className="size-4 rounded" /> Connect {wallet.name}</Button>)}
          <Button variant="outline" onClick={() => run(sampleWallet)}><WalletIcon /> Try the busiest $DOOM wallet</Button>
        </div>
      </section>
      <section className="self-end border-t pt-5 text-[14px] leading-relaxed text-muted-foreground lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
        <h2 className="font-semibold text-foreground">Only the public address is read</h2>
        <p className="mt-2">It travels in the request body, never in a URL. It is not stored or logged. No signature or transaction is requested.</p>
      </section>
    </div>
  );
}
