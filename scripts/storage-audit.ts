/**
 * pnpm storage:audit — read every file of the store in STORE_DIR and check it: the checksum of each file, readings in
 * time order that point at known snapshots, and no file the manifest does not name. Exit code 1 on any problem.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { checksum, storeDir } from '../server/storage/files.ts';
import { manifestFiles, shardOf } from '../server/storage/format.ts';
import { Draft, readManifest, snapshotRows } from '../server/storage/store.ts';

/** A deployment from the CLI may hold 100 MB of source files on Vercel Hobby; the code takes the rest. */
const storeLimit = 90 * 1024 * 1024;
const manifest = await readManifest();
const files = manifestFiles(manifest);
const problems: string[] = [];
for (const { file, sha256 } of files) {
  if (checksum(await readFile(join(storeDir(), file)).catch(() => Buffer.alloc(0))) !== sha256) problems.push(`${file}: missing or damaged`);
}
const named = new Set(files.map(({ file }) => file));
for (const folder of ['snapshots', 'tokens']) {
  for (const name of await readdir(join(storeDir(), folder)).catch(() => [])) if (!named.has(`${folder}/${name}`)) problems.push(`${folder}/${name}: not in the manifest`);
}
let readings = 0;
const tokens = problems.length ? new Map() : await new Draft(manifest).tokens();
if (!problems.length) {
  const known = new Set(manifest.times.map(([id]) => id));
  for (const token of tokens.values()) {
    const { id, ...lists } = token.readings;
    readings += id.length;
    if (!id.length || Object.values(lists).some((list) => (list as unknown[]).length !== id.length)) problems.push(`${token.mint}: readings of unequal length`);
    if (id.some((value: number, index: number) => !known.has(value) || value <= (id[index - 1] ?? 0))) problems.push(`${token.mint}: readings out of order or of an unknown snapshot`);
    if (!manifest.tokens[shardOf(token.mint)]) problems.push(`${token.mint}: in the wrong shard`);
  }
  for (const { id, tokens: count } of manifest.snapshots) if ((await snapshotRows(id)).length !== count) problems.push(`snapshot ${id}: not ${count} rows`);
}
const bytes = files.reduce((sum, file) => sum + file.bytes, 0);
if (bytes > storeLimit) problems.push(`${bytes} bytes, over the limit of ${storeLimit} for a deployment`);
console.log(JSON.stringify({
  format: manifest.format, version: manifest.version, taken: manifest.taken, newest: manifest.snapshots.at(-1)?.asOf ?? null, oldest: manifest.times[0] ? new Date(manifest.times[0][1]).toISOString() : null,
  wholeSnapshots: manifest.snapshots.length, tokens: tokens.size, readings, files: files.length, bytes,
  snapshotBytes: manifest.snapshots.reduce((sum, file) => sum + file.bytes, 0), problems: problems.slice(0, 20),
}, null, 2));
process.exit(problems.length ? 1 : 0);
