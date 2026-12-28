import { createHash } from 'node:crypto';
import { isAddress } from '@solana/kit';
import { LRUCache } from 'lru-cache';
import { saleEstimate } from '../shared/exit-cost.ts';
import { methodology as m } from '../shared/methodology.ts';
import type { LiquidityFlow, Meta, TokenRow, Verdict, WalletExposure, WalletHolding } from '../shared/types.ts';
import { cgUncached, creditsPaused, num, sourceMode } from './coingecko.ts';
import { constants } from './copy/narratives.ts';
import { say, slot, type Slots } from './copy/render.ts';
import { baselineReturns, exitCase } from './lifecycle/exit-cost.ts';
import { liquidityFlow } from './lifecycle/liquidity.ts';
import { latestSnapshot, meta, observationsNear } from './store.ts';
import { liveRow, NotFound } from './views/case.ts';
import { rowsWithFlow } from './views/cases.ts';

/**
 * Wallet Exposure: a wallet's Solana tokens, what selling each position into its main pool returns, and which pools are
 * draining. See docs/ARCHITECTURE.md#wallet-exposure. Read-only: an address in, no signature, nothing stored.
 */

/** An address typed or pasted as a link (Solscan, Solana Explorer, SolanaFM, Phantom profile …). Null when none is found. */
export function walletAddress(input: string): string | null {
  const text = input.trim();
  if (isAddress(text)) return text;
  const candidates = text.split(/[/?#&=\s]+/).filter((part) => part.length >= 32 && part.length <= 44);
  return candidates.find((part) => isAddress(part)) ?? null;
}

/** One holding as `onchain/wallets/{address}/balances` lists it. */
export interface Balance {
  address: string;
  token_type: string;
  name: string | null;
  symbol: string | null;
  value_usd: string | number | null;
  total_reserve_in_usd: string | number | null;
  h24_price_change_percentage: string | number | null;
}

export interface Balances { total_value_usd: string | number | null; total_holdings: number | null; balances: Balance[] }

const base = new Set<string>(m.walletBase);

/** Sorts holdings into base assets, untrusted prices, tokens to check and the rest. */
export function pickHoldings(input: Balances) {
  let baseUsd = 0;
  let thin = 0;
  let thinUsd = 0;
  const tokens = new Map<string, { mint: string; symbol: string; name: string; valueUsd: number; priceChange24h: number | null }>();
  for (const b of input.balances ?? []) {
    const value = num(b.value_usd);
    if (!value || value <= 0) continue;
    if (b.token_type === 'native' || base.has(b.address)) { baseUsd += value; continue; }
    const reserve = num(b.total_reserve_in_usd);
    if (!isAddress(b.address) || reserve == null || reserve < m.wallet.minReserve) { thin++; thinUsd += value; continue; }
    const seen = tokens.get(b.address);
    if (seen) seen.valueUsd += value;
    else tokens.set(b.address, {
      mint: b.address, symbol: (b.symbol ?? '').slice(0, 18) || b.address.slice(0, 6), name: (b.name ?? '').slice(0, 60),
      valueUsd: value, priceChange24h: num(b.h24_price_change_percentage),
    });
  }
  const sorted = [...tokens.values()].sort((a, b) => b.valueUsd - a.valueUsd);
  const rest = sorted.slice(m.wallet.tokensMax);
  return {
    valueUsd: num(input.total_value_usd), holdings: input.total_holdings ?? input.balances?.length ?? 0, read: input.balances?.length ?? 0,
    baseUsd, thin, thinUsd, beyond: rest.length, beyondUsd: rest.reduce((sum, t) => sum + t.valueUsd, 0),
    toCheck: sorted.slice(0, m.wallet.tokensMax),
  };
}

type Picked = ReturnType<typeof pickHoldings>;
/** A holding's token as read: its row, where it came from, and its Liquidity Flow. */
export type Found = { row: TokenRow; source: 'snapshot' | 'live'; flow?: LiquidityFlow };

const verdictOrder: Record<Verdict, number> = { Dead: 0, Draining: 1, Healthy: 2, Unknown: 3 };

/** The whole answer from what was read. Pure, so tests replay it. */
export function exposure(picked: Picked, found: Map<string, Found>, baseline: number[], info: Meta, readAt: string, seed: string): WalletExposure {
  const holdings = picked.toCheck.map((token): WalletHolding => {
    const hit = found.get(token.mint);
    if (!hit) return { mint: token.mint, symbol: token.symbol, name: token.name, image: null, valueUsd: token.valueUsd, source: 'none', case: null, sale: null, saleBefore: null };
    const { row, source, flow } = hit;
    const read = exitCase(row, flow, baseline, { asOf: source === 'snapshot' ? info.asOf ?? readAt : readAt, snapshotId: source === 'snapshot' ? info.snapshotId ?? null : null });
    return {
      mint: token.mint, symbol: row.symbol || token.symbol, name: row.name || token.name, image: row.image, valueUsd: token.valueUsd, source, case: read,
      sale: saleEstimate(row.dex, row.metrics.reserveUsd, token.valueUsd),
      saleBefore: read.before ? saleEstimate(row.dex, read.before.reserveUsd, token.valueUsd) : null,
    };
  });
  // Worst first: the money a sale leaves in the pool, then the verdict.
  holdings.sort((a, b) => (b.sale?.lossUsd ?? -1) - (a.sale?.lossUsd ?? -1)
    || verdictOrder[a.case?.verdict ?? 'Unknown'] - verdictOrder[b.case?.verdict ?? 'Unknown'] || b.valueUsd - a.valueUsd);
  const read = holdings.filter((holding) => holding.sale?.returnUsd != null);
  const total = (list: WalletHolding[], value: (holding: WalletHolding) => number) => list.reduce((sum, holding) => sum + value(holding), 0);
  const valueUsd = total(read, (holding) => holding.valueUsd);
  const returnUsd = total(read, (holding) => holding.sale!.returnUsd!);
  const unread = holdings.filter((holding) => !read.includes(holding));
  const verdicts = (['Healthy', 'Draining', 'Dead', 'Unknown'] as const).map((verdict) => {
    const list = holdings.filter((holding) => (holding.case?.verdict ?? 'Unknown') === verdict);
    return { verdict, count: list.length, valueUsd: total(list, (holding) => holding.valueUsd) };
  });
  const risky = verdicts.filter(({ verdict }) => verdict === 'Draining' || verdict === 'Dead');
  const slots: Slots = {
    ...constants, value: slot.usd(valueUsd), returned: slot.usd(returnUsd), loss: slot.usd(valueUsd - returnUsd), n: slot.count(read.length),
    risky_n: slot.count(risky.reduce((sum, group) => sum + group.count, 0) || null), risky_usd: slot.usd(risky.reduce((sum, group) => sum + group.valueUsd, 0)),
    unread: slot.count(unread.length || null), unread_usd: slot.usd(total(unread, (holding) => holding.valueUsd)),
    thin: slot.count(picked.thin || null), thin_usd: slot.usd(picked.thinUsd),
    beyond: slot.count(picked.beyond || null), beyond_usd: slot.usd(picked.beyondUsd), base_usd: slot.usd(picked.baseUsd || null),
  };
  const line = (code: string) => say(code, 'wallet', slots, seed);
  return {
    meta: info, readAt, holdings, verdicts,
    totals: { valueUsd, returnUsd, lossUsd: valueUsd - returnUsd, read: read.length, checked: holdings.length, walletUsd: picked.valueUsd },
    headline: line(!holdings.length ? 'WALLET_EMPTY' : read.length ? 'WALLET_HEADLINE' : 'WALLET_UNREAD_ALL') ?? '',
    body: line(risky.some((group) => group.count) ? 'WALLET_RISKY' : 'WALLET_CLEAR') ?? '',
    notes: ['WALLET_LIMIT', 'WALLET_UNREAD', 'WALLET_THIN', 'WALLET_BEYOND', 'WALLET_BASE'].map(line).filter((text): text is string => !!text),
  };
}

/** Wallet Exposure cannot run: no Analyst key, or CoinGecko refused. The message names no address. */
export class WalletUnavailable extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

/** Balances kept 10 minutes under a SHA-256 of the address, without the address itself. */
const balancesCache = new LRUCache<string, Balances>({ max: 200, ttl: 10 * 60000 });
const needsKey = 'Wallet Exposure needs a CoinGecko Analyst key (COINGECKO_API).';
const digest = (address: string) => createHash('sha256').update(address).digest('hex');

async function balances(address: string): Promise<Balances> {
  const id = digest(address);
  const hit = balancesCache.get(id);
  if (hit) return hit;
  if (sourceMode() !== 'pro') throw new WalletUnavailable(503, needsKey);
  let response: any;
  try {
    response = await cgUncached(`/onchain/wallets/${address}/balances`, { networks: 'solana', per_page: m.wallet.holdingsRead, sort: 'value_usd_desc' });
  } catch (error) {
    // The upstream error text can contain the request path, so only the status travels on.
    const status = (error as { status?: number }).status ?? 502;
    if (sourceMode() !== 'pro') throw new WalletUnavailable(503, needsKey);
    if (status === 404) throw new NotFound('CoinGecko lists no Solana holdings for this address.');
    if (status === 503 && (error as Error).message === creditsPaused) throw new WalletUnavailable(503, creditsPaused);
    throw new WalletUnavailable(status === 429 ? 429 : 502, status === 429 ? 'CoinGecko rate limit reached. Try again in a minute.' : 'CoinGecko could not return this wallet\'s holdings. Try again shortly.');
  }
  const attributes = response?.data?.attributes ?? {};
  const kept: Balances = {
    total_value_usd: attributes.total_value_usd ?? null, total_holdings: attributes.total_holdings ?? null,
    balances: (attributes.balances ?? []).filter((b: Balance & { network?: string }) => !b.network || b.network === 'solana').map((b: Balance) => ({
      address: b.address, token_type: b.token_type, name: b.name, symbol: b.symbol, value_usd: b.value_usd,
      total_reserve_in_usd: b.total_reserve_in_usd, h24_price_change_percentage: b.h24_price_change_percentage,
    })),
  };
  balancesCache.set(id, kept);
  return kept;
}

/** The full check: CoinGecko balances, then each picked token from the latest snapshot or a live pool read. */
export async function walletExposure(address: string): Promise<WalletExposure> {
  const picked = pickHoldings(await balances(address));
  if (!picked.read) throw new NotFound('CoinGecko lists no Solana holdings for this address.');
  const snapshot = await latestSnapshot();
  const [info, read] = await Promise.all([meta(snapshot), snapshot ? rowsWithFlow(snapshot) : { rows: [] as TokenRow[], flows: new Map<string, LiquidityFlow>() }]);
  const observed = new Map(read.rows.map((row) => [row.mint, row]));
  const found = new Map<string, Found>();
  const live: string[] = [];
  for (const { mint } of picked.toCheck) {
    const row = observed.get(mint);
    if (row) { found.set(mint, { row, source: 'snapshot', flow: read.flows.get(mint) }); continue; }
    try {
      found.set(mint, { row: await liveRow(mint), source: 'live' });
      live.push(mint);
    } catch (error) {
      if (!(error instanceof NotFound)) throw error;
    }
  }
  // A live read is compared with the token's stored observation about `liquidityFlow.hours` earlier, when there is one.
  if (live.length) {
    const now = new Date();
    const earlier = await observationsNear(live, new Date(now.getTime() - m.liquidityFlow.hours * 3600000), m.liquidityFlow.toleranceHours * 3600000);
    for (const [mint, before] of earlier) {
      const hit = found.get(mint)!;
      hit.flow = liquidityFlow(hit.row, { pool: hit.row.pool, dex: hit.row.dex, metrics: before.metrics, asOf: before.asOf }, now, `${mint}|${now.toISOString()}|liquidity`);
    }
  }
  const readAt = new Date().toISOString();
  // The seed never carries the address itself.
  const seed = `${digest(address).slice(0, 16)}|${info.asOf ?? readAt}`;
  return exposure(picked, found, info.asOf ? baselineReturns(read.rows, info.asOf) : [], info, readAt, seed);
}
