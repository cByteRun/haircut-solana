/**
 * Freeze one real observation as a validation case: inputs, previous observation, trade sample, holder data,
 * evidence links and the output Haircut stored. `test/cases.test.ts` replays every case.
 *
 *   node --env-file-if-exists=.env scripts/freeze-case.ts <id> <mint> <group> "<question>" [snapshotId]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import type { Trade } from '../shared/types.ts';
import { cg, num, solana, sourceMode } from '../server/coingecko.ts';
import { readManifest, storedToken } from '../server/storage/store.ts';
import { latestTokenSnapshot, rowsOf, snapshotById, tokenHistory } from '../server/store.ts';
import { walletConcentration } from '../server/detectors/zombie.ts';
import { methodology } from '../shared/methodology.ts';
import { flowWindowOk } from '../server/lifecycle/liquidity.ts';
import { replay, type Replay, type HolderInput } from './cases.ts';

const [id, mint, group, question, snapshotArg] = process.argv.slice(2);
if (!id || !mint || !group || !question) throw new Error('Usage: freeze-case.ts <id> <mint> <group> "<question>" [snapshotId]');

const token = await storedToken(mint);
const snapshot = snapshotArg ? await snapshotById(Number(snapshotArg)) : await latestTokenSnapshot(mint);
if (!token || !snapshot) throw new Error('No snapshot with this mint.');
const row = (await rowsOf(snapshot.id)).find((item) => item.mint === mint);
if (!row) throw new Error('This token is not in that snapshot.');
const asOf = snapshot.asOf.toISOString();
const history = (await tokenHistory(mint)).filter((reading) => reading.asOf < snapshot.asOf);
const wholeRow = async (at: Date) => {
  const { times } = await readManifest();
  const id = times.find((item) => item[1] === at.getTime())![0];
  return (await rowsOf(id)).find((item) => item.mint === mint) ?? null;
};
const before = history.at(-1);
const previous = before ? await wholeRow(before.asOf) : null;
// A case replays the classification, so it needs every metric of the reading before, not only its reserve and price.
if (before && !previous) throw new Error(`The snapshot before this one (${before.asOf.toISOString()}) is no longer stored in full. Pick a newer snapshot.`);
// The reserve high the snapshot classified against: the highest earlier reading in `reserveWindowHours`, as server/snapshot.ts reads it.
const highs = history.filter((reading) => reading.asOf.getTime() >= snapshot.asOf.getTime() - methodology.reserveWindowHours * 3600000)
  .map((reading) => reading.metrics.reserveUsd).filter((value) => value != null);

const trades: Trade[] = ((await cg(`${solana}/pools/${row.pool}/trades`, {}, 0))?.data ?? [])
  .map(({ attributes: a }: any) => ({ at: a.block_timestamp, kind: a.kind === 'sell' ? 'sell' : 'buy', usd: num(a.volume_in_usd) ?? 0, wallet: a.tx_from_address, tx: a.tx_hash }))
  .filter((trade: Trade) => trade.wallet && trade.usd > 0);

const info = (await cg(`${solana}/tokens/${mint}/info`, {}, 0))?.data?.attributes ?? {};
const holders: HolderInput = { top: null, top10Percent: num(info.holders?.distribution_percentage?.top_10) };
if (sourceMode() === 'pro') {
  try {
    holders.top = ((await cg(`${solana}/tokens/${mint}/top_holders`, { holders: 10 }, 0))?.data?.attributes?.holders ?? [])
      .map((holder: any) => ({ value: num(holder.value), percentage: num(holder.percentage), label: holder.label ?? null }));
  } catch (error) {
    console.warn('top_holders unavailable:', (error as Error).message);
  }
}

// Liquidity Flow: the same token's observation nearest `liquidityFlow.hours` earlier, kept only inside the tolerance.
const target = snapshot.asOf.getTime() - methodology.liquidityFlow.hours * 3600000;
const near = [...history].sort((a, b) => Math.abs(a.asOf.getTime() - target) - Math.abs(b.asOf.getTime() - target))[0];
const flowRow = near && flowWindowOk(snapshot.asOf, near.asOf) ? await wholeRow(near.asOf) : null;
if (near && flowWindowOk(snapshot.asOf, near.asOf) && !flowRow) throw new Error('The snapshot six hours earlier is no longer stored in full. Pick a newer snapshot.');
const flowBefore = flowRow ? { asOf: near.asOf.toISOString(), metrics: flowRow.metrics } : null;
const largest = [...trades].sort((a, b) => b.usd - a.usd).slice(0, 5);
const fetchedAt = new Date().toISOString();

const record = {
  id, group, question,
  token: { mint, symbol: token.symbol, name: token.name, pool: row.pool, dex: token.dex, poolCreatedAt: token.poolCreatedAt },
  snapshot: { id: snapshot.id, asOf, source: snapshot.source, trendingRank: row.trendingRank },
  previous: before && previous ? {
    asOf: before.asOf.toISOString(), state: previous.state, reserveUsd: previous.metrics.reserveUsd, metrics: previous.metrics,
    code: previous.code, reserveHigh: highs.length ? Math.max(...highs) : null,
  } : null,
  transition: previous && previous.state !== row.state ? { from: previous.state, to: row.state, reason: row.why } : null,
  metrics: row.metrics,
  holders,
  tradeSample: { fetchedAt, minutesAfterSnapshot: Math.round((Date.parse(fetchedAt) - Date.parse(asOf)) / 60000), trades },
  evidence: {
    pool: `https://www.geckoterminal.com/solana/pools/${row.pool}`,
    token: `https://solscan.io/token/${mint}`,
    largestTrades: largest.map((trade) => ({ usd: Math.round(trade.usd), kind: trade.kind, wallet: trade.wallet, tx: `https://solscan.io/tx/${trade.tx}` })),
    top5WalletShare: walletConcentration(trades).top5Share,
  },
  stored: { methodology: methodology.version, state: row.state, code: row.code, score: row.score, why: row.why },
  flowBefore,
  expected: null as unknown as Replay,
};

record.expected = replay(record);
mkdirSync('validation/cases', { recursive: true });
const file = `validation/cases/${id}-${token.symbol.replace(/[^\w-]/g, '').toLowerCase() || mint.slice(0, 6)}.json`;
writeFileSync(file, JSON.stringify(record, null, 2) + '\n');
console.log(`${file}: stored ${row.state} (${row.code}), now ${record.expected.state}, autopsy score ${record.expected.autopsyScore}, ${record.expected.exit.verdict}, returns ${record.expected.exit.returnUsd ?? 'n/a'}, flow ${record.expected.liquidity?.level ?? 'n/a'}${record.expected.liquidity?.lp ? ` LP ${record.expected.liquidity.lp}` : ''}, ${trades.length} trades ${record.tradeSample.minutesAfterSnapshot} min after snapshot`);
process.exit(0);
