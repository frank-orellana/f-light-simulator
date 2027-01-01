// Shared Web Mercator world imagery tiles (z/x/y.jpg) for f-light-simulator's worldTerrain.ts
// and groundMaterial.ts. Covers the exact same tile set as worldTerrain.ts (tilesNear), baked
// once into places/tiles/imagery/z/x/y.jpg (512 x 512 JPEG) and shared across nearby places.
//
// Uses an ordered source cascade (e.g. regional ortho -> US NAIP -> global EOX Sentinel-2
// cloudless 2016 CC BY 4.0) so state borders and coastlines fill seamlessly with zero black
// no-data boxes. Source tiles are cached in data/cache/build/tiles/<sourceId>/z/y/x.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import { keepFile } from '../keepFile.ts';
import { BUILD_CACHE } from '../paths.ts';
import { sniffImageType } from '../tiles.ts';
import { CLEAN_FROM, isClean, markClean, type PhotoCleaner, type PhotoHas } from './cleanPhoto.ts';
import { hasAirfields } from './photoAirfields.ts';
import { FOLLOWED, hasFlights, recolour, type FlightColours } from './photoFlights.ts';
import { hasLawns } from './photoLawns.ts';
import { hasWalls } from './photoWalls.ts';
import { fetchPhotoTile, isSearched } from './savedSearch.ts';
import { tileName, type GeoPoint, type TileKey } from './simCore.ts';
import { isTileAddress, network, sleep, TILE, tileAddress } from './tiles.ts';
import { tilesNear } from './worldTerrain.ts';

/** Output tile size in pixels (2 x 2 sub-tiles at z+1 -> 512 px). */
const OUT_PX = TILE * 2;
const UA = 'geodata world imagery baker';

export interface WorldImagerySource {
  id: string;
  url: string;
  maxZoom: number;
  /** What gives it the colours of the flight that it goes on from. */
  colours?: FlightColours;
}

interface SourceDbRow {
  id: string;
  endpoint: string | null;
  sample_url: string | null;
  sample_max_native_zoom: number | null;
}

/** Resolves an explicit ordered list of source IDs from data/index.sqlite; a flight that another follows (photoFlights.ts) brings that one along. */
export function resolveSourcesById(db: DatabaseSync, ids: readonly string[]): WorldImagerySource[] {
  const out: WorldImagerySource[] = [];
  const seen = new Set<string>();
  const stmt = db.prepare('SELECT id, endpoint, sample_url, sample_max_native_zoom FROM sources WHERE id = ?');
  for (const id of ids.flatMap((one) => (FOLLOWED[one] ? [one, FOLLOWED[one].then] : [one]))) {
    if (seen.has(id)) continue;
    seen.add(id);
    const row = stmt.get(id) as unknown as SourceDbRow | undefined;
    if (!row) continue;
    const url = isTileAddress(row.sample_url)
      ? row.sample_url
      : isTileAddress(row.endpoint)
        ? row.endpoint
        : undefined;
    if (!url) continue;
    const maxZoom = row.sample_max_native_zoom
      ?? (id === 'world-nasa-bluemarble' ? 8 : id === 'world-eox-s2cloudless' ? 14 : id === 'us-naip' ? 16 : 19);
    const colours = Object.values(FOLLOWED).find(({ then }) => then === id);
    out.push({ id: row.id, url, maxZoom, ...(colours && { colours }) });
  }
  return out;
}

/**
 * Builds an ordered source cascade from data/index.sqlite:
 *   preferredId (if XYZ/WMTS) -> us-naip (for US places) -> world-eox-s2cloudless (global CC BY 4.0).
 */
export function resolveWorldImagerySources(
  db: DatabaseSync,
  preferredId?: string,
  options?: { isUs?: boolean },
): WorldImagerySource[] {
  const wanted: string[] = [];
  if (preferredId) wanted.push(preferredId);
  if ((options?.isUs || preferredId?.startsWith('us-')) && preferredId !== 'us-naip') {
    wanted.push('us-naip');
  }
  if (preferredId !== 'world-eox-s2cloudless') wanted.push('world-eox-s2cloudless');
  return resolveSourcesById(db, wanted);
}

