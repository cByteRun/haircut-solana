import { Hono, type Context } from 'hono';
import { compress } from 'hono/compress';
import { etag, RETAINED_304_HEADERS } from 'hono/etag';
import { timing } from 'hono/timing';
import { z } from 'zod';
import { shareTopics, type ShareTopic } from '../shared/share.ts';
import type { ShareDraft } from '../shared/types.ts';
import { CoinGeckoError, creditsPaused } from './coingecko.ts';
import { iconFor, monogram, storedSymbol } from './icons.ts';
import { cardPng, shareModel } from './media/card.ts';
import { cachedCard, unfurlHtml } from './media/unfurl.ts';
import { clientKey, limiters, limits, sameOrigin, securityHeaders } from './security.ts';
import { takeSnapshot } from './snapshot.ts';
import { StoreUnavailable } from './storage/files.ts';
import { digits } from './storage/format.ts';
import { cachedCase, cachedCases, cachedSearch, syncReads, warmReads } from './views/cached.ts';
import { NotFound } from './views/case.ts';
import { walletAddress, walletExposure, WalletUnavailable } from './wallet.ts';

const mint = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
const snapshotId = z.coerce.number().int().positive().max(2147483647).optional();
/** Links shared before the Exit case was the default name topics that no longer exist: they open the Exit case. */
const shareTopic = (value: string | undefined): ShareTopic => (value && Object.hasOwn(shareTopics, value) ? value as ShareTopic : 'exit');
/** Reads that depend on the stored snapshots. */
const snapshotReadPath = /^\/api\/(cases|tokens)(\/|$)/;

export const app = new Hono();

app.use('/api/*', timing({ total: true, enabled: true, autoEnd: true }));
app.use('/api/*', securityHeaders);
// On Vercel the CDN compresses, and Brotli only when the function sent the body plain. Elsewhere the server sends gzip.
const gzip = compress();
app.use('/api/*', (c, next) => (process.env.VERCEL ? next() : gzip(c, next)));
/**
 * How long an answer is kept, docs/ARCHITECTURE.md#answers-and-caching: `browser` is `cache-control`, `edge` the seconds on Vercel's
 * CDN. A deployment starts with an empty CDN cache, and it is also what brings a hosted app new snapshots.
 */
const keep = (c: Context, browser: string, edge: number, stale = edge) => {
  c.header('cache-control', browser);
  c.header('cdn-cache-control', `public, s-maxage=${edge}, stale-while-revalidate=${stale}`);
};
const day = 86400;
const week = 7 * day;
const hour = 3600;
app.use('/api/*', async (c, next) => {
  await next();
  const read = c.req.method === 'GET' && (c.res.status === 200 || c.res.status === 302 || c.res.status === 304);
  if (!read || c.req.header('authorization') !== undefined || !c.res.headers.has('cache-control')) {
    c.header('cache-control', 'no-store');
    c.res.headers.delete('cdn-cache-control');
  }
});
// A repeated read of an unchanged snapshot answers 304 without the body. Weak, because the body may be compressed.
app.use('/api/*', etag({ weak: true, retainedHeaders: [...RETAINED_304_HEADERS, 'cdn-cache-control'] }));
// Snapshot reads first compare the store on disk, so a snapshot taken by another process shows on the next request.
app.use('/api/*', async (c, next) => {
  if (c.req.method === 'GET' && snapshotReadPath.test(c.req.path) && !c.req.path.endsWith('/icon')) await syncReads();
  await next();
});
/** JSON with eight significant digits: a double carries up to 17, and no screen shows more than six. */
const json = (c: Context, value: unknown) => c.body(JSON.stringify(value, (_, item) => (typeof item === 'number' ? digits(item) : item)), 200, { 'content-type': 'application/json' });

