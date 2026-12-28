import { plain, segments } from '../../shared/marks.ts';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { Resvg } from '@resvg/resvg-js';
import satori from 'satori';
import { walletMapSide } from '../../shared/participants.ts';
import { haircutOf } from '../../shared/exit-cost.ts';
import { fitPost, type ShareTopic } from '../../shared/share.ts';
import type { ExitCase, TokenCase, Verdict, WhoGroup } from '../../shared/types.ts';
import { constants } from '../copy/narratives.ts';
import { format as formatSlot, say, slot, type Slots } from '../copy/render.ts';
import { coverIcon } from '../icons.ts';

/** PNG cards and X drafts of a token case. See docs/ARCHITECTURE.md#text-and-cards. */

type Node = { type: string; props: Record<string, unknown> };
const h = (type: string, style: Record<string, unknown>, ...children: (Node | string | null)[]): Node =>
  ({ type, props: { style: { display: 'flex', ...style }, children: children.filter((child) => child != null) } });

const require = createRequire(import.meta.url);
// Literal paths let the serverless file tracer include all three assets.
const fontFiles = () => [
  [400, require.resolve('@fontsource/inter/files/inter-latin-400-normal.woff')],
  [600, require.resolve('@fontsource/inter/files/inter-latin-600-normal.woff')],
  [800, require.resolve('@fontsource/inter/files/inter-latin-800-normal.woff')],
] as const;
let fonts: Promise<{ name: string; data: Buffer; weight: 400 | 600 | 700 | 800; style: 'normal' }[]> | undefined;
const loadFonts = () => (fonts ??= Promise.all([
  ...fontFiles().map(async ([weight, path]) => ({ name: 'Inter', weight, style: 'normal' as const, data: await readFile(path) })),
  readFile(new URL('./fonts/bricolage-grotesque-latin-700.ttf', import.meta.url)).then((data) => ({ name: 'Bricolage', weight: 700 as const, style: 'normal' as const, data })),
]).catch((error) => {
  fonts = undefined;
  throw error;
}));

const ink = { text: '#12151d', soft: '#4a5160', muted: '#596070', line: '#dee1e8', panel: '#f5f6f8' };
const verdictHue: Record<Verdict, string> = { Healthy: '#0a7a4a', Draining: '#a85400', Dead: '#d0242b', Unknown: '#626a79' };
const verdictName: Record<Verdict, string> = { Healthy: 'Healthy', Draining: 'Draining / Trap', Dead: 'Dead / Zombie', Unknown: 'Not enough data' };
const mark = { color: '#12151d', fontWeight: 800 };
const dollars = (value: number) => `$${Math.round(value).toLocaleString('en-US')}`;
const usd = (value: number) => formatSlot(slot.usd(value)!);

/**
 * Generated text with its snapshot values highlighted, as on screen. Satori has no inline layout,
 * so the text is laid out word by word in a wrapping row; a marked value stays one unbroken piece.
 */
function rich(text: string | null | undefined, style: Record<string, unknown>): Node | null {
  if (!text) return null;
  const size = Number(style.fontSize ?? 20);
  const pieces: Node[] = [];
  for (const part of segments(text)) {
    if (part.marked) {
      pieces.push(h('div', { ...mark, marginRight: size * 0.26, padding: '0 2px' }, part.text.trim()));
      continue;
    }
    for (const word of part.text.split(/\s+/).filter(Boolean)) {
      // Punctuation right after a value sticks to it instead of opening a gap.
      if (/^[.,;:)%]/.test(word) && pieces.length) {
        const last = pieces[pieces.length - 1];
        (last.props.style as Record<string, unknown>).marginRight = 0;
        pieces.push(h('div', { marginRight: size * 0.26 }, word));
      } else pieces.push(h('div', { marginRight: size * 0.26 }, word));
    }
  }
  return h('div', { flexWrap: 'wrap', alignItems: 'baseline', rowGap: Math.round(size * 0.18), ...style }, ...pieces);
}

const groups: Record<WhoGroup, { label: string; phrase: string; color: string }> = {
  entry: { label: 'Large entries held', phrase: 'large-entry wallets that held', color: '#8a6100' },
  buyOnly: { label: 'Bought only', phrase: 'buy-only wallets', color: '#0a7a4a' },
  twoWay: { label: 'Bought and sold', phrase: 'wallets that bought and sold', color: '#6b4bd1' },
  sellOnly: { label: 'Sold only', phrase: 'sell-only wallets', color: '#d0242b' },
};

let brandAvatar: Promise<string> | undefined;
const loadBrandAvatar = () => (brandAvatar ??= readFile(new URL('../../web/public/assets/haircut-mark.svg', import.meta.url))
  .then((image) => `data:image/svg+xml;base64,${image.toString('base64')}`));