/**
 * What was refused for good, until when: a tile's address (400), or a whole source's (410: gone). Asked again after a while, as
 * the source may be back. A failed download is not in it, nor a source with a saved search: savedSearch.ts knows when that is back.
 */
const refused = new Map<string, number>(), REFUSED_FOR = 10 * 60_000;
const isRefused = (address: string) => (refused.get(address) ?? 0) > Date.now();

/** Fetches a single raw source tile file into BUILD_CACHE, returning undefined on 404/non-image. lacking: gets the source if it may have the tile but could not give it. */
async function fetchCachedTileBytes(src: WorldImagerySource, z: number, x: number, y: number, lacking?: Set<string>): Promise<Buffer | undefined> {
  const file = join(BUILD_CACHE, 'tiles', src.id, String(z), String(y), `${x}`);
  if (!network.noCache && existsSync(file)) {
    const cached = readFileSync(file);
    return cached.length > 0 ? cached : undefined;
  }
  const address = tileAddress(src.url, z, x, y);
  if (!network.offline && isRefused(address)) return undefined;
  if (network.offline || isRefused(src.url)) {
    lacking?.add(src.id);
    return undefined;
  }
  let response: Response | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      response = await fetchPhotoTile(src.id, src.url, (url) => tileAddress(url, z, x, y), { headers: { 'User-Agent': UA, Accept: 'image/*' } });
      if (response.ok || [204, 400, 404, 410].includes(response.status)) break;
    } catch {
      response = undefined;
    }
    await sleep(1000 * (attempt + 1));
  }
  if (!response?.ok) {
    if (response?.status === 400) refused.set(address, Date.now() + REFUSED_FOR);
    if (response?.status === 410 && !isSearched(src.url)) {
      if (!isRefused(src.url)) console.warn(`${src.id}: the source is gone (HTTP 410), not asked again for ${REFUSED_FOR / 60_000} minutes`);
      refused.set(src.url, Date.now() + REFUSED_FOR);
    }
    if (response && (response.status === 404 || response.status === 204)) {
      keepFile(file, Buffer.alloc(0)); // cache negative result to avoid repeated 404s
    } else if (response?.status !== 400) lacking?.add(src.id);
    return undefined;
  }
  const buf = Buffer.from(await response.arrayBuffer());
  if (!sniffImageType(buf)) {
    keepFile(file, Buffer.alloc(0));
    return undefined;
  }
  keepFile(file, buf);
  await sleep(40);
  return buf;
}

/** Fetches a 256 x 256 RGB buffer from one source at (z, x, y), cropping/upscaling if z > src.maxZoom. */
export async function imageryPixels(src: WorldImagerySource, z: number, x: number, y: number, lacking?: Set<string>): Promise<Buffer | undefined> {
  if (z <= src.maxZoom) {
    const bytes = await fetchCachedTileBytes(src, z, x, y, lacking);
    if (!bytes) return undefined;
    try {
      const { data } = await sharp(bytes).resize(TILE, TILE).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      return data;
    } catch {
      return undefined;
    }
  }
  const dz = z - src.maxZoom;
  if (dz > 6) return undefined;
  const ax = x >> dz, ay = y >> dz;
  const bytes = await fetchCachedTileBytes(src, src.maxZoom, ax, ay, lacking);
  if (!bytes) return undefined;
  const sub = Math.max(1, TILE >> dz);
  const left = Math.min(TILE - sub, (x - (ax << dz)) * sub);
  const top = Math.min(TILE - sub, (y - (ay << dz)) * sub);
  try {
    // By itself first: sharp does one resize a run, the last one asked for.
    const whole = await sharp(bytes).resize(TILE, TILE).png().toBuffer();
    const { data } = await sharp(whole)
      .extract({ left, top, width: sub, height: sub })
      .resize(TILE, TILE)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return data;
  } catch {
    return undefined;
  }
}

/**
 * Finds connected large near-black no-data regions (e.g. MassGIS outside state / open sea)
 * in a TILE x TILE RGB buffer. Returns a mask (1 = no-data) and the count of no-data pixels.
 */