app.get('/api/cases', async (c) => {
  const view = await cachedCases();
  keep(c, 'private, max-age=120', week);
  return json(c, view);
});
app.get('/api/tokens', async (c) => {
  const index = await cachedSearch();
  keep(c, 'private, max-age=120', week);
  return json(c, index);
});
// Every token gets an icon: a redirect to an allowed image host, or an SVG monogram. See server/icons.ts.
app.get('/api/tokens/:mint/icon', async (c) => {
  const id = mint.parse(c.req.param('mint'));
  if (!limiters.icon.take(clientKey(c))) return c.body(monogram(id, ''), 200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' });
  const icon = await iconFor(id);
  if (!icon) {
    // The lookup may have failed on a busy host, so a monogram is tried again within the hour.
    const symbol = await storedSymbol(id).catch(() => '');
    keep(c, 'public, max-age=3600', hour);
    return c.body(monogram(id, symbol), 200, { 'content-type': 'image/svg+xml', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" });
  }
  keep(c, 'public, max-age=86400', week);
  return 'redirect' in icon ? c.redirect(icon.redirect, 302) : c.body(new Uint8Array(icon.body), 200, { 'content-type': icon.type });
});
const selection = (c: Context) => ({
  id: mint.parse(c.req.param('mint')), snapshot: snapshotId.parse(c.req.query('snapshot')), topic: shareTopic(c.req.query('topic')),
});
app.get('/api/tokens/:mint', async (c) => {
  const { id, snapshot } = selection(c);
  const view = await cachedCase(id, snapshot);
  // A past snapshot with all its trades read does not change again. A live case is as fresh as its fifteen-minute trade read.
  const fixed = view.archived && !!view.who.window?.complete;
  keep(c, 'private, no-cache', fixed ? week : 900);
  return json(c, view);
});
// Share links that unfurl on X and in chat apps: an Open Graph page, the X draft, and the PNG card that both show.
const sharedCase = async (c: Context) => {
  const { id, snapshot, topic } = selection(c);
  const view = await cachedCase(id, snapshot);
  const model = shareModel(view, topic);
  if (!model) throw new NotFound('This finding has no shareable evidence in the selected snapshot.');
  return { id, snapshot, topic, view, model };
};
app.get('/api/tokens/:mint/share', async (c) => {
  const { model } = await sharedCase(c);
  keep(c, 'private, no-cache', 900);
  return c.json({ post: model.post } satisfies ShareDraft);
});
/** Public origin for absolute share URLs: PUBLIC_ORIGIN when set, else the forwarded or requested host. */
const publicOrigin = (c: { req: { url: string; header: (name: string) => string | undefined } }) => {
  if (process.env.PUBLIC_ORIGIN) return process.env.PUBLIC_ORIGIN;
  const url = new URL(c.req.url);
  const host = c.req.header('x-forwarded-host') ?? c.req.header('host') ?? url.host;
  const proto = c.req.header('x-forwarded-proto') ?? url.protocol.replace(':', '');
  return /^[\w.-]+(:\d+)?$/.test(host) && /^https?$/.test(proto) ? `${proto}://${host}` : url.origin;
};
const unfurlCsp = "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'";
app.get('/api/share/token/:mint', async (c) => {
  const { id, topic, view, model } = await sharedCase(c);
  const params = new URLSearchParams();
  if (view.exitCase.snapshotId != null) params.set('snapshot', String(view.exitCase.snapshotId));
  const target = `/case/${id}${params.size ? `?${params}` : ''}#${shareTopics[topic].anchor}`;
  params.set('topic', topic);
  c.header('content-security-policy', unfurlCsp);
  keep(c, 'public, max-age=600', 600);
  return c.html(unfurlHtml({
    title: `$${(view.token.symbol || id.slice(0, 6)).toUpperCase()} · ${shareTopics[topic].title} · Haircut`,
    description: [model.headline, model.dek].filter(Boolean).join(' '), image: `/api/share/token/${id}/card.png?${params}`, target, origin: publicOrigin(c),
  }));
});
app.get('/api/share/token/:mint/card.png', async (c) => {
  const { id, snapshot, topic, view } = await sharedCase(c);
  const png = await cachedCard(`${id}|${view.exitCase.asOf}|${topic}`, async () => (await cardPng(view, topic))!);
  keep(c, snapshot ? 'public, max-age=86400' : 'public, max-age=600', snapshot ? week : 600);
  return c.body(new Uint8Array(png), 200, { 'content-type': 'image/png', 'cross-origin-resource-policy': 'cross-origin' });
});
// Links to exports of screens that no longer exist open the home page instead of an error.
app.get('/api/share/*', (c) => c.redirect('/cases', 302));

/** Writes are allowed from the app's own origin only. */
app.post('/api/snapshots/refresh', async (c) => {
  if (!sameOrigin(c.req.header('origin'), c.req.url)) return c.json({ error: 'Open Haircut on its own origin.' }, 403);
  // A hosted deployment only reads the snapshots it was built with.
  if (process.env.VERCEL) return c.json({ error: 'Snapshots arrive with each deployment.' }, 403);
  if (!limiters.refresh.take('refresh')) return c.json({ error: 'A snapshot ran recently. Try again later.' }, 429);
  const result = await takeSnapshot();
  void warmReads();
  return c.json(result);
});

// Wallet Exposure: the address travels in the body, so it stays out of URLs, logs and browser history. Nothing is stored.
app.post('/api/wallet', async (c) => {
  // JSON only: a cross-site form or text/plain request cannot reach the route without a CORS preflight, which fails.
  if (!c.req.header('content-type')?.toLowerCase().startsWith('application/json')) return c.json({ error: 'Send {"address": "…"} as JSON.' }, 415);
  if (!sameOrigin(c.req.header('origin'), c.req.url)) return c.json({ error: 'Open Haircut on its own origin.' }, 403);
  const client = clientKey(c);
  if (!limiters.walletMinute.take(client) || !limiters.walletDay.take(client)) return c.json({ error: 'Too many wallet checks from this connection. Try again later.' }, 429);
  if (!limiters.walletGlobal.take('all')) return c.json({ error: 'Wallet Exposure reached its daily limit. Try again tomorrow.' }, 429);
  const text = await c.req.text();
  if (text.length > limits.body) return c.json({ error: 'Send {"address": "…"} as JSON.' }, 413);
  let input: unknown;
  try { input = (JSON.parse(text) as { address?: unknown } | null)?.address; } catch { input = null; }
  const address = typeof input === 'string' ? walletAddress(input) : null;
  if (!address) return c.json({ error: 'That is not a Solana wallet address or a link that contains one.' }, 400);
  return json(c, await walletExposure(address));
});

app.notFound((c) => c.json({ error: 'Route not found.' }, 404));
app.onError((error, c) => {
  if (error instanceof z.ZodError) return c.json({ error: 'Invalid Solana address or snapshot.' }, 400);
  if (error instanceof NotFound) return c.json({ error: error.message }, 404);
  if (error instanceof WalletUnavailable) return c.json({ error: error.message }, error.status as 429 | 502 | 503);
  console.error(error);
  if (error instanceof StoreUnavailable) return c.json({ error: 'Stored snapshots are temporarily unavailable. Try again shortly.' }, 503);
  if (error instanceof CoinGeckoError) {
    if (error.message === creditsPaused) return c.json({ error: creditsPaused }, 503);
    if (error.status === 429) return c.json({ error: 'CoinGecko rate limit reached. Try again in a minute.' }, 429);
    return c.json({ error: 'Unable to retrieve CoinGecko data. Try again shortly.' }, 502);
  }
  return c.json({ error: 'Unable to complete this request. Try again shortly.' }, 500);
});
