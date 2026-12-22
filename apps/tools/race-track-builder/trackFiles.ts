// The track files the builder's dev server reads and writes (vite.config.ts): the tracks in
// packages/core/src/data/tracks, and the game's list of them in race/tracks.ts.
import { readdirSync, readFileSync, writeFileSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { parseTrack, parseTrackDraft } from '@f-light/core/race/track';
import { trackToJson } from '@f-light/core/editor/trackJson';
import { join } from 'node:path';
import { inspect, type TrackStore } from '../trackLibrary.ts';
export { TRACK_ID, library } from '../trackLibrary.ts';

/**
 * tracks.ts with a track added to the game's list: an import, and an entry in TRACKS. A track
 * already listed leaves it as it is.
 */
export function addTrackToRegistry(source: string, id: string) {
  const file = `../data/tracks/${id}.json`;
  if (source.includes(file)) return source;
  const name = 'course_' + id.replaceAll('-', '_');
  const imports = [...source.matchAll(/^import \w+ from '\.\.\/data\/tracks\/[^']+' with \{ type: 'json' \};$/gm)];
  const last = imports[imports.length - 1];
  if (!last) throw new Error('tracks.ts: no track imports to add to');
  const at = last.index! + last[0].length;
  source = `${source.slice(0, at)}\nimport ${name} from '${file}' with { type: 'json' };${source.slice(at)}`;
  const result = source.replace(/export const TRACKS: readonly RaceTrack\[\] = \[([^\]]*)\];/, (_, list: string) =>
    `export const TRACKS: readonly RaceTrack[] = [${list}, parseTrack(${name})];`);
  if (result === source) throw new Error('registry');
  return result;
}

/** Every track file in the folder, read, in file-name order. */
export function listTracks(tracksDir: string): unknown[] {
  return readdirSync(tracksDir).filter((f) => f.endsWith('.json')).sort()
    .map((f) => JSON.parse(readFileSync(join(tracksDir, f), 'utf8')));
}

function atomic(path: string, body: string) {
  const temp = path + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temp, body);
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}

// Synchronous compare and replace on the builder server. Never trust a browser-supplied release body.
export function changeTrack(store: TrackStore, id: string, token: string, body: string | null) {
  const state = inspect(store, id);
  if (token !== state.token) throw new Error('conflict');
  if (body !== null) {
    const track = parseTrackDraft(JSON.parse(body));
    if (track.id !== id) throw new Error('id');
    mkdirSync(store.drafts, { recursive: true });
    const base = state.draft ? state.draft.base : state.base;
    atomic(state.path, JSON.stringify({ base, track }, null, 2) + '\n');
  } else {
    if (!state.draft || state.draft.base !== state.base) throw new Error('conflict');
    const track = parseTrack(state.draft.track);
    if (track.id !== id) throw new Error('id');
    const source = readFileSync(store.registry, 'utf8');
    const next = addTrackToRegistry(source, id);
    atomic(state.released, trackToJson(track));
    try {
      if (next !== source) atomic(store.registry, next);
    } catch (err) {
      if (state.live) atomic(state.released, state.live);
      else rmSync(state.released);
      throw err;
    }
    rmSync(state.path);
  }
  return { token: inspect(store, id).token };
}
