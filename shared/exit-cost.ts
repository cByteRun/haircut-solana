import { methodology as m } from './methodology.ts';
import type { SaleEstimate } from './types.ts';

/** Launch curves price from virtual reserves, so their CoinGecko reserve does not say what a sale returns. */
export const bondingCurves = ['pump-fun', 'raydium-launchlab', 'meteora-dbc', 'moonshot', 'boop', 'heaven', 'believe'];
export const onCurve = (dex: string) => bondingCurves.some((name) => dex.includes(name));
/** Pools that follow x·y=k, where the estimate is exact before fees. */
export const constantProduct = (dex: string) => (m.liquidityPools as readonly string[]).includes(dex);

/**
 * Exit cost, docs/ARCHITECTURE.md#sale-and-haircut: tokens worth `saleUsd` sold into a balanced x·y=k pool. Half the reserve is
 * the quote side Q, so the sale returns S·Q/(Q+S) and leaves the price at (Q/(Q+S))² of where it was. Fees are not
 * included. Used by the server for every published figure and by the page for a size the reader types.
 */
export function saleEstimate(dex: string, reserveUsd: number | null, saleUsd: number = m.exitCost.saleUsd): SaleEstimate {
  const empty = { saleUsd, returnUsd: null, lossUsd: null, lossShare: null, priceDrop: null };
  if (onCurve(dex)) return { ...empty, model: 'curve' };
  if (reserveUsd == null || !Number.isFinite(reserveUsd) || reserveUsd < 0 || !(saleUsd > 0)) return { ...empty, model: 'none' };
  const kept = (reserveUsd / 2) / (reserveUsd / 2 + saleUsd);
  return {
    saleUsd, model: constantProduct(dex) ? 'exact' : 'rough',
    returnUsd: saleUsd * kept, lossUsd: saleUsd * (1 - kept), lossShare: 1 - kept, priceDrop: 1 - kept ** 2,
  };
}

/** The haircut: the share of the sale's price that does not come back. Null when the return is unavailable. */
export const haircutOf = (sale: Pick<SaleEstimate, 'saleUsd' | 'returnUsd'>) => (sale.returnUsd == null ? null : 1 - sale.returnUsd / sale.saleUsd);
