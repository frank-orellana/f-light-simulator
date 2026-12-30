// Puts a built place (data/places/<slug>/) in the app's released places (apps/web/public/places/
// and its index.json), or takes one out. Everything is checked before the first write: the licence,
// each file's SHA-256, and every build's plan with the released races and scenery. A write that
// fails puts the old files back. Shared by server.ts and rebuildPlaces.ts.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deliveryPlan, releasedContent } from '../../../delivery.ts';
import { PLACES_DIR, ROOT } from '../paths.ts';
import { BUILD_TARGETS, INDEX_SCHEMA, PLACE_SCHEMA, type PlaceIndex, type PlaceManifest } from './manifest.ts';
import { indexEntry } from './placesIndex.ts';
import { prunePreviews, withPreview, writePreviews } from './previews.ts';

export interface SyncPlaceResult {
  slug: string;
  version: number;
  dest: string;
  bytes: number;
  files: number;
}

export class SyncError extends Error {
  readonly code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

export const REPO = path.resolve(ROOT, '../../..');
type Files = Map<string, Buffer>;

export function cleanSlug(slug: string): string {
  const clean = String(slug || '').trim().toLowerCase();
  if (!/^[a-z0-9-]+$/.test(clean)) throw new SyncError(400, 'invalid place slug');
  return clean;
}

/** place.json and every file it lists, checked against it. */
export function readBuilt(dir: string, slug: string): { manifest: PlaceManifest; files: Files } {
  let raw: Buffer, manifest: PlaceManifest;
  try {
    raw = readFileSync(path.join(dir, 'place.json'));
    manifest = JSON.parse(raw.toString('utf8')) as PlaceManifest;
  } catch {
    throw new SyncError(404, `built place not found: ${slug}`);
  }
  if (manifest.slug !== slug) throw new SyncError(409, `${slug}/place.json is of ${manifest.slug}`);
  if (manifest.schema !== PLACE_SCHEMA) {
    throw new SyncError(409, `${slug} is built in place schema ${String(manifest.schema)}; the game reads ${String(PLACE_SCHEMA)}: rebuild it first`);
  }
  if (!manifest.release?.shippable) {
    const reasons = manifest.release?.reasons?.join('; ') || 'not marked shippable';
    throw new SyncError(403, `Licence gate blocked bundling ${slug}: ${reasons}`);
  }
  const files: Files = new Map();
  for (const file of manifest.files) {
    const from = path.resolve(dir, file.path);
    if (!from.startsWith(path.resolve(dir) + path.sep)) throw new SyncError(403, `forbidden path: ${file.path}`);
    let data: Buffer;
    try {
      data = readFileSync(from);
    } catch {
      throw new SyncError(409, `${slug} lacks ${file.path}: rebuild it first`);
    }
    if (createHash('sha256').update(data).digest('hex') !== file.sha256) {
      throw new SyncError(409, `${slug}: ${file.path} is not the file that was built: rebuild it first`);
    }
    files.set(file.path, data);
  }
  return { manifest, files: files.set('place.json', raw) };
}

export const webPlaces = (repo: string) => path.join(repo, 'apps/web/public/places');

export function readIndex(web: string): PlaceIndex {
  const file = path.join(web, 'index.json');
  if (!existsSync(file)) return { schema: INDEX_SCHEMA, generated: '', places: [] };
  return JSON.parse(readFileSync(file, 'utf8')) as PlaceIndex;
}

/** Refuses an index with which some build could not be made. */
export function checkBuilds(repo: string, index: PlaceIndex): void {
  try {
    const source = releasedContent(repo, index);
    for (const target of BUILD_TARGETS) deliveryPlan(index, source, target);
  } catch (e) {
    throw new SyncError(409, `The game could not be built with this change: ${e instanceof Error ? e.message : String(e)}`);
  }
}

// Whole: the index is what makes a place released, and its picture the one shown.
function writeIndex(web: string, index: PlaceIndex): void {
  const file = path.join(web, 'index.json');
  writeFileSync(file + '.tmp', JSON.stringify(index, null, 2) + '\n');
  renameSync(file + '.tmp', file);
}

/** Gives the app's places the pictures they have now; returns those that changed. */
export function syncPreviewsToWeb(repo = REPO): string[] {
  const web = webPlaces(repo), old = readIndex(web);
  const index: PlaceIndex = { ...old, places: old.places.map((p) => withPreview(repo, p)) };
  const changed = index.places.filter((p, i) => p.preview !== old.places[i].preview).map((p) => p.slug);
  writePreviews(repo, web, index);
  if (changed.length) writeIndex(web, index);
  prunePreviews(web, index);
  return changed;
}

/** Writes the place's files (null: none), its picture and the index, or leaves them as they were. */
function commit(repo: string, slug: string, files: Files | null, index: PlaceIndex): void {
  const web = webPlaces(repo);
  const dest = path.join(web, slug), indexFile = path.join(web, 'index.json');
  const backup = mkdtempSync(path.join(tmpdir(), 'f-light-place-'));
  const had = { place: existsSync(dest), index: existsSync(indexFile) };
  if (had.place) cpSync(dest, path.join(backup, 'place'), { recursive: true });
  if (had.index) cpSync(indexFile, path.join(backup, 'index.json'));
  try {
    rmSync(dest, { recursive: true, force: true });
    for (const [name, data] of files ?? []) {
      const to = path.join(dest, name);
      mkdirSync(path.dirname(to), { recursive: true });
      writeFileSync(to, data);
    }
    mkdirSync(web, { recursive: true });
    writePreviews(repo, web, index);
    writeIndex(web, index); // last
  } catch (e) {
    try {
      rmSync(dest, { recursive: true, force: true });
      if (had.place) cpSync(path.join(backup, 'place'), dest, { recursive: true });
      if (had.index) cpSync(path.join(backup, 'index.json'), indexFile);
      rmSync(indexFile + '.tmp', { recursive: true, force: true });
      prunePreviews(web, readIndex(web));
    } catch {
      throw new SyncError(500, `${slug} was not released, and its old files could not be put back. They are in ${backup}`);
    }
    rmSync(backup, { recursive: true, force: true });
    throw e;
  }
  rmSync(backup, { recursive: true, force: true });
  prunePreviews(web, index);
}

/** Releases the built place into the app, in place of the version there. */
export function syncPlaceToWeb(slug: string, repo = REPO, placesDir = PLACES_DIR): SyncPlaceResult {
  const clean = cleanSlug(slug), web = webPlaces(repo);
  const { manifest, files } = readBuilt(path.join(placesDir, clean), clean);
  const old = readIndex(web);
  const entry = withPreview(repo, indexEntry(manifest, clean, files.get('place.json')!.length));
  const index: PlaceIndex = {
    schema: INDEX_SCHEMA,
    generated: new Date().toISOString(),
    places: [...old.places.filter((p) => p.slug !== clean), entry].sort((a, b) => a.slug.localeCompare(b.slug)),
  };
  checkBuilds(repo, index);
  commit(repo, clean, files, index);
  return { slug: clean, version: manifest.version, dest: path.join(web, clean), bytes: entry.bytes, files: files.size };
}

/** Takes the place out of the app; refused while a released race or scenery is on it. */
export function unbundlePlace(slug: string, repo = REPO): void {
  const clean = cleanSlug(slug), web = webPlaces(repo);
  const old = readIndex(web);
  const users = releasedContent(repo, old).payloads.flatMap((p) => ('map' in p && p.map === clean ? [p.key] : []));
  if (users.length) throw new SyncError(409, `Released content is on this map: ${users.join(', ')}`);
  const index = { ...old, generated: new Date().toISOString(), places: old.places.filter((p) => p.slug !== clean) };
  checkBuilds(repo, index);
  commit(repo, clean, null, index);
}