/** One row of a money comparison: what a sale returns, drawn to the size of the sale. */
const moneyRow = (label: string, value: number, of: number) => h('div', { alignItems: 'center', gap: 20, height: 46 },
  h('div', { width: 290, fontSize: 22, color: ink.soft }, label),
  h('div', { flex: 1, height: 22, gap: 4 },
    h('div', { width: `${Math.max(0.4, Math.min(100, value / of * 100))}%`, height: 22, background: '#2340e0', borderRadius: 5 }),
    h('div', { flex: 1, height: 22, borderRadius: 5, backgroundImage: 'repeating-linear-gradient(-45deg, #e0343b 0px, #e0343b 5px, #fbd9da 5px, #fbd9da 10px)' })),
  h('div', { width: 120, justifyContent: 'flex-end', fontSize: 27, fontWeight: 800 }, dollars(value)));

interface CardModel { headline: string; dek: string | null; post: string[]; hero: Node; body: Node; note: string }

/** What the card and its X draft say. Null when the case has no such evidence. */
export function shareModel(view: TokenCase, topic: ShareTopic): CardModel | null {
  const { exitCase: read, token, flow, who } = view;
  const seed = `${token.mint}|${read.asOf}|${topic}`;
  const ticker = Array.from(token.symbol.trim() || token.mint.slice(0, 6)).slice(0, 16).join('');
  const hue = verdictHue[read.verdict];
  const slots: Slots = { ...constants, ticker: slot.ticker(ticker) };
  const stamp = say('SNAPSHOT', 'x_post', { as_of: slot.time(read.asOf) }, seed);
  const big = (value: string, label: string, tone = hue) => h('div', { flexDirection: 'column', gap: 4 },
    h('div', { fontSize: 25, color: ink.soft }, label), h('div', { fontFamily: 'Bricolage', fontSize: 156, fontWeight: 700, letterSpacing: -6, lineHeight: 1, color: tone }, value));

  if (topic === 'exit') {
    const now = read.now.returnUsd;
    if (now == null) return null;
    const then = read.before?.sale.returnUsd ?? null;
    const post: Slots = {
      ...slots, now: slot.usd(Math.round(now)), before: slot.usd(then == null ? null : Math.round(then)), hours: slot.text(read.before ? `${Math.round(read.before.hours)}h` : null),
      cut: slot.pct(haircutOf(read.now)), better: slot.count(read.baseline?.better), pools: slot.count(read.baseline?.pools),
    };
    return {
      headline: read.headline, dek: read.why,
      post: fitPost([
        { text: say(then == null ? 'POST_EXIT_CASE_NOW' : 'POST_EXIT_CASE', 'x_post', post, seed), required: true },
        { text: read.baseline ? say('POST_EXIT_BASELINE', 'x_post', post, seed) : null, required: false },
        { text: say('POST_EXIT_LIMIT', 'x_post', post, seed), required: true },
        { text: stamp, required: true },
      ]),
      hero: big(`${formatSlot(slot.pct(haircutOf(read.now))!)} haircut`, `Selling ${dollars(read.now.saleUsd)} of $${ticker.toUpperCase()} returns ${dollars(now)}`, '#d0242b'),
      body: h('div', { flexDirection: 'column', gap: 6 },
        then == null ? null : moneyRow(`${Math.round(read.before!.hours)}h earlier`, then, read.now.saleUsd),
        moneyRow('At this snapshot', now, read.now.saleUsd),
        read.baseline ? moneyRow(`Median of ${read.baseline.pools} active pools`, read.baseline.medianUsd, read.now.saleUsd) : null),
      note: plain(read.caveat),
    };
  }
  if (topic === 'liquidity') {
    if (flow.reserveBefore == null || flow.reserveNow == null || flow.change == null || flow.hours == null) return null;
    const line = say('SHARE_RESERVE', 'x_post', { ...slots, hours: slot.count(flow.hours), before: slot.usd(flow.reserveBefore), after: slot.usd(flow.reserveNow), change: slot.change(flow.change) }, seed) ?? '';
    const max = Math.max(flow.reserveBefore, flow.reserveNow);
    const bar = (label: string, value: number, color: string) => h('div', { flexDirection: 'column', gap: 8 },
      h('div', { justifyContent: 'space-between', fontSize: 22, color: ink.soft }, h('span', {}, label), h('span', { fontSize: 27, fontWeight: 800, color: ink.text }, usd(value))),
      h('div', { height: 26, background: ink.line, borderRadius: 5 }, h('div', { width: `${Math.max(0.4, value / max * 100)}%`, height: 26, borderRadius: 5, background: color })));
    return {
      headline: line, dek: flow.text[1] ?? null, post: fitPost([{ text: line, required: true }, { text: stamp, required: true }]),
      hero: big(plain(formatSlot(slot.change(flow.change)!)), `$${ticker.toUpperCase()} main pool reserve in ${Math.round(flow.hours)}h`),
      body: h('div', { flexDirection: 'column', gap: 16 }, bar('Earlier reading', flow.reserveBefore, '#8b93a3'), bar('At this snapshot', flow.reserveNow, hue)),
      note: say('SHARE_RESERVE_NOTE', 'notice', {}, seed) ?? '',
    };
  }
  const points = who.points.map((point) => ({ ...point, volume: point.boughtUsd + point.soldUsd })).filter((point) => point.volume > 0);
  const lead = [...who.groups].sort((a, b) => b.share - a.share)[0];
  if (!who.window || !lead || points.length < 2) return null;
  const line = say('SHARE_WALLETS', 'x_post', { ...slots, share: slot.pct(lead.share), group: slot.text(groups[lead.key].phrase), trades: slot.count(who.window.trades) }, seed) ?? '';
  const high = Math.max(...points.map((point) => point.volume));
  const low = Math.min(...points.map((point) => point.volume));
  return {
    headline: line, dek: null,
    post: fitPost([{ text: line, required: true }, { text: say('SHARE_TRADES_THROUGH', 'x_post', { to: slot.time(who.window.to) }, seed), required: false }, { text: stamp, required: true }]),
    hero: big(plain(formatSlot(slot.pct(lead.share)!)), `of $${ticker.toUpperCase()} volume came from ${groups[lead.key].phrase}`),
    body: h('div', { flexDirection: 'column', gap: 8 },
      h('div', { height: 172, position: 'relative', background: ink.panel, borderRadius: 8 },
        h('div', { position: 'absolute', left: '50%', width: 1, height: 172, background: ink.line }),
        ...points.map((point) => {
          const radius = 3 + 9 * Math.sqrt(point.volume / high);
          const x = (walletMapSide((point.boughtUsd - point.soldUsd) / point.volume, point.wallet) + 1.1) / 2.2;
          const y = high === low ? 0.5 : Math.log(point.volume / low) / Math.log(high / low);
          return h('div', { position: 'absolute', left: `${3 + x * 94}%`, top: `${10 + (1 - y) * 80}%`, width: radius * 2, height: radius * 2,
            marginLeft: -radius, marginTop: -radius, borderRadius: radius, background: `${groups[point.group].color}99` });
        })),
      h('div', { justifyContent: 'space-between', fontSize: 17, color: ink.soft }, h('span', {}, 'Sold only'), h('span', {}, 'Even'), h('span', {}, 'Bought only'))),
    note: plain(say('SHARE_WINDOW', 'notice', { from: slot.time(who.window.from), to: slot.time(who.window.to), wallets: slot.count(who.window.wallets), trades: slot.count(who.window.trades) }, seed) ?? ''),
  };
}

