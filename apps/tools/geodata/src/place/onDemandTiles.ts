// Dynamic on-demand world tile baker with write-through disk cache under data/places/tiles/.
// Lets the simulator stream real z9-z13 terrain (AWS Terrarium), z9-z13 imagery (MassGIS in MA,
// US NAIP across the US, EOX Sentinel-2 cloudless 2016 CC BY 4.0 worldwide), and z14 trees
// (ESA WorldCover 10 m CC BY 4.0) for ANY airport on Earth without pre-baking it first.
//
// Requests for the same tile are deduplicated, upstream work is bounded by a semaphore, and
// baked files are written atomically so subsequent visits serve straight from disk.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { keepFile } from '../keepFile.ts';
import { CITY_SOURCES } from './cities.ts';
import { photoCleaner, type Bridge, type PhotoCleaner } from './cleanPhoto.ts';
import { bakeCityTile } from './cityTiles.ts';
import { EsaWorldCoverSampler } from './esaWorldCover.ts';
import { kept } from './kept.ts';
import { bakeSingleOpenFreeMapAerowayTile } from './openFreeMapAeroways.ts';
import { bakeSingleOpenFreeMapBuildingTile } from './openFreeMapBuildings.ts';
import { scannedBuildings, solidOf } from './scanned.ts';
import { standingOn } from './mapHeights.ts';
import { ESA_WORLDCOVER_FOREST } from './recipes.ts';
import {
  cityOf, decodeCityTile, isCityTile, isScanned, isOwnWorldTrees, isStreetFile, isWorldAeroways, isWorldBuildings, isWorldTrees, isWorldPiers, isWorldWater, WORLD_PIER_ZOOM, MAX_TERRAIN_ZOOM, MAX_DETAIL_ZOOM, tileBounds, tileName, WORLD_AEROWAY_ZOOM, WORLD_BUILDING_ZOOM, WORLD_STREET_ZOOM, WORLD_TILES, WORLD_WATER_ZOOM,
  WORLD_TREE_ZOOM, type TileKey,
} from './simCore.ts';
import { bakeCoarseTerrainTile } from './worldGlobal.ts';
import { bakeSingleImageryTile, compositeSubTile, isPhotoToday, lookUp, resolveSourcesById, type PhotoLookup, type WorldImagerySource } from './worldImagery.ts';
import { bakeStreetTile } from './treeClearings.ts';
import { bakePierTile } from './pierTiles.ts';
import { FOLLOWED } from './photoFlights.ts';
import { SyncError } from './sync.ts';
import { bakeWaterTile } from './waterTiles.ts';
import { bakeSingleTerrainTile } from './worldTerrain.ts';
import { bakeSingleEsaTreeTile } from './worldTrees.ts';

export type DynamicTileKind = 'terrain' | 'imagery' | 'trees' | 'buildings' | 'aeroways' | 'streets' | 'water' | 'piers' | 'city';

const MA_BBOX = { south: 41.2, north: 42.9, west: -73.55, east: -69.9 };
/** Where Washington's own photo is; the airport's west half is not. */
const DC_BBOX = { south: 38.79, north: 38.996, west: -77.12, east: -76.909 };
/** Zurich and round it, all within Switzerland. */
const CH_BBOX = { south: 47.25, north: 47.55, west: 8.3, east: 8.8 };
/** The Grand Canyon round its village: the basemap's flight has the walls in black shadow. */
const GRAND_CANYON_BBOX = { south: 35.93, north: 36.25, west: -112.32, east: -111.85 };
/** Monument Valley: of the years flown, the one with the least shadow on the buttes. */
const MONUMENT_VALLEY_BBOX = { south: 36.85, north: 37.15, west: -110.3, east: -109.9 };
/** The Hoover Dam: the basemap changes flights along the state line, right over the dam. Two flights in one's colours. */
const HOOVER_DAM_BBOX = FOLLOWED['us-naip-az-2023'].box;
/** San Francisco, the Golden Gate and Alcatraz, close up: the basemap's own flight, which it gives no sharper than 1.9 m a pixel (z16). */
const SF_BBOX = { south: 37.68, north: 37.845, west: -122.53, east: -122.35 };
const US_BBOXES = [
  { south: 24.3, north: 49.5, west: -125.0, east: -66.8 },   // CONUS
  { south: 51.0, north: 71.5, west: -179.2, east: -129.9 },  // Alaska
  { south: 18.8, north: 22.3, west: -160.5, east: -154.7 },  // Hawaii
  { south: 17.8, north: 18.6, west: -67.3, east: -65.2 },    // Puerto Rico
];

