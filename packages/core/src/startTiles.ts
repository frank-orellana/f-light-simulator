// How far off the distant scenery's tiles (worldTiles.ts) are drawn and fetched, by kind and detail.
import type { SceneryDetail } from './settings.ts';
import { WORLD_TILES, type TileChoice } from './worldTiles.ts';

/** How far from the camera each kind is drawn, m; skyline: a city's largest buildings. */
export const STREAMED_REACH = {
  trees: { low: 1200, medium: 1800, high: 2800, ultra: 5000 },
  buildings: { low: 1000, medium: 1600, high: 2600, ultra: 3500 },
  skyline: { low: 4500, medium: 7000, high: 7000, ultra: 9000 },
  piers: { low: 1000, medium: 1600, high: 2600, ultra: 3500 },
  streets: { low: 250, medium: 350, high: 500, ultra: 700 },
} as const satisfies Record<string, Record<SceneryDetail, number>>;
/** Aeroways are the same on all, the streets' tiles fetched so much before they are near, m. */
export const AEROWAY_REACH = 3500, STREETS_AHEAD = 800;

/** Maps this near a city have its sharp ground, m. */
export const CITY_REACH = 30_000;
/** On Ultra the ground (its shape and its photo) is as fine this many times farther away. */
const ULTRA_SPLIT = 1.6;
export const groundChoice = (scenery: SceneryDetail): TileChoice => (scenery === 'ultra' ? { ...WORLD_TILES, split: WORLD_TILES.split * ULTRA_SPLIT } : WORLD_TILES);
