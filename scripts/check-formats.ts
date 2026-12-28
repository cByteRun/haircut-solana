/**
 * One finding, every format: the Token Case page, the X draft and the PNG card must agree for a token.
 *   node scripts/check-formats.ts <mint> [apiBase] [snapshotId]   (default http://127.0.0.1:8787)
 * Prints a Markdown table; exits with 1 when a check fails.
 */
import { plain } from '../shared/marks.ts';
import { xLength, xLimit } from '../shared/share.ts';
import type { ShareDraft, TokenCase } from '../shared/types.ts';
import { attributedPost } from '../web/src/lib/format.ts';

const [mint, base = 'http://127.0.0.1:8787', snapshot] = process.argv.slice(2);
if (!mint) throw new Error('Usage: check-formats.ts <mint> [apiBase] [snapshotId]');
const query = snapshot ? `?snapshot=${snapshot}` : '';
const get = async <T>(path: string): Promise<T> => {
  const response = await fetch(base + path);
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json() as Promise<T>;
};
const [view, share, card] = await Promise.all([get<TokenCase>(`/api/tokens/${mint}${query}`), get<ShareDraft>(`/api/tokens/${mint}/share${query}`),
  fetch(`${base}/api/share/token/${mint}/card.png${query}`)]);
const read = view.exitCase;
const dollars = `$${Math.round(read.now.returnUsd ?? 0)}`;
const draft = attributedPost(share.post, 'https://haircut.example/case');
const png = Buffer.from(await card.arrayBuffer());
const checks: [string, boolean, string][] = [
  ['Same return on the page and in the post', plain(read.headline).includes(dollars) && draft.includes(dollars), dollars],
  ['Same baseline on the page and in the post', !read.baseline || !/active pools/.test(draft) || draft.includes(`${read.baseline.better} of ${read.baseline.pools}`), read.baseline ? `${read.baseline.better} of ${read.baseline.pools}` : 'none'],
  ['The post says it is an estimate', /Estimate/.test(draft), ''],
  ['The post carries the snapshot time', draft.includes(read.asOf.slice(0, 16).replace('T', ' ')), read.asOf],
  ['The post credits CoinGecko', draft.includes('Powered by CoinGecko API'), ''],
  ['The post fits X with its link', xLength(draft) <= xLimit, `${xLength(draft)} of ${xLimit}`],
  ['PNG renders', png.subarray(1, 4).toString() === 'PNG' && png.length > 10000, `${Math.round(png.length / 1024)} KB`],
];
console.log('| Check | Result | Value |\n| --- | --- | --- |');
for (const [name, ok, value] of checks) console.log(`| ${name} | ${ok ? 'pass' : '**fail**'} | ${value} |`);
console.log(`\nX draft:\n${draft}`);
process.exit(checks.every(([, ok]) => ok) ? 0 : 1);
