import { methodology } from '../../shared/methodology.ts';
import { coingeckoImage } from '../../shared/icons.ts';
import { mintOf, num } from '../coingecko.ts';
import type { Metrics } from '../../shared/types.ts';

export interface PoolObservation {
  pool: string;
  mint: string;
  symbol: string;
  name: string;
  image: string | null;
  /** The coin behind the CoinGecko link. It comes with every pool, so no token is asked about on its own. */
  coingeckoId: string | null;
  dex: string;
  poolCreatedAt: string | null;
  metrics: Metrics;
}

function window<T extends string>(source: Record<string, unknown> | undefined, keys: T[]) {
  return Object.fromEntries(keys.map((key) => [key, num(source?.[key])])) as Record<T, number | null>;
}

export function normalizePool(item: any, included: Map<string, any>): PoolObservation | null {
  const a = item?.attributes;
  const baseId = item?.relationships?.base_token?.data?.id;
  const mint = mintOf(baseId);
  if (!a?.address || !mint) return null;
  const token = included.get(baseId)?.attributes;
  const tx = a.transactions ?? {};
  const price = num(a.base_token_price_usd);
  const [pairSymbol] = String(a.name ?? '').split(' / ');
  return {
    pool: a.address,
    mint,
    symbol: token?.symbol ?? pairSymbol ?? mint.slice(0, 4),
    name: token?.name ?? pairSymbol ?? mint.slice(0, 6),
    image: token?.image_url && token.image_url !== 'missing.png' ? coingeckoImage(token.image_url) : null,
    coingeckoId: token?.coingecko_coin_id || null,
    dex: item?.relationships?.dex?.data?.id ?? 'unknown',
    poolCreatedAt: a.pool_created_at ?? null,
    metrics: {
      priceUsd: price,
      reserveUsd: num(a.reserve_in_usd),
      volume: window(a.volume_usd, ['h6', 'h24']),
      trades: { h24: sumOrNull(tx.h24?.buys, tx.h24?.sells) },
      wallets: { h6: num(tx.h6?.unique_traders), h24: num(tx.h24?.unique_traders) },
      buyers24h: num(tx.h24?.buyers),
      sellers24h: num(tx.h24?.sellers),
    },
  };
}

function sumOrNull(a: unknown, b: unknown) {
  const x = num(a);
  const y = num(b);
  return x == null && y == null ? null : (x ?? 0) + (y ?? 0);
}

/**
 * Main pool: the largest pool that traded in the last 24h, if its reserve is at least `mainPoolActiveShare` of the
 * largest reserve; otherwise the largest reserve. Idle pools can hold a large reserve while trading happens
 * elsewhere, and a dust pool with a few trades must not stand for the token. See docs/ARCHITECTURE.md#main-pool.
 */
export function mainPool<T extends PoolObservation>(pools: T[]): T | undefined {
  const reserve = (pool: PoolObservation) => pool.metrics.reserveUsd ?? 0;
  const largest = pools.reduce<T | undefined>((best, pool) => (!best || reserve(pool) > reserve(best) ? pool : best), undefined);
  if (!largest) return undefined;
  const floor = reserve(largest) * methodology.mainPoolActiveShare;
  const active = pools.filter((pool) => (pool.metrics.trades.h24 ?? 0) > 0 && reserve(pool) >= floor);
  return active.reduce<T | undefined>((best, pool) => (!best || reserve(pool) > reserve(best) ? pool : best), undefined) ?? largest;
}

export function normalizeList(response: any): PoolObservation[] {
  const included = new Map<string, any>((response?.included ?? []).map((item: any) => [item.id, item]));
  return (response?.data ?? []).map((item: any) => normalizePool(item, included)).filter(Boolean) as PoolObservation[];
}
