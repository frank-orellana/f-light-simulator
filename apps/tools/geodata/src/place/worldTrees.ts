// Shared Web Mercator z14 world tree tiles (places/tiles/trees/14/x/y.bin, FLWT v1 format)
// for distant forests beyond each POI's dense trees.bin.
//
// Land-cover rasters are fetched once per z13 super-tile (~3.6 km square, 400 x 400 px ≈ 9 m/px)
// into data/cache/build/landcover/world/<sourceId>/13/<x>_<y>.tif so nearby airports share both
// the raw land-cover cache and the baked z14 tree tiles.
//
// Trees that would stand on a building or in a road (OpenStreetMap through OpenFreeMap, the
// cached z14 vector tiles) are left out: treeClearings.ts; so are those in the water as it is drawn: waterTiles.ts,
// and those on walls: steep.ts.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { inRing } from '@f-light/core/math';
import { joinTrees, listedBlocker, listedTrees } from './cityTrees.ts';
import { EsaWorldCoverSampler } from './esaWorldCover.ts';
import type { Stand } from './features.ts';
import { ForestTypes } from './forestTypes.ts';
import { bridgeOutlines } from './libraryBridges.ts';
import { ESA_WORLDCOVER_FOREST } from './recipes.ts';
import {
  cityOf, decodeWorldTrees, encodeWorldTrees, isOwnWorldTrees, isWorldTrees, random, tileBounds, tileName, tileRect, WORLD_TREE_ZOOM, worldTreeTilesAround,
  type GeoPoint, type TileKey, type WorldTree,
} from './simCore.ts';
import { tileTreesOffWalls } from './steep.ts';
import { cached } from './tiles.ts';
import { clearTileTrees, tileClearings } from './treeClearings.ts';
import { treesOffWater } from './waterTiles.ts';

/** The trees that do not stand under one of the library's bridges, where they would grow through its road. */
export function treesOffBridges(tile: TileKey, trees: WorldTree[]): WorldTree[] {
  const { west, south } = tileBounds(tile), [wide, high] = tileSizeMeters(tile);
  const rings = bridgeOutlines({ lat: south, lon: west }).filter((ring) => [wide, high].every((size, k) => ring.some((p) => p[k] > 0) && ring.some((p) => p[k] < size)));
  return rings.length ? trees.filter(({ u, v }) => !rings.some((ring) => inRing(ring, u * wide, v * high))) : trees;
}

/** Trees made from land cover, off what they cannot stand on, and in cities that list their trees, those. */
async function standingTrees(tile: TileKey, made: WorldTree[], spacing: number) {
  const { west, east, south, north } = tileBounds(tile), [wide, high] = tileSizeMeters(tile);
  const listed = (await listedTrees([tile], (lat, lon) => [(lon - west) / (east - west) * wide, (lat - south) / (north - south) * high])).trees;
  let trees = await clearTileTrees(tile, made);
  if (listed.length) {
    const clearings = await tileClearings(tile), blocked = listedBlocker(clearings), { extent } = clearings;
    const joined = joinTrees(trees, (t) => [t.u * wide, t.v * high], listed, spacing, (x, z) => x < 0 || z < 0 || x >= wide || z >= high || blocked(x / wide * extent, (1 - z / high) * extent));
    trees = [...joined.made, ...joined.listed.map(({ x, z, height, kind }) => ({ u: x / wide, v: z / high, height, kind }))];
  }
  return tileTreesOffWalls(tile, await treesOffWater(tile, treesOffBridges(tile, trees)));
}

/** Default tree spacing on world tiles, m (sparser than close-in 9 m POI forests). */
const DEFAULT_SPACING_M = 16;
/** Pixels a side fetched per z13 super-tile (~9 m/px at mid-latitudes). */
const SUPER_PX = 400;

export interface WorldTreeSource {
  id: string;
  kind?: 'arcgis' | 'esa-worldcover';
  landCoverUrl?: string;
  forest: Record<number, Stand>;
}

interface CoverRaster {
  data: Buffer;
  width: number;
  height: number;
  channels: number;
  south: number;
  west: number;
  north: number;
  east: number;
}

