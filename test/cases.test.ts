import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { check } from '../server/copy/render.ts';
import { caseDir, readCases, replay } from '../scripts/cases.ts';

const cases = readCases();

describe('frozen real cases', () => {
  it('has cases to replay', () => expect(cases.length).toBeGreaterThan(0));

  for (const c of cases) {
    describe(`${c.id} ${c.token.symbol} (${c.group})`, () => {
      const result = replay(c);

      it('matches the expected state, reason, signals, verdict and sale return', () => {
        expect(result).toEqual(c.expected);
      });

      it('writes text that passes the faithfulness checks', () => {
        for (const text of [c.expected.why, c.expected.exit.headline, c.expected.exit.why, c.expected.exit.caveat]) {
          expect(check(text, []).filter((problem) => problem !== 'number not traced to a slot')).toEqual([]);
        }
        if (c.expected.state === 'Zombie') expect(c.expected.why).toMatch(/signals/i);
        if (c.expected.exit.returnUsd != null) expect(c.expected.exit.caveat).toMatch(/estimate/i);
      });

      if (c.transition) {
        it('stores the same reason on the transition', () => expect(c.transition!.reason).toBe(c.stored.why));
      }

      if (c.group === 'control') {
        it('raises no Dead verdict on a liquid control', () => expect(c.expected.exit.verdict).not.toBe('Dead'));
      }
    });
  }
});

describe('frozen case inputs are locked', () => {
  // SHA-256 of each case without `expected`. Inputs are real CoinGecko observations; only `pnpm validate:replay --write`
  // may change `expected`. A new case adds its line here when it is frozen.
  const lock = JSON.parse(readFileSync('validation/cases.lock.json', 'utf8')) as Record<string, string>;
  const files = Object.keys(lock);

  it('every case is in the lock and every locked case exists', () => {
    expect(files.sort()).toEqual(readdirSync(caseDir).filter((file) => file.endsWith('.json')).sort());
  });

  for (const file of files) {
    it(`${file} inputs are unchanged`, () => {
      const { expected: _expected, ...inputs } = JSON.parse(readFileSync(`${caseDir}/${file}`, 'utf8'));
      expect(createHash('sha256').update(JSON.stringify(inputs)).digest('hex')).toBe(lock[file]);
    });
  }
});
