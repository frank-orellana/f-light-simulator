// The lock files several agents share, beside the repo copies in ../data/misc: `pnpm devices` and `pnpm copies`.
// A lock is { by, why, since, until } under the name of what it holds, and runs out on its own.
import { execFileSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** The repo copy itself: a git worktree of one may lie elsewhere, and must see the same locks. */
export function copyRoot() {
  try {
    const git = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return basename(git) === '.git' ? dirname(git) : ROOT;
  } catch { return ROOT; } // no git here
}
/** A mutex older than this was left by a crashed run. */
const STALE_MUTEX_MS = 10_000;

/** Takes `--name value` (or a bare `--name`: true) out of args. */
export function takeOption(args, name) {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const value = args[i + 1];
  args.splice(i, value === undefined || value.startsWith('--') ? 1 : 2);
  return value === undefined || value.startsWith('--') ? true : value;
}

export function parseLength(text) {
  const m = /^(\d+(?:\.\d+)?)\s*(m|h|d)?$/.exec(String(text));
  if (!m) throw new Error(`--for takes minutes, hours or days, like 30m, 2h or 3d, not "${text}".`);
  return Number(m[1]) * { m: 60_000, h: 3_600_000, d: 86_400_000 }[m[2] ?? 'm'];
}

export const describe = (lock) => {
  const left = Math.max(0, Math.round((Date.parse(lock.until) - Date.now()) / 60_000));
  const time = left < 120 ? `${left} min` : left < 2880 ? `${Math.round(left / 60)} h` : `${Math.round(left / 1440)} days`;
  return `held by ${lock.by}${lock.why ? ` (${lock.why})` : ''}, ${time} left`;
};

export const newLock = (by, why, ms, held) => ({
  by, ...(why ? { why: String(why) } : {}),
  since: held?.by === by ? held.since : new Date().toISOString(),
  until: new Date(Date.now() + ms).toISOString(),
});

/** The locks in `<dir>/<name>-locks.json`. */
export function lockFile(dir, name) {
  const file = join(dir, `${name}-locks.json`), mutex = join(dir, `${name}-locks.mutex`);

  function read() {
    try {
      const locks = JSON.parse(readFileSync(file, 'utf8'));
      const now = Date.now();
      for (const [key, lock] of Object.entries(locks)) if (Date.parse(lock.until) <= now) delete locks[key];
      return locks;
    } catch {
      return {};
    }
  }

  /** Runs change(locks) with the file to itself, then writes what it left; nothing if it throws. */
  function change(edit) {
    mkdirSync(dir, { recursive: true });
    for (let tries = 0; ; tries++) {
      try {
        closeSync(openSync(mutex, 'wx'));
        break;
      } catch {
        try {
          if (Date.now() - statSync(mutex).mtimeMs > STALE_MUTEX_MS) unlinkSync(mutex);
        } catch { /* gone already */ }
        if (tries > 200) throw new Error(`${mutex} stays taken: delete it if no other run is going.`);
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
      }
    }
    try {
      const locks = read();
      const result = edit(locks);
      writeFileSync(`${file}.tmp`, JSON.stringify(locks, null, 2) + '\n');
      renameSync(`${file}.tmp`, file);
      return result;
    } finally {
      unlinkSync(mutex);
    }
  }
  return { read, change };
}

/** Refused because someone else holds it: exit code 2. */
export class Held extends Error {}

/** Prints an error the short way and ends: 2 when someone else holds it. */
export function fail(err) {
  console.error(err.message);
  process.exit(err instanceof Held ? 2 : 1);
}
