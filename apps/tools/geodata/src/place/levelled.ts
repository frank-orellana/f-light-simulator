// All the ground that is levelled by hand, whatever the elevation data has: under landmarks and at the ends of bridges. The places' own
// terrain (terrain.ts) and the world's tiles (worldTerrain.ts) both take it from here.
import { HOOVER_GROUND } from './hooverDam.ts';
import { BRIDGE_GROUND } from './libraryBridges.ts';
import { applyPoiFlatten, geoToLocal, tileBounds, type Poi, type TileKey } from './simCore.ts';
import type { Levelled } from './terrain.ts';
import { LANDMARK_GROUND } from './washingtonLandmarks.ts';

/** Not a constant: some of these modules read this one themselves. */
export const levelledGround = (): readonly Levelled[] => [...LANDMARK_GROUND, ...HOOVER_GROUND, ...BRIDGE_GROUND];

/** The ground of a world tile with samples so far apart, m, once levelled; none where nothing is. A disc narrower than that would leave a spike. */
export function levelledIn(tile: TileKey, spacing: number, level = levelledGround()): ((lat: number, lon: number, height: number) => number) | undefined {
  const { south, north, west, east } = tileBounds(tile), middle = { lat: (south + north) / 2, lon: (west + east) / 2, elevation: 0 };
  const [wide, high] = geoToLocal(middle, north, east);
  const discs = level.filter(({ radius }) => 2 * radius >= spacing).map(({ lat, lon, height, radius, blend }): Poi => { const [x, z] = geoToLocal(middle, lat, lon); return { name: '', x, z, radius, flatten: height, blend }; })
    .filter(({ x, z, radius, blend = 0 }) => Math.abs(x) < wide + radius + blend && Math.abs(z) < high + radius + blend);
  return discs.length ? (lat, lon, height) => applyPoiFlatten(discs, ...geoToLocal(middle, lat, lon), height) : undefined;
}
