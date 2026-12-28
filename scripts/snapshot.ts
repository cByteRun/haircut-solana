/**
 * pnpm snapshot [--if-older <minutes>] — take one snapshot into the store in STORE_DIR. With `--if-older` nothing is
 * read from CoinGecko while the newest snapshot is younger than that.
 */
import { takeSnapshot } from '../server/snapshot.ts';
import { latestSnapshot } from '../server/store.ts';

const flag = process.argv.indexOf('--if-older');
const minutes = flag < 0 ? 0 : Number(process.argv[flag + 1]);
if (!Number.isFinite(minutes)) throw new Error('Usage: snapshot.ts [--if-older <minutes>]');
const latest = minutes ? await latestSnapshot() : null;
const result = latest && Date.now() - latest.asOf.getTime() < minutes * 60000
  ? { skipped: true, id: latest.id, asOf: latest.asOf.toISOString() } : await takeSnapshot();
console.log(JSON.stringify(result, null, 2));
process.exit(0);