function findNoDataMask(rgb: Buffer): { mask: Uint8Array; count: number } {
  const n = TILE, total = n * n;
  const MIN_AREA = 400;
  const dark = (i: number) => rgb[i * 3] + rgb[i * 3 + 1] + rgb[i * 3 + 2] < 24;
  const seen = new Uint8Array(total);
  const mask = new Uint8Array(total);
  let count = 0;

  for (let start = 0; start < total; start++) {
    if (seen[start] || !dark(start)) continue;
    const area: number[] = [start];
    seen[start] = 1;
    for (let k = 0; k < area.length; k++) {
      const i = area[k];
      const x = i % n;
      if (x > 0 && !seen[i - 1] && dark(i - 1)) { seen[i - 1] = 1; area.push(i - 1); }
      if (x < n - 1 && !seen[i + 1] && dark(i + 1)) { seen[i + 1] = 1; area.push(i + 1); }
      if (i >= n && !seen[i - n] && dark(i - n)) { seen[i - n] = 1; area.push(i - n); }
      if (i < total - n && !seen[i + n] && dark(i + n)) { seen[i + n] = 1; area.push(i + n); }
    }
    if (area.length >= MIN_AREA) {
      for (const i of area) { mask[i] = 1; count++; }
    }
  }
  if (!count || count === total) return { mask, count };

  // Dilate by 2 px to swallow dark JPEG compression fringe at coverage boundaries.
  let edge: number[] = [];
  for (let i = 0; i < total; i++) if (mask[i]) edge.push(i);
  for (let step = 0; step < 2; step++) {
    const next: number[] = [];
    for (const i of edge) {
      const x = i % n;
      for (const j of [
        x > 0 ? i - 1 : -1,
        x < n - 1 ? i + 1 : -1,
        i >= n ? i - n : -1,
        i < total - n ? i + n : -1,
      ]) {
        if (j >= 0 && !mask[j]) { mask[j] = 1; count++; next.push(j); }
      }
    }
    edge = next;
  }
  return { mask, count };
}

/** Fetches a 256 x 256 RGB tile through the source cascade, filling missing/no-data areas from fallbacks. lacking: gets the sources that one fell back from as they could not answer. */
export async function compositeSubTile(
  sources: readonly WorldImagerySource[],
  z: number,
  x: number,
  y: number,
  used?: Set<string>,
  lacking?: Set<string>,
): Promise<Buffer | undefined> {
  let base: Buffer | undefined;
  let missing: Uint8Array | undefined;
  let missingCount = TILE * TILE;

  for (const src of sources) {
    const rgb = await imageryPixels(src, z, x, y, lacking);
    if (!rgb) continue;
    const { mask, count } = findNoDataMask(rgb);
    if (count === TILE * TILE) continue; // entirely black/no-data

    used?.add(src.id);
    if (src.colours) recolour(rgb, src.colours);
    if (!base) {
      base = Buffer.from(rgb);
      missing = mask;
      missingCount = count;
    } else if (missing) {
      for (let i = 0; i < TILE * TILE; i++) {
        if (missing[i] && !mask[i]) {
          base[i * 3] = rgb[i * 3];
          base[i * 3 + 1] = rgb[i * 3 + 1];
          base[i * 3 + 2] = rgb[i * 3 + 2];
          missing[i] = 0;
          missingCount--;
        }
      }
    }
    if (missingCount === 0) break;
  }
  return base;
}

/** Whether a photo tile should have what only some have. */
export type PhotoLookup = (what: keyof PhotoHas, tile: TileKey) => Promise<boolean>;
const RULES: Record<keyof PhotoHas, (tile: TileKey, clean?: PhotoCleaner) => Promise<boolean>> = {
  walls: (tile) => hasWalls(tile), lawns: (tile) => hasLawns(tile), airfields: (tile) => hasAirfields(tile), flights: hasFlights,
  yards: async (tile, clean) => await clean?.yards(tile) ?? false,
};
const KINDS = Object.keys(RULES) as (keyof PhotoHas)[];
/** What the map, the heights and, through what cleans it, the photo itself say. */
export const lookUp = (clean?: PhotoCleaner): PhotoLookup => (what, tile) => RULES[what](tile, clean);
const photoHas = async (tile: TileKey, clean?: PhotoCleaner): Promise<PhotoHas> => Object.fromEntries(await Promise.all(KINDS.map(async (what) => [what, await RULES[what](tile, clean)] as const)));
/**
 * Whether a world photo tile is as it is made today (cleanPhoto.ts). One that says nothing of walls, lawns, an airfield, yards or two flights is
 * looked up in the heights, on the map and, if should has what cleans it, in the photo, once a run; without them (no connection) it stays.
 */
