// The game's version for a release, raised in every package that carries it (the web game, the
// desktop app, core), so the desktop app's auto-update sees the new installer as newer (TOOLS.md,
// Windows installer, "Auto-update").
//   pnpm version:bump            0.2.0 -> 0.2.1
//   pnpm version:bump minor      0.2.0 -> 0.3.0
//   pnpm version:bump major      0.2.0 -> 1.0.0
//   pnpm version:bump 0.4.0      that version, if it is higher
// Prints the new version. Fails if the packages disagree, or the version would not go up.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { help } from './help.ts';

/** The packages whose version is the game's, from the repository's root. */
export const VERSIONED = ['apps/web/package.json', 'apps/desktop/package.json', 'packages/core/package.json'];

const PLAIN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/; // no 0.2.01
const parts = (v: string) => {
  const m = PLAIN.exec(v);
  if (!m) throw new Error(`${v} is not a version like 1.2.3`);
  return [Number(m[1]), Number(m[2]), Number(m[3])] as const;
};
/** Whether a is a higher version than b. */
const higher = (a: string, b: string) => {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
};

/** The version after `current`: a step (patch, minor, major) or one given, which must be higher. */
export function nextVersion(current: string, how = 'patch'): string {
  const [major, minor, patch] = parts(current);
  if (how === 'patch') return `${major}.${minor}.${patch + 1}`;
  if (how === 'minor') return `${major}.${minor + 1}.0`;
  if (how === 'major') return `${major + 1}.0.0`;
  parts(how);
  if (!higher(how, current)) throw new Error(`${how} is not higher than ${current}`);
  return how;
}

/** Raises every versioned package's version under `root`; returns the new one. */
export function bumpVersion(root: string, how?: string): string {
  const files = VERSIONED.map((path) => new URL(path, root));
  const texts = files.map((f) => readFileSync(f, 'utf8'));
  const versions = texts.map((t) => (JSON.parse(t) as { version?: string }).version ?? '');
  if (new Set(versions).size !== 1) throw new Error(`the packages disagree: ${VERSIONED.map((p, i) => `${p} ${versions[i]}`).join(', ')}`);
  const next = nextVersion(versions[0], how);
  // Only the version line changes, so the files keep their layout.
  texts.forEach((t, i) => writeFileSync(files[i], t.replace(/("version":\s*)"[^"]*"/, `$1"${next}"`)));
  return next;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  help(import.meta.url);
  try {
    console.log(bumpVersion(new URL('../', import.meta.url).href, process.argv.slice(2).find((a) => a !== '--')));
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