async function render(read: ExitCase, model: CardModel): Promise<Buffer> {
  const hue = verdictHue[read.verdict];
  const [avatar, icon] = await Promise.all([loadBrandAvatar(), coverIcon(read.image)]);
  const draw = async (token: string | null) => {
    // Satori adds padding to a fixed width, so the margins come from an inset inner box.
    const tree = h('div', { width: 1200, height: 675, position: 'relative', fontFamily: 'Inter', color: ink.text, background: '#ffffff' }, h('div', { position: 'absolute', left: 56, top: 40, width: 1088, height: 601, flexDirection: 'column' },
      h('div', { alignItems: 'center', gap: 14 },
        token ? { type: 'img', props: { src: token, width: 52, height: 52, style: { borderRadius: 26 } } } : null,
        h('div', { padding: '7px 16px', borderRadius: 8, fontSize: 22, fontWeight: 800, color: '#ffffff', background: hue }, verdictName[read.verdict]),
        h('div', { marginLeft: 'auto', alignItems: 'center', gap: 11, fontSize: 21, fontWeight: 800 },
          { type: 'img', props: { src: avatar, width: 34, height: 34 } }, h('div', { fontFamily: 'Bricolage', fontWeight: 700, fontSize: 29, letterSpacing: -0.8 }, 'Haircut'))),
      h('div', { marginTop: 26 }, model.hero),
      model.dek ? rich(model.dek, { fontSize: 25, color: ink.soft, lineHeight: 1.25, marginTop: 14 }) : null,
      h('div', { flexDirection: 'column', marginTop: 'auto' }, model.body),
      h('div', { marginTop: 20, paddingTop: 16, borderTop: `1px solid ${ink.line}`, justifyContent: 'space-between', gap: 24, fontSize: 16, color: ink.muted },
        h('div', { flex: 1, minWidth: 0 }, `${read.asOf.slice(0, 16).replace('T', ' ')} UTC · ${model.note}`),
        h('div', { color: ink.text, fontWeight: 600, flexShrink: 0 }, 'Powered by CoinGecko API'))));
    const svg = await satori(tree as never, { width: 1200, height: 675, fonts: await loadFonts() });
    return new Resvg(svg).render().asPng();
  };
  try {
    return await draw(icon);
  } catch (error) {
    if (!icon) throw error;
    return draw(null);
  }
}

/** The share card of a case as a PNG. Null when the case has no such evidence. */
export async function cardPng(view: TokenCase, topic: ShareTopic): Promise<Buffer | null> {
  const model = shareModel(view, topic);
  return model && render(view.exitCase, model);
}
