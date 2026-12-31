// The colour of lawns in the aerial photo. Many cities' photos are taken in early spring, before the trees have
// leaves: their lawns are pale and brown, and the game puts trees in leaf on them. So where the map has a lawn (a
// park, a garden, mown grass, a churchyard) the photo turns to the green of one in summer. It keeps its own light and
// dark, and most of what sets a spot apart: the paths, worn earth and beds stay.
//
// - What is not lawn stays: what the map has on it (paths, streets, paving, water, buildings, playgrounds, small
//   pitches, which are courts) and what the photo shows to be something else: brighter than the lawn round it, blue or red.
// - The edge is soft and a little uneven, so that the map's straight lines do not show.
// - A lawn that is green in its photo stays as it is, and so does pale, bare ground, as in a desert's parks.
// - None on an airfield, nor on meadows, marshes, golf courses and farmland: the photo knows those better.
//
// The colour of the lawn round a place is worked out once per z14 tile and read by every zoom, so no edge shows.
import { decodeLayers, decodeMvtGeometryRings, fetchCachedOpenFreeMapPbf } from './openFreeMapBuildings.ts';
import { kept } from './kept.ts';
import { coloursRound, distance, fill, noise, SIDE, smooth, SQUARE, stroke, type Ring, type Window } from './photoMask.ts';
import { tileBounds, type TileKey } from './simCore.ts';
import { TILE } from './tiles.ts';
import { ROAD_HALF_M } from './treeClearings.ts';

const HOME = 14;
/** Raise it when the rules here change: the photo tiles with lawns are made again, and no others. */
const VERSION = 1;
/** What a tile's photo says when it has lawns. */
export const LAWN_NOTE = ` lawns ${VERSION}`;

/** The map's kinds of land cover that are mown. */
const MOWN = ['park', 'garden', 'grass', 'village_green', 'recreation_ground'];
/** A pitch smaller than this is a court, hard ground, m2. */
const COURT = 1500;
/** Half of what a path is wide at least, m, and how far from its middle bright ground is still the path. */
const PATH = 1.3, BESIDE = 4.5;
/** The lawn's edge is soft over this, m, and wanders so far in and out. */
const SOFT = 1.6, WANDER = 1.4;
/** A lawn's light in summer, as a share of the pale one's, from and to: photos differ. */
const LIT = 0.74, DARKEST = 82, LIGHTEST = 114;
/** How its red, green and blue differ from its light, as shares of that; and how much of it a lawn as light as can be has: that one is paler. */
const GREEN = [0.045, 0.185, -0.23] as const, PALER = 0.62;
/** How much of the light and dark stays (a power), and how much of how a spot's colour differs from the lawn's. */
const LIGHT = 0.75, OWN = 0.7;
/** Ground this many times as bright as the lawn round it is none, from and wholly. */
const BRIGHT = [1.25, 1.45] as const;
/** Beside a path's middle, ground as bright as this is the path too where it is grey (red less blue, as a share of its light) or brick (red less green). */
const PAVED = [0.88, 1] as const, GREY = [0.07, 0.13] as const, BRICK = [0.08, 0.14] as const;
/** How much greener than red a lawn is, as a share of its light: one of so much turns wholly, and of so much not at all. */
const GREENER = [0.07, 0.16] as const;
/** Redder than green by this, from and wholly: earth, brick. A dry playing field is tan itself, so it is measured from the lawn's own colour
 *  close by, up to TAN: else the photo's compression, which keeps colour in blocks, leaves the field in squares of green and tan. */
const RED = [14, 26] as const, TAN = 16;
/** The mean light of ground too pale for a lawn, from and wholly. */
const PALE = [155, 180] as const;

type RawPhoto = (z: number, x: number, y: number) => Promise<Buffer | undefined>;
/** What the map has on a z14 tile, in 0..1 of it, y from the north. */
export interface LawnMap {
  metres: number;
  lawns: readonly (readonly Ring[])[];
  /** What lies on them and is none. */
  other: readonly (readonly Ring[])[];
  paths: readonly { points: Ring; half: number }[];
}
export type LawnMaps = (home: TileKey) => Promise<LawnMap | undefined>;

const area = (ring: Ring) => { let sum = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) sum += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]; return Math.abs(sum) / 2; };

