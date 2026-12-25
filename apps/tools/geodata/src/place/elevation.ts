// Heights above sea level from Terrain Tiles on AWS (Mapzen's terrarium PNGs, free, no key),
// fetched once into the build cache (tiles.ts). Where a country has measured its own ground better than
// those tiles know it, the finer zooms take that instead: Switzerland (swissGround.ts), which has 30 m from
// space there, with the roofs and the bridges in it. The players' devices never get these tiles.
// Moved here from the simulator's old tools/maps (see git history).
import { swissGround } from './swissGround.ts';
import { tile, TILE } from './tiles.ts';

/** The sources row these heights come from. */
export const TERRAIN_SOURCE = 'world-terrain-tiles-aws';
const TERRARIUM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
/** The finest zoom the tiles have. */
export const MAX_ZOOM = 15;
/** From this zoom on (40 m between a tile's heights) a country's own ground is used. */
const OWN_ZOOM = 12;

const decoded = new Map<string, Promise<Buffer>>();
const terrarium = (z: number, x: number, y: number) => {
  const key = `${z}/${x}/${y}`;
  let data = decoded.get(key);
  if (!data) {
    data = tile('terrarium', TERRARIUM, z, x, y);
    decoded.set(key, data);
    if (decoded.size > 512) decoded.delete(decoded.keys().next().value!); // the oldest: memory stays bounded
  }
  return data;
};

/** Height above sea level (m) at a Web Mercator pixel of zoom z, between the tiles' pixels. */
export async function elevation(z: number, px: number, py: number) {
  const n = TILE * 2 ** z;
  if (z >= OWN_ZOOM) {
    const own = await swissGround(Math.atan(Math.sinh(Math.PI * (1 - 2 * py / n))) * 180 / Math.PI, px / n * 360 - 180);
    if (own !== undefined) return own;
  }
  const x0 = Math.floor(px - 0.5), y0 = Math.min(n - 2, Math.max(0, Math.floor(py - 0.5)));
  const tx = px - 0.5 - x0, ty = Math.min(1, Math.max(0, py - 0.5 - y0));
  const at = async (x: number, y: number) => {
    x = ((x % n) + n) % n; // across the antimeridian
    const data = await terrarium(z, Math.floor(x / TILE), Math.floor(y / TILE));
    const i = ((y % TILE) * TILE + (x % TILE)) * 3;
    return data[i] * 256 + data[i + 1] + data[i + 2] / 256 - 32768;
  };
  const [a, b, c, d] = await Promise.all([at(x0, y0), at(x0 + 1, y0), at(x0, y0 + 1), at(x0 + 1, y0 + 1)]);
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}