function intersects(
  a: { south: number; north: number; west: number; east: number },
  b: { south: number; north: number; west: number; east: number },
): boolean {
  return a.west <= b.east && a.east >= b.west && a.south <= b.north && a.north >= b.south;
}

class Semaphore {
  private active = 0;
  private queue: (() => void)[] = [];
  private readonly max: number;
  constructor(max: number) {
    this.max = max;
  }
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.queue.shift()?.();
    }
  }
}

/** unfit: why it will do for a look now, but not for players. */
interface Made { data: Buffer | null; unfit?: string }
const inFlight = new Map<string, Promise<Made>>();
const none = (data: Buffer | null = null): Made => ({ data });
const limiters: Record<DynamicTileKind, Semaphore> = {
  terrain: new Semaphore(4),
  imagery: new Semaphore(4),
  trees: new Semaphore(2),
  buildings: new Semaphore(3),
  aeroways: new Semaphore(3),
  streets: new Semaphore(3),
  water: new Semaphore(3),
  piers: new Semaphore(3),
  city: new Semaphore(1),
};
const sourceCache = new Map<string, WorldImagerySource[]>();
const esaSampler = new EsaWorldCoverSampler();

/** Picks a commercial-safe, attribution-verified imagery cascade for the tile's location and zoom. */
function imagerySourcesForTile(db: DatabaseSync, tile: TileKey): WorldImagerySource[] {
  let ids: string[];
  if (tile.z <= 5) {
    ids = ['world-nasa-bluemarble', 'world-eox-s2cloudless'];
  } else if (tile.z <= 7) {
    ids = ['world-eox-s2cloudless', 'world-nasa-bluemarble'];
  } else {
    const b = tileBounds(tile);
    if (intersects(b, MA_BBOX)) {
      ids = ['us-ma-massgis-ortho-2025', 'us-naip', 'world-eox-s2cloudless'];
    } else if (tile.z >= 12 && intersects(b, DC_BBOX)) {
      ids = ['us-dc-ortho-2025', 'us-naip', 'world-eox-s2cloudless'];
    } else if (tile.z >= 12 && intersects(b, CH_BBOX)) {
      ids = ['ch-swissimage', 'world-eox-s2cloudless'];
    } else if (tile.z >= 12 && intersects(b, GRAND_CANYON_BBOX)) {
      ids = ['us-az-naip-2019', 'us-naip', 'world-eox-s2cloudless'];
    } else if (tile.z >= 12 && intersects(b, MONUMENT_VALLEY_BBOX)) {
      ids = ['us-ut-naip-2011', 'us-naip', 'world-eox-s2cloudless'];
    } else if (tile.z >= 12 && intersects(b, HOOVER_DAM_BBOX)) {
      ids = ['us-naip-az-2023', 'us-naip', 'world-eox-s2cloudless'];
    } else if (tile.z > MAX_TERRAIN_ZOOM && intersects(b, SF_BBOX)) {
      ids = ['us-ca-naip-2020', 'us-naip', 'world-eox-s2cloudless'];
    } else if (US_BBOXES.some((u) => intersects(b, u))) {
      ids = ['us-naip', 'world-eox-s2cloudless'];
    } else {
      ids = ['world-eox-s2cloudless'];
    }
  }
  const key = ids.join(',');
  let resolved = sourceCache.get(key);
  if (!resolved) {
    resolved = resolveSourcesById(db, ids);
    sourceCache.set(key, resolved);
  }
  return resolved;
}

/** Validates whether a requested world tile coordinate is eligible for on-demand baking. */
export function isValidDynamicTile(kind: DynamicTileKind, tile: TileKey): boolean {
  const { z, x, y } = tile;
  if (!Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y)) return false;
  if (z < 0 || z > (kind === 'imagery' ? MAX_DETAIL_ZOOM : MAX_TERRAIN_ZOOM)) return false;
  const max = 2 ** z;
  if (x < 0 || x >= max || y < 0 || y >= max) return false;
  if (kind === 'trees') return z === WORLD_TREE_ZOOM;
  if (kind === 'buildings') return z === WORLD_BUILDING_ZOOM;
  if (kind === 'city') return z === WORLD_BUILDING_ZOOM && cityOf(tile) !== undefined;
  if (kind === 'streets') return z === WORLD_STREET_ZOOM;
  if (kind === 'water') return z === WORLD_WATER_ZOOM;
  if (kind === 'piers') return z === WORLD_PIER_ZOOM;
  if (kind === 'aeroways') return z === WORLD_AEROWAY_ZOOM;
  return (z >= WORLD_TILES.minZoom && z <= MAX_DETAIL_ZOOM) || z === 6 || z === 3;
}

