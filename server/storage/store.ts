import { readFile } from 'node:fs/promises';
import { LRUCache } from 'lru-cache';
import { methodology as m } from '../../shared/methodology.ts';
import { lockStore, manifestPath, manifestStamp, readStored, replaceFile, storeWritable, StoreUnavailable, sweep, writeStored, type FileRef } from './files.ts';
import {
  emptyManifest, keptSnapshots, manifestFiles, packShard, packSnapshot, shardOf, storeFormat, unpackShard, unpackSnapshot,
  type Manifest, type SnapshotInfo, type StoredRow, type StoredToken,
} from './format.ts';

/** Reads and writes of the snapshot store. Screens use the questions in server/store.ts, not these files. */

let current: { stamp: string; manifest: Promise<Manifest> } | null = null;

/** The manifest, read again when the file on disk changed. Locally a missing store is an empty one; hosted it is an error. */
export async function readManifest(): Promise<Manifest> {
  const stamp = manifestStamp();
  if (!stamp) {
    if (!storeWritable()) throw new StoreUnavailable('This deployment was built without a snapshot store. Deploy from a checkout that has data/store.');
    return emptyManifest();
  }
  if (current?.stamp !== stamp) {
    const manifest = readFile(manifestPath(), 'utf8').then((body) => {
      const value = JSON.parse(body) as Manifest;
      if (value.format !== storeFormat) throw new StoreUnavailable(`The snapshot store has format ${value.format}; this version reads ${storeFormat}.`);
      return value;
    }).catch((error) => {
      if (current?.stamp === stamp) current = null;
      throw error instanceof StoreUnavailable ? error : new StoreUnavailable('Cannot read the snapshot store manifest.', error);
    });
    current = { stamp, manifest };
  }
  return current.manifest;
}

/** Parsed files. A name fixes the content, so an entry never goes stale; the limits only bound memory. */
const snapshotFiles = new LRUCache<string, Promise<StoredRow[]>>({ max: 6 });
const shardFiles = new LRUCache<string, Promise<Map<string, StoredToken>>>({ max: 8 });
function parsed<T>(cache: LRUCache<string, Promise<T>>, ref: FileRef, shape: (value: any) => T): Promise<T> {
  let entry = cache.get(ref.sha256);
  if (!entry) {
    entry = readStored(ref).then(shape);
    cache.set(ref.sha256, entry);
    entry.catch(() => cache.delete(ref.sha256));
  }
  return entry;
}

/** Rows of a snapshot stored in full. Shared between callers: never change them. */
export async function snapshotRows(id: number): Promise<StoredRow[]> {
  const ref = (await readManifest()).snapshots.find((entry) => entry.id === id);
  return ref ? parsed(snapshotFiles, ref, unpackSnapshot) : [];
}
/** One token with its readings. Shared between callers: never change it. */
export async function storedToken(mint: string): Promise<StoredToken | null> {
  const ref = (await readManifest()).tokens[shardOf(mint)];
  return ref ? (await parsed(shardFiles, ref, unpackShard)).get(mint) ?? null : null;
}

/** One write in progress: it changes copies, and `save` publishes them together through a new manifest. */
export class Draft {
  readonly manifest: Manifest;
  private loaded: Map<string, StoredToken> | null = null;

  constructor(manifest: Manifest) { this.manifest = structuredClone(manifest); }

  /** Every known token. Collection reads them all, to choose which ones to observe again. */
  async tokens() {
    if (!this.loaded) {
      this.loaded = new Map();
      for (const ref of Object.values(this.manifest.tokens)) for (const [mint, token] of unpackShard(await readStored(ref) as never)) this.loaded.set(mint, token);
    }
    return this.loaded;
  }

  /** ID of the snapshot that `addSnapshot` writes next. */
  get nextId() { return (this.manifest.times.at(-1)?.[0] ?? 0) + 1; }

  /** Add a snapshot. The caller has already added its readings to `tokens`. Then old history is dropped. */
  async addSnapshot({ source, ...info }: SnapshotInfo & { source: string }, rows: StoredRow[]) {
    const { times, snapshots } = this.manifest;
    const at = Date.parse(info.asOf);
    if (times.length && (times.at(-1)![1] >= at || times.at(-1)![0] >= info.id)) throw new Error('A snapshot must be newer than the last stored one.');
    times.push([info.id, at]);
    this.manifest.taken++;
    const ref = await writeStored(`snapshots/${info.asOf.slice(0, 16).replace(':', '')}Z-${info.id}`, packSnapshot(info, rows));
    snapshots.push({ id: info.id, asOf: info.asOf, source, tokens: rows.length, ...ref });
    const kept = keptSnapshots(snapshots);
    this.manifest.snapshots = snapshots.filter(({ id }) => kept.has(id));
    this.manifest.times = times.filter((item) => item[1] >= at - m.history.days * 86400000);
    dropBefore(await this.tokens(), this.manifest.times[0][0]);
  }

  async save() {
    if (this.loaded) {
      const byShard = Map.groupBy(this.loaded.values(), (token) => shardOf(token.mint));
      this.manifest.tokens = Object.fromEntries(await Promise.all([...byShard].sort(([a], [b]) => a - b)
        .map(async ([shard, tokens]) => [shard, await writeStored(`tokens/${String(shard).padStart(2, '0')}`, packShard(tokens), 9)])));
    }
    this.manifest.version++;
    this.manifest.writtenAt = new Date().toISOString();
    await replaceFile(manifestPath(), JSON.stringify(this.manifest));
    await sweep(new Set(manifestFiles(this.manifest).map((ref) => ref.file)));
  }
}

/** Drop readings taken before snapshot `first`, and a token that has none left. */
function dropBefore(tokens: Map<string, StoredToken>, first: number) {
  for (const [mint, { readings }] of tokens) {
    if (readings.id[0] >= first) continue;
    const from = readings.id.findIndex((id) => id >= first);
    if (from < 0) tokens.delete(mint);
    else for (const list of Object.values(readings)) list.splice(0, from);
  }
}

let writing: Promise<unknown> = Promise.resolve();
/** Change the store. Writes queue in this process and hold the store's lock against another one. */
export function writeStore<T>(change: (draft: Draft) => Promise<T>): Promise<T> {
  const run = writing.then(async () => {
    if (!storeWritable()) throw new StoreUnavailable('A hosted deployment does not write its snapshot store.');
    const release = lockStore();
    try {
      const draft = new Draft(await readManifest());
      const result = await change(draft);
      await draft.save();
      return result;
    } finally {
      release();
    }
  });
  writing = run.catch(() => undefined);
  return run;
}
