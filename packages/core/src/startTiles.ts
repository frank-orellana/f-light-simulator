// Which of the distant scenery's tiles (worldTiles.ts) a flight asks for as it starts, for the menu to download ahead of it.
import { CITY_MODELS_VERSION, cityOf, cityZones } from './cityModels.ts';
import type { FieldMap } from './map.ts';
import { photoChain } from './photoChain.ts';
import type { SceneryDetail } from './settings.ts';
import { STREET_FILE_VERSION } from './streetFile.ts';
import { terrainReach } from './terrain.ts';
import { TileTree } from './tileTree.ts';
import { MAX_TERRAIN_ZOOM, tileName, WORLD_PHOTO_VERSION, WORLD_TILES, type TileChoice, type TileRect } from './worldTiles.ts';
import { WORLD_AEROWAY_VERSION, WORLD_AEROWAY_ZOOM } from './worldAeroways.ts';
import { WORLD_BUILDING_ZOOM, WORLD_BUILDINGS_VERSION } from './worldBuildings.ts';
import { WORLD_PIER_ZOOM, WORLD_PIERS_VERSION } from './worldPiers.ts';
import { WORLD_STREET_ZOOM } from './worldStreets.ts';
import { WORLD_TREE_ZOOM, worldTreeTilesAround } from './worldTrees.ts';
import { waterTilesAround, WORLD_WATER_VERSION } from './worldWater.ts';

/** How far from the camera each kind is drawn, m; skyline: a city's largest buildings. */
export const STREAMED_REACH = {
  trees: { low: 1200, medium: 1800, high: 2800, ultra: 5000 },
  buildings: { low: 1000, medium: 1600, high: 2600, ultra: 3500 },
  skyline: { low: 4500, medium: 7000, high: 7000, ultra: 9000 },
  piers: { low: 1000, medium: 1600, high: 2600, ultra: 3500 },
  streets: { low: 250, medium: 350, high: 500, ultra: 700 },
} as const satisfies Record<string, Record<SceneryDetail, number>>;
/** Aeroways and water are the same on all, the streets' tiles fetched so much before they are near, m. */
export const AEROWAY_REACH = 3500, WATER_REACH = 16_000, STREETS_AHEAD = 800;

/** Maps this near a city have its sharp ground, m. */
export const CITY_REACH = 30_000;
/** On Ultra the ground (its shape and its photo) is as fine this many times farther away. */
const ULTRA_SPLIT = 1.6;
export const groundChoice = (scenery: SceneryDetail): TileChoice => (scenery === 'ultra' ? { ...WORLD_TILES, split: WORLD_TILES.split * ULTRA_SPLIT } : WORLD_TILES);

/** The tiles of a flight that starts at x, z, as the places server names them (terrain/13/2466/3037.bin), the coarser ground first. Not those the place has of its own (FieldMap.bundledTiles). */
export function startTiles(map: FieldMap, x: number, z: number, scenery: SceneryDetail): string[] {
  const { origin, bundledTiles: own } = map;
  if (!origin) return [];
  const skip = map.terrain ? terrainReach(map.terrain) : 0, cities = map.imagery?.length ? cityZones(origin, CITY_REACH, skip) : [];
  const inside = (r: TileRect) => skip > 0 && r.x0 >= -skip && r.x1 <= skip && r.z0 >= -skip && r.z1 <= skip;
  const tree = new TileTree(origin, groundChoice(scenery), { zones: [...map.detailZones ?? [], ...cities], polygons: map.detailPolygons, tiles: map.detailTiles });
  const ground = new Map<string, number>();
  for (const { chain } of tree.around(x, z, 0)) {
    for (const t of chain) if (t.z <= MAX_TERRAIN_ZOOM && !inside(t.rect)) ground.set(`terrain/${t.name}.bin`, t.z);
    for (const t of photoChain(chain, own)) ground.set(`imagery/${t.name}.jpg?v=${WORLD_PHOTO_VERSION}`, t.z + 0.5);
  }
  const files = [...ground].sort(([, a], [, b]) => a - b).map(([file]) => file);
  const add = (kind: string, reach: number, zoom: number, version?: number, only = (_: { z: number; x: number; y: number }) => true) => {
    for (const t of worldTreeTilesAround(origin, x, z, reach, zoom)) if (only(t)) files.push(`${kind}/${tileName(t)}.bin${version ? `?v=${version}` : ''}`);
  };
  const isCity = (t: { z: number; x: number; y: number }) => !!cityOf(t), reach = (of: keyof typeof STREAMED_REACH) => STREAMED_REACH[of][scenery];
  for (const t of waterTilesAround(origin, x, z, WATER_REACH)) files.push(`water/${tileName(t)}.bin?v=${WORLD_WATER_VERSION}`);
  add('buildings', reach('buildings'), WORLD_BUILDING_ZOOM, WORLD_BUILDINGS_VERSION);
  add('buildings', reach('skyline'), WORLD_BUILDING_ZOOM, WORLD_BUILDINGS_VERSION, isCity);
  add('city', reach('skyline'), WORLD_BUILDING_ZOOM, CITY_MODELS_VERSION, isCity);
  add('trees', reach('trees'), WORLD_TREE_ZOOM);
  add('aeroways', AEROWAY_REACH, WORLD_AEROWAY_ZOOM, WORLD_AEROWAY_VERSION);
  add('piers', reach('piers'), WORLD_PIER_ZOOM, WORLD_PIERS_VERSION);
  add('streets', reach('streets') + STREETS_AHEAD, WORLD_STREET_ZOOM, STREET_FILE_VERSION);
  return [...new Set(files)].filter((file) => !own?.has(`tiles/${file.split('?')[0]}`));
}