/**
 * The tile in the cache; none for one of before (in another format, trees placed or a photo cleaned by other rules),
 * which is baked again (from OpenFreeMap's own cached tile). Trees from a place's own land cover are its builder's to make.
 * should: tells of a photo that says nothing of walls, lawns, an airfield or yards whether it should have them.
 */
export async function keptWorldTile(kind: DynamicTileKind, file: string, should?: PhotoLookup): Promise<Buffer | undefined> {
  if (!existsSync(file)) return undefined;
  const bytes = readFileSync(file);
  const photo = () => { const [z = 0, x = 0, y = 0] = (/(\d+)[\\/](\d+)[\\/](\d+)\.jpg$/.exec(file) ?? []).slice(1).map(Number); return { z, x, y }; };
  const old = (kind === 'imagery' && !await isPhotoToday(bytes, photo(), should)) || (kind === 'buildings' && !isWorldBuildings(bytes)) || (kind === 'city' && !isCityTile(bytes))
    || (kind === 'water' && !isWorldWater(bytes)) || (kind === 'piers' && !isWorldPiers(bytes)) || (kind === 'streets' && !isStreetFile(bytes)) || (kind === 'aeroways' && !isWorldAeroways(bytes))
    || (kind === 'trees' && !isWorldTrees(bytes) && !isOwnWorldTrees(bytes));
  return old ? undefined : bytes;
}

const cleaners = new Map<string, PhotoCleaner>();
/** Takes the bridges, their shadows and the boats out of the aerial photo, with that folder's ground tiles (cleanPhoto.ts). */
export function cleanerFor(db: DatabaseSync, placesDir: string): PhotoCleaner {
  const known = cleaners.get(placesDir);
  if (known) return known;
  const read = (t: TileKey) => compositeSubTile(imagerySourcesForTile(db, t), t.z, t.x, t.y);
  // The colours of most rules are from these.
  const near: Record<number, typeof read> = { 14: kept(64, read), 15: kept(64, read) };
  const one = photoCleaner({
    async bridges(tile) {
      const city = cityOf(tile), out: Bridge[] = [], b = tileBounds(tile), NEAR = 0.01;
      if (!city) return out;
      for await (const part of CITY_SOURCES[city].bridges?.(tile) ?? []) out.push(part);
      return [...out, ...scannedBuildings().filter((s) => s.bridge && s.lat > b.south - NEAR && s.lat < b.north + NEAR && s.lon > b.west - NEAR && s.lon < b.east + NEAR).map((s) => ({ centre: s, solid: solidOf(s) }))];
    },
    terrain: (tile) => getOrBakeWorldTile(db, 'terrain', tile, placesDir),
  }, (z, x, y) => (near[z] ?? read)({ z, x, y }));
  cleaners.set(placesDir, one);
  return one;
}

/**
 * Returns the requested world tile from disk cache if present, or bakes it on demand,
 * writes it atomically to `placesDir/tiles/<kind>/<z>/<x>/<y>.<ext>`, and returns its bytes.
 */
export const getOrBakeWorldTile = async (db: DatabaseSync, kind: DynamicTileKind, tile: TileKey, placesDir: string): Promise<Buffer | null> =>
  (await make(db, kind, tile, placesDir)).data;

/** A photo that must not go to players as it is; why: in a sentence's middle. */
export class UnfitPhoto extends SyncError {
  readonly why: string;
  constructor(why: string) {
    super(502, `Not released: ${why}. Players keep what they have. Release again later.`);
    this.why = why;
  }
}
/**
 * The same tile for a release or an app, where it stays: refused (UnfitPhoto) while its photo's source does not answer, instead of
 * another source's in its place, and while the bridges and boats cannot be taken out of it.
 */
export async function tileToRelease(db: DatabaseSync, kind: DynamicTileKind, tile: TileKey, placesDir: string): Promise<Buffer | null> {
  const { data, unfit } = await make(db, kind, tile, placesDir);
  if (unfit) throw new UnfitPhoto(unfit);
  return data;
}

