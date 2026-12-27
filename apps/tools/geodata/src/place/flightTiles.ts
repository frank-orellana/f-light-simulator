// The world tiles a flight on a map may ask for: what a release to players builds and carries. The
// camera may be anywhere within the map's reach (worldReach_m, either way from its origin) and its city, low, at
// the highest scenery detail. Past it players see what the store has from other maps, and coarse ground.
import { cityArea, cityOf, cityZones } from '../../../../../packages/core/src/cityModels.ts';
import { placeDetailAreas } from '../../../../../packages/core/src/place.ts';
import {
  ancestorTile, detailCap, MAX_TERRAIN_ZOOM, tileName, tileOf, tileRect, WORLD_TILES, type DetailAreas, type TileKey,
} from '../../../../../packages/core/src/worldTiles.ts';
import { areaOfBoth, localToGeo } from '../../../../../packages/core/src/map.ts';
import { WORLD_WATER_ZOOM } from '../../../../../packages/core/src/worldWater.ts';
import type { PlaceManifest } from './manifest.ts';
import type { DynamicTileKind } from './onDemandTiles.ts';

/** How far (m) the game draws each layer at most: Ultra, or nearest above it (apps/web/src/render: PRESET, REACH, DETAIL and AHEAD). */
const REACH = { buildings: 3500, aeroways: 3500, trees: 5000, streets: 1500, piers: 3500 };
/** The same, for a city's skyline; and the finest split of the ground (worldTerrain.ts, ULTRA_SPLIT). */
const SKYLINE = 9000, SPLIT = WORLD_TILES.split * 1.6, CITY_REACH = 30_000, WATER = 17_000;
const LAYER_ZOOM = 14, COARSE_ZOOM = 6;

export interface FlightTile { kind: DynamicTileKind; tile: TileKey; name: string }
type Flown = Pick<PlaceManifest, 'id' | 'origin' | 'bounds' | 'worldReach_m' | 'tier' | 'detailZones' | 'detailPolygons' | 'detailTiles'>;

export function flightTiles(m: Flown): FlightTile[] {
  const origin = { lat: m.origin.lat, lon: m.origin.lon, elevation: m.origin.elevation_m }, half = m.worldReach_m;
  const flown = areaOfBoth({ x0: -half, x1: half, z0: -half, z1: half }, cityArea(origin));
  const away = (r: ReturnType<typeof tileRect>) => Math.hypot(Math.max(r.x0 - flown.x1, flown.x0 - r.x1, 0), Math.max(r.z0 - flown.z1, flown.z0 - r.z1, 0));
  const found = new Map<string, FlightTile>();
  const add = (kind: DynamicTileKind, tile: TileKey) => {
    const name = `${kind}/${tileName(tile)}.${kind === 'imagery' ? 'jpg' : 'bin'}`;
    found.set(name, { kind, tile, name });
  };
  /** Every tile of a zoom that may be within reach. */
  const grid = (z: number, reach: number) => {
    const [south, west] = localToGeo(origin, flown.x0 - reach, flown.z0 - reach), [north, east] = localToGeo(origin, flown.x1 + reach, flown.z1 + reach);
    const a = tileOf(north, west, z), b = tileOf(south, east, z), out: TileKey[] = [];
    for (let x = a.x; x <= b.x; x++) for (let y = a.y; y <= b.y; y++) out.push({ z, x, y });
    return out;
  };

  const { detailZones, detailPolygons, detailTiles } = placeDetailAreas(m);
  const own = m.bounds?.half_m ?? 0;
  const areas: DetailAreas = {
    zones: [...detailZones ?? [], ...cityZones(origin, CITY_REACH, own)],
    polygons: detailPolygons, tiles: detailTiles,
  };
  const ground = (tile: TileKey) => {
    const r = tileRect(origin, tile), d = away(r);
    if (d > WORLD_TILES.reach) return;
    if (tile.z <= MAX_TERRAIN_ZOOM) add('terrain', tile);
    add('imagery', tile);
    if (tile.z >= detailCap(areas, tile, r, WORLD_TILES.maxZoom) || d >= SPLIT * (r.x1 - r.x0)) return;
    for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) ground({ z: tile.z + 1, x: tile.x * 2 + i, y: tile.y * 2 + j });
  };
  for (const tile of grid(WORLD_TILES.minZoom, WORLD_TILES.reach)) {
    ground(tile);
    for (const kind of ['terrain', 'imagery'] as const) add(kind, ancestorTile(tile, COARSE_ZOOM)); // where the game's flight goes past all of these
  }

  // The camera's wider picture of the water, and as far as it goes before the next (worldWater.ts).
  for (const tile of grid(WORLD_WATER_ZOOM, WATER)) add('water', tile);
  for (const tile of grid(LAYER_ZOOM, SKYLINE)) {
    const d = away(tileRect(origin, tile)), inCity = cityOf(tile) !== undefined && d <= SKYLINE;
    for (const kind of ['buildings', 'aeroways', 'trees', 'streets', 'piers'] as const) if (d <= REACH[kind] || (kind === 'buildings' && inCity)) add(kind, tile);
    if (inCity) add('city', tile);
  }
  return [...found.values()];
}
