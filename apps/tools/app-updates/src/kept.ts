// The newest Android dev and test app built on this computer, by any copy of the repo: ~/.f-light/apps has
// each one's APK and a file about it. scripts/android.ts puts them there; server.ts gives them to phones.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { readVersion } from '../../../../packages/core/src/version.ts';

export const CHANNELS = ['dev', 'test'] as const;
export type Channel = (typeof CHANNELS)[number];
export const isChannel = (value: unknown): value is Channel => (CHANNELS as readonly unknown[]).includes(value);

/** Where phones ask for them: a port of its own beside the dev server's. */
export const PORT = 4320;
const APPS = join(homedir(), '.f-light', 'apps');

export interface KeptApp { version: string; build: number; file: string; bytes: number; made: string }

export function keptApp(channel: Channel, folder = APPS): KeptApp | undefined {
  try {
    const app = JSON.parse(readFileSync(join(folder, `${channel}.json`), 'utf8')) as KeptApp;
    return existsSync(join(folder, app.file)) ? app : undefined;
  } catch {
    return undefined; // none yet
  }
}
export const fileOf = (app: KeptApp, folder = APPS) => join(folder, app.file);

/**
 * Keeps a build for phones, in place of the one before. False, and nothing changes: it had changes not
 * committed, has no number, or a newer one is here (a phone refuses an older one over it).
 */
export function keepApp(channel: Channel, apk: string, version: string, folder = APPS): boolean {
  const { build, dirty } = readVersion(version);
  if (!build || dirty || build < (keptApp(channel, folder)?.build ?? 0)) return false;
  mkdirSync(folder, { recursive: true });
  // A name of its own each time: a phone may still be downloading the one before.
  const file = `f-light-${channel}-${build}-${Date.now().toString(36)}.apk`, about = join(folder, `${channel}.json`);
  copyFileSync(apk, join(folder, file));
  const app: KeptApp = { version, build, file, bytes: statSync(apk).size, made: new Date().toISOString() };
  writeFileSync(`${about}.new`, JSON.stringify(app, null, 2) + '\n');
  renameSync(`${about}.new`, about);
  for (const old of readdirSync(folder)) {
    if (!old.startsWith(`f-light-${channel}-`) || old === file) continue;
    try { rmSync(join(folder, old)); } catch { /* being downloaded: the next build takes it away */ }
  }
  return true;
}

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
