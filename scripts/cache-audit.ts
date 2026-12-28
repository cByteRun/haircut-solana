/**
 * pnpm cache:audit — sizes, headers and times of the shared reads, in this process, from the store in STORE_DIR.
 * Each must answer a repeated read with 304. `answerLimit` is Vercel's limit for a function's body.
 */
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { app } from '../server/app.ts';

const answerLimit = 4.5 * 1024 * 1024;
const results = [];
for (const path of ['/api/cases', '/api/tokens']) {
  const started = performance.now();
  const response = await app.request(path);
  if (!response.ok) throw new Error(`${path} returned HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const coldMs = Math.round(performance.now() - started);
  if (bytes.length > answerLimit) throw new Error(`${path} has ${bytes.length} bytes, over the limit of ${answerLimit}`);
  const etag = response.headers.get('etag');
  if (!etag) throw new Error(`${path} has no ETag`);
  const conditional = await app.request(path, { headers: { 'if-none-match': etag } });
  if (conditional.status !== 304) throw new Error(`${path} did not answer the conditional request with 304`);
  results.push({ path, asOf: JSON.parse(bytes.toString()).meta.asOf, coldMs, jsonBytes: bytes.length, gzipBytes: gzipSync(bytes).length,
    brotliBytes: brotliCompressSync(bytes).length, browser: response.headers.get('cache-control'), edge: response.headers.get('cdn-cache-control') });
}
console.log(JSON.stringify(results, null, 2));
process.exit(0);
