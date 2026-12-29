// No trees on walls. Land cover has 10 m pixels, so a cliff's shadow, or the wood on top of it, comes out
// as trees on the wall itself.
import { elevation } from './elevation.ts';
import { localToGeo, tileBounds, type GeoPoint, type TileKey, type WorldTree } from './simCore.ts';
import { mercatorPixel } from './tiles.ts';

/**
 * Steeper than this, as rise over run, no tree stands: 45°. Measured on 2026-12-28 as the share of the
 * ground that ESA WorldCover calls trees, by slope: in Yosemite and west of Lake Tahoe it falls steadily up
 * to 45-50°, and beyond that it stays level or is noise, as on the Grand Canyon's walls (10 % from 35° to
 * 80°). Zurich's gullies are woods up to 45° (90 %), so the limit cannot be lower.
 */
export const STEEPEST_TREE = 1;
/** The slope is measured over this far each way, m: the best ground data have a height every 10 m. */
const STEP_M = 10;
/** The ground's own zoom for the slope; finer data come in at any zoom from 12 (elevation.ts). */
const ZOOM = 15;
/** Trees asked about at once: each needs four heights. */
const AT_ONCE = 2000;

const heightAt = (lat: number, lon: number) => elevation(ZOOM, ...mercatorPixel(lat, lon, ZOOM));

/** The trees that do not stand on a wall. where: a tree's place, m east and north of origin. */
export async function treesOffWalls<T>(
  origin: Pick<GeoPoint, 'lat' | 'lon'>, trees: readonly T[], where: (tree: T) => readonly [x: number, z: number], height = heightAt,
): Promise<T[]> {
  const from: GeoPoint = { lat: origin.lat, lon: origin.lon, elevation: 0 };
  const at = (x: number, z: number) => height(...localToGeo(from, x, z));
  const stands = async (tree: T) => {
    const [x, z] = where(tree);
    const [west, east, south, north] = await Promise.all([at(x - STEP_M, z), at(x + STEP_M, z), at(x, z - STEP_M), at(x, z + STEP_M)]);
    return Math.hypot(east - west, north - south) / (2 * STEP_M) <= STEEPEST_TREE;
  };
  const out: T[] = [];
  for (let i = 0; i < trees.length; i += AT_ONCE) {
    const some = trees.slice(i, i + AT_ONCE), kept = await Promise.all(some.map(stands));
    out.push(...some.filter((_, k) => kept[k]));
  }
  return out;
}

/** The same for a tile of the world's trees. */
export function tileTreesOffWalls(tile: TileKey, trees: readonly WorldTree[]): Promise<WorldTree[]> {
  const { south, north, west, east } = tileBounds(tile), origin = { lat: (south + north) / 2, lon: (west + east) / 2 };
  const high = (north - south) * 111320, wide = (east - west) * 111320 * Math.cos(origin.lat * Math.PI / 180);
  return treesOffWalls(origin, trees, (t) => [(t.u - 0.5) * wide, (t.v - 0.5) * high]);
}