/** The map's lawns and what lies on them; none where there is no lawn. */
export async function lawnMap(home: TileKey): Promise<LawnMap | undefined> {
  const pbf = await fetchCachedOpenFreeMapPbf(home);
  if (!pbf) return undefined;
  const layers = decodeLayers(pbf, ['landcover', 'landuse', 'transportation', 'water', 'building', 'aeroway']);
  const { west, east, south, north } = tileBounds(home), metres = (east - west) * 111320 * Math.cos((south + north) / 2 * Math.PI / 180);
  const shapes = (name: string, wanted: (tags: ReadonlyMap<string, unknown>, rings: Ring[]) => boolean = () => true) => {
    const layer = layers.get(name);
    return (layer?.features ?? []).filter((f) => f.type === 3)
      .map((f) => ({ f, rings: decodeMvtGeometryRings(f.geom).map((r): Ring => r.map(([x, y]) => [x / layer!.extent, y / layer!.extent] as const)) }))
      .filter(({ f, rings }) => wanted(f.tags, rings)).map(({ rings }) => rings);
  };
  const lawns = [
    ...shapes('landcover', (tags) => MOWN.includes(String(tags.get('subclass')))),
    ...shapes('landuse', (tags) => tags.get('class') === 'cemetery'),
  ];
  if (!lawns.length) return undefined;
  const roads = layers.get('transportation'), paths = (roads?.features ?? []).flatMap((f) => {
    const kind = String(f.tags.get('class'));
    if (f.type !== 2 || f.tags.get('brunnel') === 'tunnel' || kind === 'transit' || kind === 'ferry') return [];
    // Half a metre less than what trees keep clear of.
    const half = (kind in ROAD_HALF_M ? ROAD_HALF_M[kind].paved - 0.5 : PATH) / metres;
    return decodeMvtGeometryRings(f.geom).map((r) => ({ points: r.map(([x, y]) => [x / roads!.extent, y / roads!.extent] as const), half }));
  });
  return {
    metres, lawns, paths,
    other: [
      ...shapes('transportation'), ...shapes('water'), ...shapes('building'), ...shapes('aeroway'),
      ...shapes('landcover', (tags) => ['sand', 'rock', 'wetland'].includes(String(tags.get('class'))) || tags.get('subclass') === 'golf_course'),
      ...shapes('landuse', (tags, rings) => tags.get('class') === 'playground' || (tags.get('class') === 'pitch' && area(rings[0] ?? []) * metres * metres < COURT)),
    ],
  };
}
const world = kept(128, lawnMap);

/** Whether a photo tile (z12 or finer) is one that the lawns change. */
export async function hasLawns({ z, x, y }: TileKey, maps: LawnMaps = world): Promise<boolean> {
  const n = 2 ** Math.abs(HOME - z);
  if (z < HOME) {
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (await maps({ z: HOME, x: x * n + i, y: y * n + j })) return true;
    return false;
  }
  const home = { z: HOME, x: Math.floor(x / n), y: Math.floor(y / n) }, map = await maps(home), u = x / n - home.x, v = y / n - home.y;
  return !!map?.lawns.some((rings) => rings.some((r) => {
    const xs = r.map((p) => p[0]), ys = r.map((p) => p[1]);
    return Math.max(...xs) > u && Math.min(...xs) < u + 1 / n && Math.max(...ys) > v && Math.min(...ys) < v + 1 / n;
  }));
}

/** The cells of a window that are lawn, and those of a path's middle, rows from the south. */
function cellsOf(map: LawnMap, w: Window) {
  const lawn = new Uint8Array(w.n * w.n), other = new Uint8Array(w.n * w.n), path = new Uint8Array(w.n * w.n);
  for (const rings of map.lawns) fill(lawn, w, rings);
  if (!lawn.includes(1)) return undefined;
  for (const rings of map.other) fill(other, w, rings);
  for (const { points, half } of map.paths) stroke(path, w, points, half);
  for (let i = 0; i < lawn.length; i++) if (other[i] || path[i]) lawn[i] = 0;
  return { lawn, path };
}

/** The lawns' own colour for each square of a tile and how much there is of it (photoMask.ts), from the photo one zoom finer. */
async function sums(photo: RawPhoto, maps: LawnMaps, home: TileKey): Promise<Float32Array> {
  const out = new Float32Array(SIDE * SIDE * 4), map = await maps(home);
  if (!map) return out;
  const n = TILE * 2, cells = cellsOf(map, { n, x: 0, y: 0, cells: n });
  if (!cells) return out;
  const parts = await Promise.all([0, 1, 2, 3].map((k) => photo(HOME + 1, home.x * 2 + k % 2, home.y * 2 + (k >> 1)))), size = SQUARE * 2;
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    const found: [number, number, number, number][] = [];
    for (let j = y * size; j < (y + 1) * size; j++) for (let i = x * size; i < (x + 1) * size; i++) {
      if (!cells.lawn[(n - 1 - j) * n + i]) continue;
      const part = parts[(j >= TILE ? 2 : 0) + (i >= TILE ? 1 : 0)], at = (j % TILE * TILE + i % TILE) * 3;
      if (part) found.push([part[at], part[at + 1], part[at + 2], part[at] + part[at + 1] + part[at + 2]]);
    }
    // Not its trees' shadows, nor what is bright on it.
    const middle = found.map((p) => p[3]).sort((a, b) => a - b)[found.length >> 1], to = (y * SIDE + x) * 4;
    for (const p of found) if (p[3] > middle * 0.75 && p[3] < middle * 1.2) {
      for (let k = 0; k < 3; k++) out[to + k] += p[k] / 4;
      out[to + 3] += 1 / 4;
    }
  }
  return out;
}