/** Fetches (and caches) a z13 land-cover raster from an ArcGIS ImageServer. */
async function fetchSuperCover(source: WorldTreeSource, parent: TileKey): Promise<CoverRaster | undefined> {
  const { west, south, east, north } = tileBounds(parent);
  const url = `${source.landCoverUrl}/exportImage?bbox=${west},${south},${east},${north}&bboxSR=4326&imageSR=4326`
    + `&size=${SUPER_PX},${SUPER_PX}&format=tiff&pixelType=U8&interpolation=RSP_NearestNeighbor&compression=None`;
  const key = `landcover/world/${source.id}/${parent.z}/${parent.x}_${parent.y}`;
  try {
    const tiff = await cached(`${key}.tif`, `${url}&f=image`);
    const meta = JSON.parse((await cached(`${key}.json`, `${url}&f=json`)).toString()) as {
      extent?: { xmin: number; ymin: number; xmax: number; ymax: number };
    };
    const { data, info } = await sharp(tiff, { failOn: 'none' }).raw().toBuffer({ resolveWithObject: true });
    const ext = meta.extent;
    return {
      data,
      width: info.width,
      height: info.height,
      channels: info.channels,
      south: ext?.ymin ?? south,
      west: ext?.xmin ?? west,
      north: ext?.ymax ?? north,
      east: ext?.xmax ?? east,
    };
  } catch {
    return undefined;
  }
}

function sampleClass(cover: CoverRaster, lat: number, lon: number): number {
  const i = Math.floor(((lon - cover.west) / (cover.east - cover.west)) * cover.width);
  const j = Math.floor(((cover.north - lat) / (cover.north - cover.south)) * cover.height);
  if (i < 0 || j < 0 || i >= cover.width || j >= cover.height) return 0;
  return cover.data[(j * cover.width + i) * cover.channels];
}

function generateTileTrees(
  tile: TileKey,
  widthM: number,
  heightM: number,
  sampleAt: (lat: number, lon: number) => number,
  source: WorldTreeSource,
  spacing: number,
  conifersAt?: (lat: number, lon: number) => number | undefined,
): WorldTree[] {
  const { west, east, south, north } = tileBounds(tile);
  const cols = Math.max(1, Math.round(widthM / spacing));
  const rows = Math.max(1, Math.round(heightM / spacing));
  const seed = ((tile.x * 73856093) ^ (tile.y * 19349663) ^ (tile.z * 83492791)) >>> 0;
  const rand = random(seed || 17);
  const out: WorldTree[] = [];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const u = (col + rand()) / cols;
      const v = (row + rand()) / rows;
      const here = rand(), conifer = rand(), size = rand();
      const lon = west + u * (east - west);
      const lat = south + v * (north - south);
      const stand = source.forest[sampleAt(lat, lon)];
      if (!stand || here >= stand.density) continue;
      const [low, high] = stand.height;
      const height = low + (high - low) * Math.sqrt(size);
      const kind = (conifer < ((stand.typed && conifersAt?.(lat, lon)) ?? stand.conifers) ? 1 : 0) + 2 * stand.place;
      out.push({ u, v, height, kind });
    }
  }
  return out;
}

/** Shared by every tile: its blocks reach over many. */
const forestTypes = new ForestTypes();
const conifersAt = (lat: number, lon: number) => forestTypes.conifersAt(lat, lon);

/** Approximate tile dimensions in metres (origin-independent). */
function tileSizeMeters(tile: TileKey): [number, number] {
  const { west, east, south, north } = tileBounds(tile);
  const midLat = ((south + north) / 2) * Math.PI / 180;
  const widthM = (east - west) * 111320 * Math.cos(midLat);
  const heightM = (north - south) * 111320;
  return [Math.max(1, widthM), Math.max(1, heightM)];
}

/** Bakes a single origin-independent z14 FLWT tree tile using a shared ESA WorldCover sampler. */
export async function bakeSingleEsaTreeTile(
  tile: TileKey,
  sampler: EsaWorldCoverSampler,
  forest: Record<number, Stand>,
  spacing = DEFAULT_SPACING_M,
): Promise<Uint8Array> {
  const { south, west, north, east } = tileBounds(tile);
  await Promise.all([sampler.preloadBBox(south, west, north, east), forestTypes.preloadBBox(south, west, north, east)]);
  const [widthM, heightM] = tileSizeMeters(tile);
  const trees = await standingTrees(tile, generateTileTrees(
    tile,
    widthM,
    heightM,
    (lat, lon) => sampler.sample(lat, lon),
    { id: 'world-esa-worldcover', kind: 'esa-worldcover', forest },
    spacing,
    conifersAt,
  ), spacing);
  return encodeWorldTrees(trees);
}

export interface BakeWorldTreesOptions {
  force?: boolean;
  spacing_m?: number;
}

/**
 * Bakes z14 world tree tiles within radius m of origin into outDir/14/x/y.bin (FLWT v1),
 * skipping tiles on disk that are up to date unless force is true.
 */
