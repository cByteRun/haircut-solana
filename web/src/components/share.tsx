import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Copy, Download, ExternalLink, Share2 } from 'lucide-react';
import { shareTopics, xLength, xLimit, type ShareTopic } from '@shared/share';
import type { ShareDraft, TokenCase } from '@shared/types';
import { LoadingPanel } from '@/components/loading';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { get } from '@/lib/api';
import { attributedPost } from '@/lib/format';

function ShareDialog({ data, topic, onClose }: { data: TokenCase; topic: ShareTopic; onClose: () => void }) {
  const { mint, symbol, snapshotId } = data.exitCase;
  const [copied, setCopied] = useState('');
  const params = new URLSearchParams({ topic });
  if (snapshotId != null) params.set('snapshot', String(snapshotId));
  const card = useQuery({ queryKey: ['share', mint, topic, snapshotId], staleTime: Infinity, retry: 1, queryFn: ({ signal }) => get<ShareDraft>(`/api/tokens/${mint}/share?${params}`, signal) });
  // The link unfurls on X as this card, then opens the case.
  const link = new URL(`/api/share/token/${mint}?${params}`, location.origin).href;
  const png = `/api/share/token/${mint}/card.png?${params}`;
  const text = card.data ? attributedPost(card.data.post, link) : '';
  const copy = async (value: string, what: string) => {
    try { await navigator.clipboard.writeText(value); setCopied(`${what} copied`); } catch { setCopied('Clipboard unavailable. Select the text to copy it.'); }
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl lg:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{shareTopics[topic].title}: ${symbol.toUpperCase()}</DialogTitle>
          <DialogDescription>A PNG and an X draft built from this snapshot. Review both before you post.</DialogDescription>
        </DialogHeader>
        {!card.data ? card.error
          ? <div className="text-sm"><p role="alert">Could not build the card. {card.error.message}</p><Button className="mt-3" size="sm" variant="outline" onClick={() => void card.refetch()}>Try again</Button></div>
          : <LoadingPanel compact title="Drawing the card…" />
          : <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)] md:items-start">
            <img src={png} width={1200} height={675} alt={`Share card: ${card.data.post[0]}`} className="aspect-[16/9] h-auto w-full rounded-lg border bg-muted" />
            <div className="min-w-0">
              <div className="flex justify-between text-[12px] text-muted-foreground"><span>X draft</span><span className="num">{xLength(text)} / {xLimit}</span></div>
              <p className="mt-1.5 text-[14px] leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{text}</p>
            </div>
          </div>}
        {card.data && <div className="flex flex-wrap items-center gap-2">
          <Button asChild><a href={`https://x.com/intent/tweet?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer"><ExternalLink /> Open X draft</a></Button>
          <Button variant="outline" asChild><a href={png} download={`haircut-${symbol.replace(/[^\w-]/g, '')}-${topic}.png`}><Download /> Download PNG</a></Button>
          <Button variant="outline" onClick={() => void copy(text, 'Text')}><Copy /> Copy text</Button>
          <Button variant="outline" onClick={() => void copy(link, 'Link')}><Copy /> Copy link</Button>
          <span role="status" className="text-[13px] text-muted-foreground">{copied}</span>
        </div>}
      </DialogContent>
    </Dialog>
  );
}

export function ShareButton({ data, topic, label }: { data: TokenCase; topic: ShareTopic; label?: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <Button type="button" variant={label ? 'default' : 'outline'} size={label ? 'default' : 'icon'} title={label ?? `Share ${shareTopics[topic].title.toLowerCase()}`} aria-label={label ?? `Share ${shareTopics[topic].title.toLowerCase()}`} onClick={() => setOpen(true)}><Share2 />{label}</Button>
    {open && <ShareDialog data={data} topic={topic} onClose={() => setOpen(false)} />}
  </>;
}