/** An uneven value, 0..1, that changes over some cells: size of them. */
function drift(x: number, y: number, size: number) {
  const i = Math.floor(x / size), j = Math.floor(y / size), a = smooth(0, 1, x / size - i), b = smooth(0, 1, y / size - j);
  return (noise(i, j) * (1 - a) + noise(i + 1, j) * a) * (1 - b) + (noise(i, j + 1) * (1 - a) + noise(i + 1, j + 1) * a) * b;
}

/** Turns the lawns of one 256 x 256 RGB part of the photo (a tile of zoom z, 13 or finer) green, in place. photo: before it is cleaned. */
export function lawnPainter(photo: RawPhoto, maps: LawnMaps = world) {
  const summed = kept(256, (home) => sums(photo, maps, home)), colours = kept(64, (home) => coloursRound(home, summed)), close = kept(64, (home) => coloursRound(home, summed, false));

  async function part(rgb: Buffer, z: number, x: number, y: number, home: TileKey, px: number, py: number, size: number) {
    const map = await maps(home);
    if (!map) return;
    const cells = TILE * 2 ** (z - HOME), cell = map.metres / cells, edge = Math.ceil((BESIDE + PATH) / cell) + 1, n = size + 2 * edge;
    const x0 = z >= HOME ? (x * TILE) / cells - home.x : 0, y0 = z >= HOME ? (y * TILE) / cells - home.y : 0;
    const on = cellsOf(map, { n, x: x0 - edge / cells, y: y0 - edge / cells, cells });
    if (!on) return;
    const inside = distance(on.lawn, n, true), beside = distance(on.path, n), mean = await colours(home), tint = await close(home), wide = Math.max(1, 3 / cell);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const at = (n - 1 - edge - j) * n + edge + i;
      if (!on.lawn[at]) continue;
      const u = x0 + (i + 0.5) / cells, v = y0 + (j + 0.5) / cells, to = ((py + j) * TILE + px + i) * 3;
      const own = [mean(u, v, 0), mean(u, v, 1), mean(u, v, 2)], light = (own[0] + own[1] + own[2]) / 3;
      const [r, g, b] = [rgb[to], rgb[to + 1], rgb[to + 2]], here = Math.max(1, (r + g + b) / 3), times = here / Math.max(1, light);
      const tan = Math.min(TAN, Math.max(0, tint(u, v, 0) - tint(u, v, 1) - 4));
      const wander = (drift(x * TILE + px + i, y * TILE + py + j, wide) - 0.5) * 2 * WANDER;
      const near = 1 - smooth(BESIDE - 1.5, BESIDE, beside[at] * cell);
      const share = smooth(0, SOFT, (inside[at] - 0.5) * cell + wander)
        * (1 - near * smooth(...PAVED, times) * Math.max(1 - smooth(...GREY, (r - b) / here), smooth(...BRICK, (r - g) / here))) * (1 - smooth(...BRIGHT, times))
        * (1 - smooth(...RED, r - g - tan)) * (1 - smooth(4, 14, b - g))
        * (1 - smooth(...GREENER, (own[1] - own[0]) / Math.max(1, light))) * (1 - smooth(...PALE, light));
      if (share <= 0) continue;
      const summer = Math.min(LIGHTEST, Math.max(DARKEST, light * LIT)), lit = summer * Math.min(1.5, Math.max(0.35, times)) ** LIGHT;
      const strong = 1 - (1 - PALER) * smooth(DARKEST, LIGHTEST, summer);
      for (let k = 0; k < 3; k++) {
        const colour = (1 + GREEN[k] * strong) * lit + (rgb[to + k] - own[k] - (here - light)) * OWN;
        rgb[to + k] = Math.min(255, Math.max(0, Math.round(rgb[to + k] * (1 - share) + colour * share)));
      }
    }
  }
  return async (rgb: Buffer, z: number, x: number, y: number) => {
    if (z >= HOME) return part(rgb, z, x, y, { z: HOME, x: x >> (z - HOME), y: y >> (z - HOME) }, 0, 0, TILE);
    const many = 2 ** (HOME - z), size = TILE / many;
    for (let j = 0; j < many; j++) for (let i = 0; i < many; i++) await part(rgb, z, x, y, { z: HOME, x: x * many + i, y: y * many + j }, i * size, j * size, size);
  };
}