export async function bakeWorldTrees(
  name: string,
  origin: GeoPoint,
  radius: number,
  source: WorldTreeSource,
  outDir: string,
  options?: BakeWorldTreesOptions,
) {
  const spacing = options?.spacing_m ?? DEFAULT_SPACING_M;
  const tiles = worldTreeTilesAround(origin, 0, 0, radius, WORLD_TREE_ZOOM);
  const pending: TileKey[] = [];
  // From the land cover this place would use, and by today's rules.
  const upToDate = (bytes: Uint8Array, tile: TileKey) =>
    isWorldTrees(bytes) && isOwnWorldTrees(bytes) === (source.kind !== 'esa-worldcover' && !cityOf(tile));
  let skipped = 0;
  for (const tile of tiles) {
    const file = join(outDir, `${tileName(tile)}.bin`);
    if (!options?.force && existsSync(file) && upToDate(readFileSync(file), tile)) skipped++;
    else pending.push(tile);
  }
  if (!pending.length) {
    console.log(`${name}: ${tiles.length} world tree tiles within ${radius / 1000} km, 0 written, ${skipped} cached`);
    return;
  }

  let written = 0, totalTrees = 0, bytes = 0, done = 0;
  // A city under a model of its own has the trees the game's server gives it on demand, whichever place
  // asks: the state's finer map holds a third as many in its parks (Boston Common 178, not 481).
  if (source.kind !== 'esa-worldcover') {
    const sampler = new EsaWorldCoverSampler();
    for (const tile of pending.filter((t) => cityOf(t))) {
      const data = await bakeSingleEsaTreeTile(tile, sampler, ESA_WORLDCOVER_FOREST, spacing);
      const file = join(outDir, `${tileName(tile)}.bin`);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, data);
      written++;
      done++;
      totalTrees += decodeWorldTrees(data).length;
      bytes += data.length;
    }
  }
  if (source.kind === 'esa-worldcover') {
    let south = Infinity, west = Infinity, north = -Infinity, east = -Infinity;
    for (const tile of pending) {
      const b = tileBounds(tile);
      south = Math.min(south, b.south);
      west = Math.min(west, b.west);
      north = Math.max(north, b.north);
      east = Math.max(east, b.east);
    }
    const sampler = new EsaWorldCoverSampler();
    await sampler.preloadBBox(south, west, north, east);
    await forestTypes.preloadBBox(south, west, north, east);
    const sampleAt = (lat: number, lon: number) => sampler.sample(lat, lon);
    for (const tile of pending) {
      done++;
      const rect = tileRect(origin, tile);
      const trees = await standingTrees(tile, generateTileTrees(tile, rect.x1 - rect.x0, rect.z1 - rect.z0, sampleAt, source, spacing, conifersAt), spacing);
      const data = encodeWorldTrees(trees);
      const file = join(outDir, `${tileName(tile)}.bin`);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, data);
      written++;
      totalTrees += trees.length;
      bytes += data.length;
      process.stdout.write(`\r${name}: ${done}/${pending.length} world tree tiles (${totalTrees.toLocaleString()} trees)`);
    }
  } else {
    // Group z14 tiles by z13 super-tile so each ~3.6 km land-cover raster is fetched once.
    const groups = new Map<string, { parent: TileKey; children: TileKey[] }>();
    for (const tile of pending) {
      if (cityOf(tile)) continue;
      const parent: TileKey = { z: tile.z - 1, x: tile.x >> 1, y: tile.y >> 1 };
      const key = tileName(parent);
      let g = groups.get(key);
      if (!g) groups.set(key, g = { parent, children: [] });
      g.children.push(tile);
    }

    for (const { parent, children } of groups.values()) {
      const cover = await fetchSuperCover(source, parent);
      const sampleAt = cover ? (lat: number, lon: number) => sampleClass(cover, lat, lon) : undefined;
      for (const tile of children) {
        done++;
        const rect = tileRect(origin, tile);
        const trees = sampleAt ? await standingTrees(tile, generateTileTrees(tile, rect.x1 - rect.x0, rect.z1 - rect.z0, sampleAt, source, spacing), spacing) : [];
        const data = encodeWorldTrees(trees, true);
        const file = join(outDir, `${tileName(tile)}.bin`);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, data);
        written++;
        totalTrees += trees.length;
        bytes += data.length;
        process.stdout.write(`\r${name}: ${done}/${pending.length} world tree tiles (${totalTrees.toLocaleString()} trees)`);
      }
    }
  }
  console.log(
    `\n${name}: ${tiles.length} world tree tiles within ${radius / 1000} km, `
    + `${written} written (${totalTrees.toLocaleString()} trees, ${(bytes / 1e6).toFixed(2)} MB), ${skipped} cached`,
  );
}
