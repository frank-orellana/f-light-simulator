// Licence-gated sync of a built place from data/places/<slug>/ into apps/web/public/places/<slug>/
// and its bundled places/index.json. Shared by server.ts and rebuildPlaces.ts.
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { PLACES_DIR, WEB_PLACES_DIR } from '../paths.ts';
import { INDEX_SCHEMA, PLACE_SCHEMA, type PlaceIndex, type PlaceManifest } from './manifest.ts';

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

/** Copies place.json + all manifest-listed files into apps/web/public/places/<slug>/ and updates index.json. */
export async function syncPlaceToWeb(slug: string): Promise<SyncPlaceResult> {
  const clean = String(slug || '').trim().toLowerCase();
  if (!/^[a-z0-9-]+$/.test(clean)) throw new SyncError(400, 'invalid place slug');
  const srcDir = path.resolve(PLACES_DIR, clean);
  if (!srcDir.startsWith(PLACES_DIR + path.sep)) throw new SyncError(403, 'forbidden');
  const manifestPath = path.join(srcDir, 'place.json');
  let manifest: PlaceManifest;
  try {
    manifest = JSON.parse(await fsp.readFile(manifestPath, 'utf8')) as PlaceManifest;
  } catch {
    throw new SyncError(404, `built place not found: ${clean}`);
  }
  if (manifest.schema !== PLACE_SCHEMA) {
    throw new SyncError(409, `${clean} is built in place schema ${manifest.schema}; the game reads ${PLACE_SCHEMA}: rebuild it first`);
  }
  if (!manifest.release?.shippable) {
    const reasons = manifest.release?.reasons?.join('; ') || 'not marked shippable';
    throw new SyncError(403, `Licence gate blocked bundling ${clean}: ${reasons}`);
  }
  const destDir = path.resolve(WEB_PLACES_DIR, clean);
  if (!destDir.startsWith(WEB_PLACES_DIR + path.sep)) throw new SyncError(403, 'forbidden');
  await fsp.rm(destDir, { recursive: true, force: true });
  await fsp.mkdir(destDir, { recursive: true });
  await fsp.copyFile(manifestPath, path.join(destDir, 'place.json'));
  for (const file of manifest.files) {
    const from = path.resolve(srcDir, file.path);
    const to = path.resolve(destDir, file.path);
    if (!from.startsWith(srcDir + path.sep) || !to.startsWith(destDir + path.sep)) continue;
    await fsp.mkdir(path.dirname(to), { recursive: true });
    await fsp.copyFile(from, to);
  }

  await fsp.mkdir(WEB_PLACES_DIR, { recursive: true });
  const indexPath = path.join(WEB_PLACES_DIR, 'index.json');
  let index: PlaceIndex = { schema: INDEX_SCHEMA, generated: new Date().toISOString(), places: [] };
  try {
    index = JSON.parse(await fsp.readFile(indexPath, 'utf8')) as PlaceIndex;
  } catch {
    /* first index */
  }
  const stat = await fsp.stat(manifestPath);
  const totalBytes = manifest.files.reduce((n, f) => n + f.bytes, stat.size);
  const entry = {
    id: manifest.id,
    slug: manifest.slug,
    name: manifest.name,
    kind: manifest.kind,
    lat: manifest.origin.lat,
    lon: manifest.origin.lon,
    version: manifest.version,
    path: `${manifest.slug}/place.json`,
    bytes: totalBytes,
    shippable: manifest.release.shippable,
    bundleIn: manifest.bundleIn,
  };
  const rest = (index.places || []).filter((p) => p.slug !== manifest.slug);
  const nextIndex: PlaceIndex = {
    schema: INDEX_SCHEMA,
    generated: new Date().toISOString(),
    places: [...rest, entry].sort((a, b) => a.slug.localeCompare(b.slug)),
  };
  await fsp.writeFile(indexPath, JSON.stringify(nextIndex, null, 2) + '\n');
  return { slug: manifest.slug, version: manifest.version, dest: destDir, bytes: totalBytes, files: manifest.files.length + 1 };
}
