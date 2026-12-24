// The track files the builder's dev server reads and writes (vite.config.ts): the tracks in
// packages/core/src/data/tracks, and the game's list of them in race/tracks.ts.
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
// By path, as the libraries below: through the package the dev server would have a second copy of the
// catalogue (props.ts), without the models the editor adds to the first (modelFiles.ts).
import { parseTrack, parseTrackDraft } from '../../../packages/core/src/race/track.ts';
import { trackToJson } from '../../../packages/core/src/editor/trackJson.ts';
import { mapEntry, mapFiles } from '../mapLibrary.ts';
import { parseMapObjects } from '../../../packages/core/src/props.ts';
import { pairedAfter } from './src/moves.ts';
import { library as readLibrary, trackStore } from '../trackLibrary.ts';
import { dirname, join } from 'node:path';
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
// rebase: the draft was compared with the released file as it is now, and goes on from it.
export function changeTrack(store: TrackStore, id: string, token: string, body: string | null, rebase = false) {
  const state = inspect(store, id);
  if (token !== state.token) throw new Error('conflict');
  if (body !== null) {
    const track = parseTrackDraft(JSON.parse(body));
    if (track.id !== id) throw new Error('id');
    mkdirSync(store.drafts, { recursive: true });
    const { base, from } = state.draft && !rebase ? state.draft : { base: state.base, from: state.live ? JSON.parse(state.live) : null };
    atomic(state.path, JSON.stringify({ base, from, track }, null, 2) + '\n');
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

// One synchronous operation per builder process. Validate both revisions before touching
// either layer. Restore the previous files on any write failure, including registration.
export interface ProjectChange {
  map: string;
  mapToken: string;
  scenery?: unknown;
  course?: unknown;
  includeMap: boolean;
  includeCourse: boolean;
  reviewed?: string[];
  /** Saving: the parts compared with their released files as they are now, whose drafts go on from those. */
  rebase?: ('race' | 'scenery')[];
}

export function changeProject(root: string, id: string, token: string, request: ProjectChange, release: boolean, verifyRelease?: () => void) {
  const store = trackStore(root);
  const before = inspect(store, id);
  const map = mapEntry(root, request.map);
  const files = mapFiles(root, request.map);
  if (map.token !== request.mapToken || (request.includeCourse && token !== before.token)) throw new Error('conflict');
  if (release && request.includeMap && map.paired && (id !== map.paired || !request.includeCourse)) throw new Error('paired');
  if (release && request.includeCourse && map.paired === id && !request.includeMap) throw new Error('paired');
  if (release && request.includeMap && (map.stale || !map.draft)) throw new Error('conflict');
  if (release && request.includeMap) {
    const expected = readLibrary(store).filter(row => (row.live ?? (row.released ? row.track : null))?.map === request.map)
      .map(row => row.track.id + ':' + row.token).sort();
    if (JSON.stringify(expected) !== JSON.stringify(request.reviewed)) throw new Error('conflict');
  }
  const layer = request.includeMap && !release ? parseMapObjects(request.scenery) : map.layer;
  if (layer.map !== request.map) throw new Error('map');
  let paired = map.paired;
  if (request.includeCourse) {
    const course = release ? parseTrack(before.draft?.track) : parseTrackDraft(request.course);
    if (course.id !== id || course.map !== request.map) throw new Error('id');
    if (request.includeMap && !release) {
      const race = (text: unknown) => (text ? parseTrackDraft(text).scenery : undefined);
      const live = before.live ? JSON.parse(before.live) : undefined;
      paired = pairedAfter(map.paired, id, { map: map.live, race: race(live) },
        { map: map.layer, race: race(before.draft?.track ?? live) }, { map: layer, race: course.scenery });
    }
  }
  const changed = request.includeMap ? [files.path, ...(release ? [files.released] : [])] : [];
  if (request.includeCourse && release) changed.push(before.path, before.released, store.registry);
  const previous = changed.map(path => ({ path, data: existsSync(path) ? readFileSync(path, 'utf8') : null }));
  let next = token;
  try {
    if (request.includeMap) {
      const dest = release ? files.released : files.path;
      mkdirSync(dirname(dest), { recursive: true });
      const start = map.draft && !request.rebase?.includes('scenery') ? { base: map.began, from: map.from } : { base: map.base, from: map.live };
      atomic(dest, JSON.stringify(release ? layer : { ...start, layer, paired }, null, 2) + '\n');
      if (release) rmSync(files.path);
    }
    if (request.includeCourse) {
      next = changeTrack(store, id, token, release ? null : JSON.stringify(request.course), request.rebase?.includes('race')).token;
    }
    if (release) verifyRelease?.();
  } catch (e) {
    for (const { path, data } of previous) {
      if (data === null) rmSync(path, { force: true });
      else atomic(path, data);
    }
    throw e;
  }
  return { token: next, map: mapEntry(root, request.map) };
}
