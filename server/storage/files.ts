import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, brotliDecompress, constants } from 'node:zlib';

/**
 * Files of the snapshot store, docs/ARCHITECTURE.md#storage. `manifest.json` names every other file; those are JSON under
 * Brotli with a part of their SHA-256 in the name, so a file never changes after it is written. A write puts the new
 * files first and replaces the manifest last, so a reader sees the store before the write or after it, never between.
 */
export class StoreUnavailable extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'StoreUnavailable';
  }
}

export interface FileRef { file: string; bytes: number; sha256: string }

export const storeDir = () => process.env.STORE_DIR?.trim() || join(process.cwd(), 'data/store');
/** A Vercel function reads the files shipped with its deployment and cannot change them. */
export const storeWritable = () => !process.env.VERCEL;
export const checksum = (body: Buffer) => createHash('sha256').update(body).digest('hex');

const zip = promisify(brotliCompress);
const unzip = promisify(brotliDecompress);

export async function readStored(ref: FileRef): Promise<unknown> {
  try {
    return JSON.parse((await unzip(await readFile(join(storeDir(), ref.file)))).toString('utf8'));
  } catch (error) {
    throw new StoreUnavailable(`Cannot read ${ref.file} from the snapshot store.`, error);
  }
}

/**
 * Write compressed JSON under `<name>-<hash>.json.br` and return its manifest entry. A snapshot is written once, so it gets
 * the slowest Brotli level. The 64 token files are written again with every snapshot: level 9 takes 3 seconds of processor
 * time for all of them instead of 54, for files 9% larger. Reading costs the same.
 */
export async function writeStored(name: string, value: unknown, level: 9 | 11 = 11): Promise<FileRef> {
  const json = Buffer.from(JSON.stringify(value));
  const body = await zip(json, { params: { [constants.BROTLI_PARAM_QUALITY]: level, [constants.BROTLI_PARAM_SIZE_HINT]: json.length } });
  const sha256 = checksum(body);
  const file = `${name}-${sha256.slice(0, 12)}.json.br`;
  const path = join(storeDir(), file);
  if (!existsSync(path)) await replaceFile(path, body);
  return { file, bytes: body.length, sha256 };
}

export async function replaceFile(path: string, body: string | Buffer) {
  await mkdir(dirname(path), { recursive: true });
  const draft = `${path}.${randomUUID()}.tmp`;
  await writeFile(draft, body);
  await rename(draft, path);
}

/** Delete store files the manifest no longer names. Only the store's own folders and file names are looked at. */
export async function sweep(kept: Set<string>) {
  for (const folder of ['snapshots', 'tokens']) {
    for (const name of await readdir(join(storeDir(), folder)).catch(() => [] as string[])) {
      if (/-[0-9a-f]{12}\.json\.br(\..+\.tmp)?$/.test(name) && !kept.has(`${folder}/${name}`)) await rm(join(storeDir(), folder, name), { force: true });
    }
  }
}

/** One process writes at a time: `<store>.lock` holds its PID. A lock left by a process that is gone is taken over. */
export function lockStore(): () => void {
  const lock = `${storeDir()}.lock`;
  const take = () => writeFileSync(lock, String(process.pid), { flag: 'wx' });
  try {
    take();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    const owner = Number(readFileSync(lock, 'utf8'));
    if (owner !== process.pid && alive(owner)) throw new StoreUnavailable(`The snapshot store is being written by process ${owner}. Try again when it finishes.`);
    rmSync(lock, { force: true });
    take();
  }
  return () => rmSync(lock, { force: true });
}
function alive(pid: number) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (error) { return (error as NodeJS.ErrnoException).code === 'EPERM'; }
}

export const manifestPath = () => join(storeDir(), 'manifest.json');
/** Identity of the manifest on disk: it changes with every write, also one made by another process. */
export function manifestStamp(): string | null {
  try {
    const { mtimeMs, ino, size } = statSync(manifestPath());
    return `${manifestPath()}|${mtimeMs}|${ino}|${size}`;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new StoreUnavailable('Cannot read the snapshot store manifest.', error);
  }
}
