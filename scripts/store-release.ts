/**
 * pnpm store:pull | store:push — keep the snapshot store in the `store` release of the GitHub repository, for the workflow.
 * A release file can be deleted for good, while every push to a branch leaves its old files in the repository: 13 MB each.
 * Push adds `store-<version>.tar` and then removes all but the newest three, so a failed upload loses nothing.
 * Pull replaces the local store; push refuses when the release holds the same or a newer version. Needs the `gh` CLI.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { lockStore, storeDir } from '../server/storage/files.ts';
import type { Manifest } from '../server/storage/format.ts';

const tag = 'store';
const copies = 3;
const gh = (...args: string[]) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const nameOf = (version: number) => `store-${version}.tar`;
/** Versions in the release, newest first. An upload that did not finish is not one of them. */
const versions = () => (JSON.parse(gh('release', 'view', tag, '--json', 'assets')).assets as { name: string; state: string }[])
  .filter(({ state }) => state === 'uploaded').flatMap(({ name }) => /^store-(\d+)\.tar$/.exec(name)?.[1] ?? []).map(Number).sort((a, b) => b - a);
const versionIn = (directory: string) => (JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8')) as Manifest).version;

const action = process.argv[2];
if (action !== 'pull' && action !== 'push') throw new Error('Usage: store-release.ts pull|push');
const directory = storeDir();
mkdirSync(dirname(directory), { recursive: true });
const temporary = mkdtempSync(join(action === 'pull' ? dirname(directory) : tmpdir(), '.store-'));
const release = lockStore();
try {
  if (action === 'pull') {
    const [newest] = versions();
    if (newest === undefined) throw new Error('The `store` release holds no store yet. Run `pnpm store:push` where the store is.');
    const next = join(temporary, 'store');
    mkdirSync(next);
    gh('release', 'download', tag, '--pattern', nameOf(newest), '--dir', temporary);
    execFileSync('tar', ['-xf', join(temporary, nameOf(newest)), '-C', next]);
    if (versionIn(next) !== newest) throw new Error(`${nameOf(newest)} holds version ${versionIn(next)}.`);
    if (existsSync(directory)) renameSync(directory, join(temporary, 'previous'));
    renameSync(next, directory);
    console.log(`Pulled version ${newest} into ${directory}`);
  } else {
    const local = versionIn(directory);
    const stored = versions();
    if (stored[0] >= local) throw new Error(`The release holds version ${stored[0]}, this store ${local}. Pull first.`);
    const file = join(temporary, nameOf(local));
    execFileSync('tar', ['-cf', file, '-C', directory, '.']);
    // --clobber replaces what an interrupted upload of this version left.
    gh('release', 'upload', tag, file, '--clobber');
    for (const version of stored.slice(copies - 1)) gh('release', 'delete-asset', tag, nameOf(version), '--yes');
    console.log(`Pushed version ${local}`);
  }
} finally {
  release();
  rmSync(temporary, { recursive: true, force: true });
}