export async function isPhotoToday(jpeg: Uint8Array, tile: TileKey, should = lookUp()): Promise<boolean> {
  if (tile.z < CLEAN_FROM) return true;
  // All that a tile can say of them.
  const says = Array.from({ length: 2 ** KINDS.length }, (_, k): PhotoHas => Object.fromEntries(KINDS.map((what, i) => [what, !!(k & 1 << i)]))).find((has) => isClean(jpeg, tile, has));
  if (!says) return false;
  for (const what of KINDS) if (!says[what] && await should(what, tile).catch(() => false)) return false;
  return true;
}

/** Downsamples 4 already-baked child JPEGs (2 x 2) into one parent 512 x 512 JPEG with zero network I/O. */
async function bakeFromChildren(tile: TileKey, outDir: string, clean?: PhotoCleaner): Promise<Buffer | undefined> {
  const children = [0, 1, 2, 3].map((k) => ({ z: tile.z + 1, x: tile.x * 2 + k % 2, y: tile.y * 2 + (k >> 1) }));
  const childFiles = children.map((t) => join(outDir, `${tileName(t)}.jpg`));
  for (const [k, f] of childFiles.entries()) if (!existsSync(f) || !await isPhotoToday(readFileSync(f), children[k], lookUp(clean))) return undefined;

  const out = Buffer.alloc(OUT_PX * OUT_PX * 3);
  const positions: [number, number][] = [[0, 0], [TILE, 0], [0, TILE], [TILE, TILE]];
  for (let k = 0; k < 4; k++) {
    const { data } = await sharp(childFiles[k]).resize(TILE, TILE).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const [ox, oy] = positions[k];
    for (let row = 0; row < TILE; row++) {
      data.copy(out, ((oy + row) * OUT_PX + ox) * 3, row * TILE * 3, (row + 1) * TILE * 3);
    }
  }
  const jpeg = await sharp(out, { raw: { width: OUT_PX, height: OUT_PX, channels: 3 } })
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer();
  return tile.z < CLEAN_FROM ? jpeg : markClean(jpeg, tile, await photoHas(tile, clean));
}

/**
 * Above 256 px, composite four children at z + 1 and resize before the single JPEG encode. clean: takes the
 * bridges and boats out (cleanPhoto.ts); where it could not (no connection) the tile is not marked, and made again next time; uncleaned: told of it.
 */
export async function bakeSingleImageryTile(
  tile: TileKey,
  sources: readonly WorldImagerySource[],
  options?: { pixels?: number; quality?: number; used?: Set<string>; lacking?: Set<string>; requireComplete?: boolean; clean?: PhotoCleaner; uncleaned?: (why: string) => void },
): Promise<Buffer | undefined> {
  let cleaned = !!options?.clean && tile.z >= CLEAN_FROM;
  const clean = async (rgb: Buffer, z: number, x: number, y: number) => {
    if (!cleaned) return;
    try { await options!.clean!(rgb, z, x, y); } catch (err) {
      if (options!.requireComplete) throw err;
      const why = err instanceof Error ? err.message : String(err);
      console.warn(`photo ${tileName(tile)} not cleaned:`, why);
      options!.uncleaned?.(why);
      cleaned = false;
    }
  };
  const quality = options?.quality ?? 80;
  const pixels = options?.pixels ?? OUT_PX;
  if (pixels <= TILE) {
    const sub = await compositeSubTile(sources, tile.z, tile.x, tile.y, options?.used, options?.lacking);
    if (!sub) return undefined;
    await clean(sub, tile.z, tile.x, tile.y);
    const jpeg = await sharp(sub, { raw: { width: TILE, height: TILE, channels: 3 } })
      .resize(pixels, pixels)
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();
    return cleaned ? markClean(jpeg, tile, await photoHas(tile, options!.clean)) : jpeg;
  }
  const out = Buffer.alloc(OUT_PX * OUT_PX * 3);
  let filled = 0;
  for (let dy = 0; dy < 2; dy++) {
    for (let dx = 0; dx < 2; dx++) {
      const sub = await compositeSubTile(sources, tile.z + 1, tile.x * 2 + dx, tile.y * 2 + dy, options?.used, options?.lacking);
      if (!sub && options?.requireComplete) return undefined;
      if (!sub) continue;
      filled++;
      await clean(sub, tile.z + 1, tile.x * 2 + dx, tile.y * 2 + dy);
      const ox = dx * TILE, oy = dy * TILE;
      for (let row = 0; row < TILE; row++) {
        sub.copy(out, ((oy + row) * OUT_PX + ox) * 3, row * TILE * 3, (row + 1) * TILE * 3);
      }
    }
  }
  if (!filled) return undefined;
  const jpeg = await sharp(out, { raw: { width: OUT_PX, height: OUT_PX, channels: 3 } })
    .resize(pixels, pixels)
    .jpeg({ quality, mozjpeg: true })
    .toBuffer();
  return cleaned ? markClean(jpeg, tile, await photoHas(tile, options!.clean)) : jpeg;
}