async function make(db: DatabaseSync, kind: DynamicTileKind, tile: TileKey, placesDir: string): Promise<Made> {
  if (!isValidDynamicTile(kind, tile)) return none();
  const ext = kind === 'imagery' ? 'jpg' : 'bin';
  const name = tileName(tile);
  const file = join(placesDir, 'tiles', kind, `${name}.${ext}`);
  const should = lookUp(cleanerFor(db, placesDir)), there = await keptWorldTile(kind, file, should);
  if (there) return none(there);

  const key = `${kind}/${name}`;
  const pending = inFlight.get(key);
  if (pending) return pending;

  const task = limiters[kind].run(async () => {
    const there = await keptWorldTile(kind, file, should);
    if (there) return none(there);
    try {
      let out: Buffer | Uint8Array | undefined;
      let detail = '';
      const lacking = new Set<string>();
      let unfit: string | undefined;
      if (kind === 'terrain') {
        out = tile.z < WORLD_TILES.minZoom
          ? await bakeCoarseTerrainTile(tile)
          : await bakeSingleTerrainTile(tile);
        detail = 'terrarium';
      } else if (kind === 'imagery') {
        const sources = imagerySourcesForTile(db, tile).filter(s => tile.z <= MAX_TERRAIN_ZOOM || tile.z <= s.maxZoom);
        if (!sources.length) return none();
        out = await bakeSingleImageryTile(tile, sources, {
          pixels: tile.z >= sources[0].maxZoom ? 256 : 512,
          quality: tile.z <= 6 ? 78 : 80,
          clean: cleanerFor(db, placesDir),
          lacking,
          uncleaned: (why) => { unfit = `the bridges and boats could not be taken out of the photo ${name} (${why})`; },
        });
        if (lacking.size) unfit = `${[...lacking].join(', ')} did not answer for the photo ${name}, and another source's would have gone in its place`;
        if (lacking.size) console.warn(`[on-demand] ${kind}/${name}.${ext}: ${[...lacking].join(', ')} did not answer, ${out ? 'so it is from the next source, and not kept' : 'none made'}`);
        detail = sources[0].id;
      } else if (kind === 'trees') {
        out = await bakeSingleEsaTreeTile(tile, esaSampler, ESA_WORLDCOVER_FOREST);
        detail = 'world-esa-worldcover';
      } else if (kind === 'buildings') {
        // Of a city with a scan: what its own model leaves out is told from that model's tile, which has to be there first.
        const scan = await standingOn(tile), city = scan && !isScanned(tile) ? (await make(db, 'city', tile, placesDir)).data : undefined;
        if (city === null) {
          lacking.add("the city's model");
          unfit = `the city's own model did not answer for the buildings ${name}`;
        }
        out = await bakeSingleOpenFreeMapBuildingTile(tile, { scan, cover: city ? decodeCityTile(city).cover : undefined });
        detail = 'world-openfreemap-buildings';
      } else if (kind === 'streets') {
        out = await bakeStreetTile(tile);
        detail = 'world-openfreemap-roads';
      } else if (kind === 'water') {
        out = await bakeWaterTile(tile);
        detail = 'world-openfreemap-water';
      } else if (kind === 'piers') {
        out = await bakePierTile(tile);
        detail = 'world-openfreemap-piers';
      } else if (kind === 'city') {
        const city = cityOf(tile);
        if (!city) return none();
        const { read, photos, source } = CITY_SOURCES[city];
        out = await bakeCityTile(tile, read, resolveSourcesById(db, photos));
        detail = source;
      } else {
        out = await bakeSingleOpenFreeMapAerowayTile(tile);
        detail = 'world-openfreemap-aeroways';
      }
      if (!out) return { data: null, unfit };
      const buf = Buffer.isBuffer(out) ? out : Buffer.from(out.buffer, out.byteOffset, out.byteLength);
      if (lacking.size) return { data: buf, unfit }; // made again the next time, from the right source
      keepFile(file, buf);
      console.log(`[on-demand] baked ${kind}/${name}.${ext} (${(buf.length / 1024).toFixed(1)} KB, ${detail})`);
      return { data: buf, unfit };
    } catch (err) {
      console.warn(`[on-demand] failed ${kind}/${name}.${ext}:`, err instanceof Error ? err.message : err);
      return none(kind === 'trees' && existsSync(file) ? readFileSync(file) : null); // the old trees rather than none
    }
  }).finally(() => {
    inFlight.delete(key);
  });

  inFlight.set(key, task);
  return task;
}
