// The newest dev and test apps built on this computer, for Android and Windows, by any copy of the repo: ~/.f-light/apps has
// each one's files and a file about it. scripts/android.ts and apps/desktop/build.ts put them there; server.ts gives them out.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { readVersion } from '@f-light/core/version';

export const CHANNELS = ['dev', 'test'] as const;
export type Channel = (typeof CHANNELS)[number];
export const isChannel = (value: unknown): value is Channel => (CHANNELS as readonly unknown[]).includes(value);

export const SYSTEMS = ['android', 'windows'] as const;
export type System = (typeof SYSTEMS)[number];
/** One of the four apps. */
export interface App { system: System; channel: Channel }

/** Where the other devices ask for them: a port of its own beside the dev server's. */
export const PORT = 4320;
const APPS = join(homedir(), '.f-light', 'apps');

export interface KeptFile { file: string; bytes: number }
interface Kept { version: string; build: number; made: string }
/** Android's app is one file; Windows' an installer and a portable exe. */
export interface KeptApp extends Kept, KeptFile {}
export interface KeptWindows extends Kept { setup: KeptFile; portable: KeptFile }

/** The name of an app's files here: those of Android have none for the system. */
const named = ({ system, channel }: App) => (system === 'windows' ? `windows-${channel}` : channel);

function kept<T extends Kept>(app: App, files: (about: T) => KeptFile[], folder: string): T | undefined {
  try {
    const about = JSON.parse(readFileSync(join(folder, `${named(app)}.json`), 'utf8')) as T;
    return files(about).every(({ file }) => existsSync(join(folder, file))) ? about : undefined;
  } catch {
    return undefined; // none yet
  }
}
export const keptApp = (channel: Channel, folder = APPS) => kept<KeptApp>({ system: 'android', channel }, (about) => [about], folder);
export const keptWindows = (channel: Channel, folder = APPS) => kept<KeptWindows>({ system: 'windows', channel }, ({ setup, portable }) => [setup, portable], folder);
export const fileOf = ({ file }: KeptFile, folder = APPS) => join(folder, file);

/**
 * Keeps a build to give out, in place of the one before. False, and nothing changes: it had changes not
 * committed, has no number, or a newer one is here (a phone refuses an older one over it).
 */
function keep<P extends string>(app: App, from: Record<P, string>, version: string, before: Kept | undefined, about: (files: Record<P, KeptFile>, kept: Kept) => Kept, folder: string): boolean {
  const { build, dirty } = readVersion(version), name = named(app);
  if (!build || dirty || build < (before?.build ?? 0)) return false;
  mkdirSync(folder, { recursive: true });
  const time = Date.now().toString(36), files = {} as Record<P, KeptFile>;
  for (const part of Object.keys(from) as P[]) {
    // A name of its own each time: a device may still be downloading the one before.
    const file = `cadet-flight-${name}-${build}-${time}${part && `-${part}`}${app.system === 'windows' ? '.exe' : '.apk'}`;
    copyFileSync(from[part], join(folder, file));
    files[part] = { file, bytes: statSync(from[part]).size };
  }
  const list = join(folder, `${name}.json`), mine = Object.values<KeptFile>(files).map(({ file }) => file);
  writeFileSync(`${list}.new`, JSON.stringify(about(files, { version, build, made: new Date().toISOString() }), null, 2) + '\n');
  renameSync(`${list}.new`, list);
  for (const old of readdirSync(folder)) {
    if (!old.startsWith(`cadet-flight-${name}-`) || mine.includes(old)) continue;
    try { rmSync(join(folder, old)); } catch { /* being downloaded: the next build takes it away */ }
  }
  return true;
}
export const keepApp = (channel: Channel, apk: string, version: string, folder = APPS) =>
  keep({ system: 'android', channel }, { '': apk }, version, keptApp(channel, folder), (files, about) => ({ ...about, ...files[''] }), folder);
export const keepWindows = (channel: Channel, setup: string, portable: string, version: string, folder = APPS) =>
  keep({ system: 'windows', channel }, { setup, portable }, version, keptWindows(channel, folder), (files, about) => ({ ...about, ...files }), folder);

/**
 * The built places (Geodata's data/places) with the newest build of a map: this copy's, or those of a copy beside it.
 * Of the same build number, the one built last.
 */
export function newestPlaces(repo: string, slug: string): string | undefined {
  const beside = dirname(repo);
  let best: { places: string; version: number; at: number } | undefined;
  for (const copy of readdirSync(beside)) {
    const places = join(beside, copy, 'apps/tools/geodata/data/places');
    try {
      const index = JSON.parse(readFileSync(join(places, 'index.json'), 'utf8')) as { places: { slug: string; version: number }[] };
      const version = index.places.find((p) => p.slug === slug)?.version, at = statSync(join(places, slug, 'place.json')).mtimeMs;
      if (version && (!best || version > best.version || (version === best.version && at > best.at))) best = { places, version, at };
    } catch { /* no copy of the repo, or none built there */ }
  }
  return best?.places;
}

/** JDK 21 for Gradle: this copy's (.cache/android), or that of a copy beside it. */
export function findJdk(repo: string): string | undefined {
  const beside = dirname(repo);
  for (const copy of [repo, ...readdirSync(beside).map((name) => join(beside, name))]) {
    const cache = join(copy, '.cache/android');
    if (!existsSync(cache)) continue;
    const jdk = readdirSync(cache).find((name) => name.startsWith('jdk-21') && existsSync(join(cache, name, 'bin')));
    if (jdk) return join(cache, jdk);
  }
  return undefined;
}