/** Bakes one 512 x 512 world imagery tile, downsampling local children when all 4 exist. */
async function bakeTile(tile: TileKey, sources: readonly WorldImagerySource[], outDir: string, clean?: PhotoCleaner, lacking?: Set<string>): Promise<Buffer | undefined> {
  const fromKids = await bakeFromChildren(tile, outDir, clean);
  if (fromKids) return fromKids;
  return bakeSingleImageryTile(tile, sources, { clean, lacking });
}

/** Photos made without a source that could not answer, by its id: another's picture is in its place, which must not go unseen. */
export class FellBack {
  private readonly photos = new Map<string, number>();
  add(lacking: ReadonlySet<string>) { for (const id of lacking) this.photos.set(id, (this.photos.get(id) ?? 0) + 1); }
  tell(name: string) { for (const [id, n] of this.photos) console.warn(`${name}: ${n} photo${n === 1 ? '' : 's'} without ${id}, which did not answer: from the next source, or missing. Build again when it does.`); }
}

export interface BakeWorldImageryOptions {
  /** Overwrite already-baked tiles instead of skipping them. */
  force?: boolean;
  /** Takes the bridges and boats out (cleanPhoto.ts). */
  clean?: PhotoCleaner;
}

/**
 * Bakes Web Mercator world imagery tiles within radius m of origin into outDir/z/x/y.jpg
 * (matching worldTerrain.ts's exact tile grid). Skips tiles already on disk unless force is set.
 */
export async function bakeWorldImagery(
  name: string,
  origin: GeoPoint,
  radius: number,
  sources: readonly WorldImagerySource[],
  outDir: string,
  options?: BakeWorldImageryOptions,
) {
  if (!sources.length) {
    console.log(`${name}: no world imagery sources available; skipped`);
    return;
  }
  // Sort finest-first (z = 13 -> 9) so parent tiles reuse freshly baked child tiles with zero extra fetches.
  const tiles = tilesNear(origin, radius).sort((a, b) => b.z - a.z || a.y - b.y || a.x - b.x);
  console.log(`${name}: world imagery cascade: ${sources.map((s) => s.id).join(' → ')}`);
  let written = 0, skipped = 0, missing = 0, bytes = 0;
  const fellBack = new FellBack();
  for (const [n, tile] of tiles.entries()) {
    const file = join(outDir, `${tileName(tile)}.jpg`), lacking = new Set<string>();
    if (!options?.force && existsSync(file) && await isPhotoToday(readFileSync(file), tile, lookUp(options?.clean))) {
      skipped++;
      continue;
    }
    const jpeg = await bakeTile(tile, sources, outDir, options?.clean, lacking);
    fellBack.add(lacking);
    if (!jpeg || lacking.size) { // one that fell back is not kept as if it were the right one
      missing++;
      continue;
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, jpeg);
    written++;
    bytes += jpeg.length;
    process.stdout.write(`\r${name}: ${n + 1}/${tiles.length} imagery tiles (${written} written)`);
  }
  console.log(
    `\n${name}: ${tiles.length} world imagery tiles within ${radius / 1000} km, `
    + `${written} written (${(bytes / 1e6).toFixed(2)} MB), ${skipped} cached${missing ? `, ${missing} unavailable` : ''}`,
  );
  fellBack.tell(name);
}
