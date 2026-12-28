import { describe, expect, it } from 'vitest';
import type { CasesView } from '../shared/types.ts';
import { xLength, xLimit } from '../shared/share.ts';
import { coinParts } from '../web/src/components/coin';
import { guessPost, rounds } from '../web/src/components/guess';

/** Area beyond the cut of a disc of radius 100, by integration, as a share of the disc. */
function slice(d: number) {
  const steps = 20000;
  let area = 0;
  for (let index = 0; index < steps; index++) {
    const x = d + (100 - d) * (index + 0.5) / steps;
    area += 2 * Math.sqrt(Math.max(0, 1e4 - x * x)) * (100 - d) / steps;
  }
  return area / (Math.PI * 1e4);
}

describe('coin', () => {
  it('cuts off exactly the share that does not come back', () => {
    for (const share of [0.001, 0.05, 0.143, 0.373, 0.5, 0.83, 0.999]) expect(slice(coinParts(share).d)).toBeCloseTo(share, 4);
  });

  it('stays whole without a haircut and is all slice when nothing comes back', () => {
    expect(coinParts(0).cut).toBe('');
    expect(coinParts(1).kept).toBe('');
  });
});

describe('guess rounds', () => {
  const sale = (returnUsd: number | null) => ({ saleUsd: 1000, returnUsd });
  const read = (symbol: string, returnUsd: number | null) => ({ symbol, mint: symbol, snapshotId: 1, asOf: '2026-12-19T07:48:00Z', now: sale(returnUsd) });
  const view = (cases: unknown[], controls: unknown[]) => ({ cases, controls }) as CasesView;
  const control = { symbol: 'JUP', mint: 'JUP', sale: sale(999), recordedAt: '2026-12-27T20:35:00Z' };

  it('skips a token without an estimate and puts one established token in the middle', () => {
    const list = rounds(view([read('a', 600), read('b', null), read('c', 800), read('d', 500)], [control]));
    expect(list.map((round) => round.ticker)).toEqual(['$A', '$C', '$JUP', '$D']);
  });

  it('offers no game when no case is ready', () => {
    expect(rounds(view([], [control]))).toEqual([]);
  });

  it('keeps the link to the page in the post, even with a long ticker', () => {
    const [worst] = rounds(view([read('LONGTICKER12345', 1)], []));
    const post = guessPost({ saleUsd: 1000, tokens: 5, miss: 999, worst }, 'https://haircut.example/');
    expect(post).toContain('https://haircut.example/');
    expect(xLength(post)).toBeLessThanOrEqual(xLimit);
  });
});
