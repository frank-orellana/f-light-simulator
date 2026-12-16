// The track files the builder's dev server reads and writes (vite.config.ts): the tracks in
// packages/core/src/data/tracks, and the game's list of them in race/tracks.ts.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** A track id the server writes a file for: lower case, digits and dashes, as a file name. */
export const TRACK_ID = /^[a-z0-9][a-z0-9-]{0,62}$/;

/** The track's import name in tracks.ts: camel case, never starting with a digit. */
export const trackVar = (id: string) => id.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase()).replace(/^(\d)/, '_$1');

/**
 * tracks.ts with a track added to the game's list: an import, and an entry in TRACKS. A track
 * already listed leaves it as it is.
 */
export function addTrackToRegistry(source: string, id: string) {
  const file = `../data/tracks/${id}.json`;
  if (source.includes(file)) return source;
  const name = trackVar(id);
  const imports = [...source.matchAll(/^import \w+ from '\.\.\/data\/tracks\/[^']+' with \{ type: 'json' \};$/gm)];
  const last = imports[imports.length - 1];
  if (!last) throw new Error('tracks.ts: no track imports to add to');
  const at = last.index! + last[0].length;
  source = `${source.slice(0, at)}\nimport ${name} from '${file}' with { type: 'json' };${source.slice(at)}`;
  return source.replace(/export const TRACKS: readonly RaceTrack\[\] = \[([^\]]*)\];/, (_, list: string) =>
    `export const TRACKS: readonly RaceTrack[] = [${list}, parseTrack(${name})];`);
}

/** Every track file in the folder, read, in file-name order. */
export function listTracks(tracksDir: string): unknown[] {
  return readdirSync(tracksDir).filter((f) => f.endsWith('.json')).sort()
    .map((f) => JSON.parse(readFileSync(join(tracksDir, f), 'utf8')));
}

/**
 * Writes a track the builder has checked to <id>.json (ending in a newline) and lists a new
 * one in the game. Throws if the body is not JSON or names another id ('id').
 */
export function saveTrack(tracksDir: string, registry: string, id: string, body: string) {
  const track = JSON.parse(body) as { id?: unknown };
  if (track.id !== id) throw new Error('id');
  const path = join(tracksDir, `${id}.json`);
  const isNew = !existsSync(path);
  writeFileSync(path, body.endsWith('\n') ? body : `${body}\n`);
  writeFileSync(registry, addTrackToRegistry(readFileSync(registry, 'utf8'), id));
  return { saved: id, new: isNew };
}
