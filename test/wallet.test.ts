import { describe, expect, it } from 'vitest';
import { saleEstimate } from '../shared/exit-cost.ts';
import { plain } from '../shared/marks.ts';
import { methodology as m } from '../shared/methodology.ts';
import type { LiquidityFlow, Meta, TokenRow } from '../shared/types.ts';
import { forbidden } from '../server/copy/render.ts';
import { exposure, pickHoldings, walletAddress, type Balance, type Found } from '../server/wallet.ts';

/** Wallet Exposure, docs/ARCHITECTURE.md#wallet-exposure. Synthetic, illustrative holdings: not a real wallet. */
const address = 'H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS';
const mintA = 'BZLbGTNCSFfoth2GYDtwr7e4imWzpR5jqcUuGEwr646K';
const mintB = 'MNDEFzGvMt87ueuHvVU9VcTqsAP5b3fTGPsHuuPA5ey';
const mintC = '4LLbsb5ReP3yEtYzmXewyGjcir5uXtKFURtaEUVC2AHs';
const balance = (mint: string, value: number, reserve: number | null, type = 'spl'): Balance => ({
  address: mint, token_type: type, name: mint.slice(0, 4), symbol: mint.slice(0, 3), value_usd: String(value),
  total_reserve_in_usd: reserve == null ? null : String(reserve), h24_price_change_percentage: '1.5',
});
const info: Meta = { asOf: '2026-12-12T19:29:00.000Z', source: 'pro', snapshots: 1, collecting: false, methodology: m.version };
const row = (mint: string, state: TokenRow['state'], reserveUsd: number, dex = 'pumpswap') =>
  ({ mint, pool: mint, dex, symbol: mint.slice(0, 3), name: mint.slice(0, 4), image: null, state, score: 3, reason: 'Synthetic reason.', why: '', metrics: { reserveUsd } }) as unknown as TokenRow;
const outflow = (before: number, now: number) =>
  ({ level: 'Outflow', from: '2026-12-12T13:29:00.000Z', hours: 6, reserveBefore: before, reserveNow: now, change: now / before - 1, depth: null, lp: null }) as unknown as LiquidityFlow;
const check = (picked: ReturnType<typeof pickHoldings>, found: [string, Found][]) => exposure(picked, new Map(found), [], info, info.asOf!, 'seed');

describe('walletAddress', () => {
  it('accepts an address and explorer links, rejects anything else', () => {
    expect(walletAddress(address)).toBe(address);
    expect(walletAddress(`https://solscan.io/account/${address}?cluster=mainnet`)).toBe(address);
    expect(walletAddress(`https://explorer.solana.com/address/${address}`)).toBe(address);
    expect(walletAddress('hello')).toBeNull();
    expect(walletAddress('0x52908400098527886E0F7030069857D2E4169EE7')).toBeNull();
  });
});

describe('pickHoldings', () => {
  it('counts base assets, leaves out thin pools and sorts the rest', () => {
    const picked = pickHoldings({ total_value_usd: '10000', total_holdings: 5, balances: [
      balance('11111111111111111111111111111111', 5000, null, 'native'), balance(m.walletBase[2], 1000, 9e9),
      balance(mintA, 2500, 50000), balance(mintB, 1200, 100), balance(mintC, 300, 2000),
    ] });
    expect(picked).toMatchObject({ baseUsd: 6000, thin: 1, thinUsd: 1200 });
    expect(picked.toCheck.map((token) => token.mint)).toEqual([mintA, mintC]);
  });
});

describe('exposure', () => {
  const picked = pickHoldings({ total_value_usd: '10000', total_holdings: 3, balances: [balance(mintA, 6000, 100000), balance(mintB, 3000, 100000), balance(mintC, 1000, 100000)] });

  it('prices each position against its own pool, now and before, and puts the largest loss first', () => {
    const result = check(picked, [
      [mintA, { row: row(mintA, 'Alive', 1e6), source: 'snapshot' }],
      [mintB, { row: row(mintB, 'Alive', 6000), source: 'snapshot', flow: outflow(12000, 6000) }],
      [mintC, { row: row(mintC, 'Zombie', 50000), source: 'snapshot' }],
    ]);
    expect(result.holdings.map((holding) => holding.mint)).toEqual([mintB, mintA, mintC]);
    const [thin] = result.holdings;
    // $3,000 into $3,000 of quote returns half; six hours earlier the quote side held $6,000.
    expect(thin.sale!.returnUsd).toBeCloseTo(1500);
    expect(thin.saleBefore!.returnUsd).toBeCloseTo(2000);
    expect(thin.case!.verdict).toBe('Draining');
    const returned = result.holdings.reduce((sum, holding) => sum + saleEstimate('pumpswap', holding.case!.reserveUsd, holding.valueUsd).returnUsd!, 0);
    expect(result.totals.returnUsd).toBeCloseTo(returned);
    expect(result.totals.lossUsd).toBeCloseTo(10000 - returned);
    expect(result.verdicts.map(({ verdict, count, valueUsd }) => [verdict, count, valueUsd])).toEqual([['Healthy', 1, 6000], ['Draining', 1, 3000], ['Dead', 1, 1000], ['Unknown', 0, 0]]);
  });

  it('keeps an unread token and a launch curve out of the dollar totals and says so', () => {
    const result = check(picked, [[mintA, { row: row(mintA, 'Alive', 1e6), source: 'snapshot' }], [mintB, { row: row(mintB, 'Alive', 6000, 'pump-fun'), source: 'live' }]]);
    expect(result.totals).toMatchObject({ valueUsd: 6000, read: 1, checked: 3 });
    expect(result.notes.map(plain).join(' ')).toContain('$4K');
    expect(result.holdings.find((holding) => holding.mint === mintB)!.sale!.returnUsd).toBeNull();
  });

  it('writes complete sentences without the address or forbidden wording', () => {
    const result = check(picked, [[mintB, { row: row(mintB, 'Dormant', 1), source: 'snapshot' }]]);
    for (const text of [result.headline, result.body, ...result.notes]) {
      expect(text).not.toMatch(forbidden);
      expect(text).not.toMatch(/\{\{|undefined|NaN|^$/);
    }
    expect(JSON.stringify(result)).not.toContain(address);
  });

  it('says there is nothing to price in an empty wallet', () => {
    const empty = pickHoldings({ total_value_usd: '0', total_holdings: 0, balances: [] });
    expect(check(empty, []).headline).not.toBe('');
  });
});
