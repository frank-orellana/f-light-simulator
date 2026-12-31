// A place's skyline: the tall buildings of a city in sight of it, from the city's own model (cities.ts), for the game
// to stand there until the streamed tiles arrive, or without a connection. One rule for every place, not a list of
// them: what is taller than core's LANDMARK within REACH of the field, each as the shape that the streamed tiles draw far away,
// so nothing changes in the picture when those come. A place without any gets no file. docs/TERRAIN.md, "Skylines".
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { writePack } from '@f-light/core/tilePacks';
import type { openIndex } from '../db.ts';
import { PLACES_DIR } from '../paths.ts';
import { CITY_SOURCES } from './cities.ts';
import { fill } from './cityTiles.ts';
import type { PlaceManifest } from './manifest.ts';
import { getOrBakeWorldTile } from './onDemandTiles.ts';
import {
  cityOf, covered, COVER, decodeCityTile, emptyCover, encodeCityTile, LANDMARK, setCover, tileName, tileRect, WORLD_BUILDING_ZOOM, worldBuildingTilesAround,
  type CityBuilding, type CityTile, type GeoPoint, type TileKey,
} from './simCore.ts';

export const SKYLINE_FILE = 'skyline.bin';
/** As far from the field as High draws a city's tall ones (apps/web render/worldBuildings.ts), m. */
export const REACH = 7000;

/** The skyline of the place, as place.json names it. */
export const placeSkyline = (origin: GeoPoint): NonNullable<PlaceManifest['skyline']> => ({ file: SKYLINE_FILE, format: 'FLWP', sourceId: CITY_SOURCES[cityNear(origin)!].source });
const tilesNear = (origin: GeoPoint) => worldBuildingTilesAround(origin, 0, 0, REACH, WORLD_BUILDING_ZOOM).filter((tile) => cityOf(tile));
const cityNear = (origin: GeoPoint) => tilesNear(origin).map(cityOf)[0];

/** A building as only the shape that stands for it far away, which is then all large (core CityBuilding.faces). */
export function farOnly(b: CityBuilding): CityBuilding {
  const from = b.own < b.faces.length ? b.faces.slice(b.own) : b.faces.slice(0, b.large);
  const used = [...new Set(from.flatMap(({ corners }) => Array.from(corners)))].sort((a, b) => a - b), place = new Map(used.map((old, i) => [old, i]));
  return {
    ...b, points: used.flatMap((i) => [b.points[3 * i], b.points[3 * i + 1], b.points[3 * i + 2]]),
    faces: from.map((f) => ({ ...f, corners: Array.from(f.corners, (c) => place.get(c)!) })), large: from.length, own: from.length,
  };
}

/** What of a city's tile belongs to the skyline of a place: its tall ones, and of the ground that the city covers only theirs. */
export function skylineTile(origin: GeoPoint, tile: TileKey, city: CityTile): CityTile | undefined {
  const { x0, z0, x1, z1 } = tileRect(origin, tile), width = x1 - x0, depth = z1 - z0;
  const buildings = city.buildings.filter((b) => b.tall > LANDMARK && Math.hypot(x0 + b.u * width, z0 + b.v * depth) < REACH).map(farOnly).filter((b) => b.points.length >= 9); // a part made by hand may have nothing for far away: a triangle of no size
  if (!buildings.length) return undefined;
  const under = emptyCover(), cover = emptyCover();
  for (const { u, v, points, faces } of buildings) for (const { corners } of faces) for (let i = 0; i < corners.length; i += 3) {
    fill(under, [0, 1, 2].map((k) => [u + points[3 * corners[i + k]] / width, v + points[3 * corners[i + k] + 2] / depth] as const));
  }
  for (let y = 0; y < COVER; y++) for (let x = 0; x < COVER; x++) {
    const u = (x + 0.5) / COVER, v = (y + 0.5) / COVER;
    if (covered(under, u, v) && covered(city.cover, u, v)) setCover(cover, u, v);
  }
  return { cover, buildings };
}

/**
 * Writes the place's skyline into its folder, or takes away the one of before; true: it has one. The city's tiles are the
 * shared ones (PLACES_DIR), made if they are not there: `pnpm city-tiles` makes several at once.
 */
export async function buildSkyline(db: ReturnType<typeof openIndex>, origin: GeoPoint, placeDir: string): Promise<boolean> {
  const tiles = new Map<string, Uint8Array>();
  let count = 0;
  for (const tile of tilesNear(origin)) {
    const bytes = await getOrBakeWorldTile(db, 'city', tile, PLACES_DIR);
    if (!bytes) throw new Error(`The city's tile ${tileName(tile)} could not be made`);
    const found = skylineTile(origin, tile, decodeCityTile(bytes));
    if (!found) continue;
    tiles.set(`city/${tileName(tile)}.bin`, encodeCityTile(found));
    count += found.buildings.length;
  }
  const file = join(placeDir, SKYLINE_FILE);
  if (!count) {
    rmSync(file, { force: true });
    console.log('Skyline: no tall buildings of a city near by');
    return false;
  }
  const packed = gzipSync(writePack(tiles), { level: 9 });
  writeFileSync(file, packed);
  console.log(`Skyline: ${count} buildings in ${tiles.size} tiles, ${Math.round(packed.length / 1000)} kB`);
  return true;
}
