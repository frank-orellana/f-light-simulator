// The ground between houses and under trees in the aerial photo. In a photo of early spring both are pale and pink-grey, and
// the game puts trees in leaf on them: a suburb stands on sand. So yards turn to grass, in patches, and the ground
// of a wood to litter and undergrowth, whose colours suit summer and autumn alike, as the same tiles serve both.
//
// - Only where the photo is one of early spring. Its own trees tell: where the land cover has trees (ESA WorldCover) and the
//   photo shows them neither green nor sandy, they have no leaves. One of summer, a desert and dry hills stay as they are.
// - A yard is what is close to a house, by the map's buildings: few towns have all their residential areas on the map. Its edge
//   is soft and wanders, so no straight line of the map shows. Worn earth, beds and drives stay: what has the colour of the streets round it is
//   paving, and what is bright, blue, red or green already is no dead grass.
// - Under trees a yard is darker, and a wood is brown where it is dry and mossy where it is not.
// - Marsh, fields, beaches, golf courses, pitches, airfields and works keep their photo; lawns have rules of their own (photoLawns.ts).
//
// All of it is worked out for the z14 tile, or keyed to a place in the world: the same at every zoom, no edge between tiles.
import { EsaWorldCoverSampler } from './esaWorldCover.ts';
import { decodeLayers, fetchCachedOpenFreeMapPbf } from './openFreeMapBuildings.ts';
import { kept } from './kept.ts';
import { byHome, coloursRound, distance, fill, groundColours, mapLines, mapShapes, metresOf, patch, pattern, smooth, stroke, UNITS, type MapLine, type RawPhoto, type Ring } from './photoMask.ts';
import { tileBounds, type TileKey } from './simCore.ts';
import { TILE } from './tiles.ts';
import { ROAD_HALF_M } from './treeClearings.ts';

const HOME = 14;
/** Raise it when the rules here change: the photo tiles with yards or woods of early spring are made again, and no others. */
const VERSION = 1;
/** What a tile's photo says when it has any. */
export const YARD_NOTE = ` yards ${VERSION}`;

/** A house's ground, m2, from and to: a shed has no yard, and a hall has a car park. */
const HOUSE = [40, 500] as const;
/** A yard reaches so far from a house, m, from and to; and how far that wanders. */
const REACH = [22, 42] as const, WANDER = 14;
/** Houses and trees are kept in so many cells a side of the home tile (some 7 m), and so many past its edge. */
const CELLS = 256, PAST = 16;
/** A tree without leaves: less green than this (green less red, a share of its light; salt marsh that the land cover takes for trees is near it), and less sandy (red less blue; junipers on dry ground are more). And its light: conifers on a dry plateau are darker, and snow is brighter. */
const LEAFLESS = 0.01, SANDY = 0.13, BARE_LIGHT = [90, 155] as const;
/** The share of a place's trees without leaves that makes its photo one of early spring, from and wholly, and how many pixels of trees tell. */
const SPRING = [0.35, 0.43] as const, TELLING = [300, 1500] as const;
/** The edges of what the map has are soft over this, m: of streets and houses, and of fields, marsh and works. */
const SOFT = 1.6, BORDER = 8;
/** Half a path's width, m, and how much greener than red, a share of its light, is a tree over it, from and wholly. */
const PATH = 1.3, CROWN = [0, 0.05] as const;
/** How a yard differs from a street at least: redder than blue, greener than red, darker, all as shares of the light. */
const UNLIKE = [0.05, 0.03, 0.05] as const;
/** How far from the street's colour towards the yard's ground is a yard, from and wholly. */
const PAVED = [0.15, 0.75] as const;
/** What is so dark, a share of the ground round it, from and wholly, is a shadow or an evergreen: blue by the sky, and no paving or roof. In a yard, and under trees. */
const SHADOW = [0.62, 0.44] as const, GLOOM = [0.95, 0.7] as const;
/** Ground so many times as bright as that round it is none; that of a wood has pale trunks. */
const BRIGHT = [1.3, 1.6] as const, TRUNKS = [1.45, 1.9] as const;
/** Greener than red by so much, a share of its light, it is green already, but for an evergreen (dark, or in a wood), whose green is little more than its blue; redder by so much, it is brick or earth; bluer than green, a roof or a pool; and the mean light of sand. */
const GREENER = [0.06, 0.15] as const, SPRUCE = [0.14, 0.26] as const, RED = [0.14, 0.24] as const, BLUE = [0.07, 0.15] as const, PALE = [182, 205] as const;
/** The patterns' sizes, how each is turned, and how much it counts (photoMask.ts). */
const PATCHES = [[53, 1.12, 0.3], [17, 0.41, 0.4], [5.9, 2.04, 0.45], [2.3, 0.73, 0.3]] as const;
/** How much the photo and the pattern count for how lush a spot is, and from where to where it is. */
const PHOTO = 0.4, PATTERN = 1, LUSHER = [-0.8, 0.45] as const;
/** Red, green and blue from the light, as shares of that: of a yard where it is dry and lush, and of a wood's litter and its moss. */
const DRY = [0.075, 0.1, -0.175] as const, LUSH = [0.025, 0.17, -0.195] as const, LITTER = [0.13, 0.035, -0.165] as const, MOSS = [0.045, 0.115, -0.16] as const;
/** The light in summer as a share of the pale ground's, and from and to: of a yard, and of a wood's ground. */
const YARD_LIT = 0.74, YARD_LIGHT = [76, 112] as const, WOOD_LIT = 0.66, WOOD_LIGHT = [62, 92] as const;
/** How much of the light and dark stays (a power), and of how a spot's colour differs. */
const LIGHT = 0.8, OWN = 0.5;
/** How much of a yard under trees is as a wood's ground. */
const SHADED = 0.55;

/** What the map and the land cover have on a z14 tile, in 0..1 of it, y from the north. */
export interface YardMap {
  metres: number;
  houses: readonly Ring[];
  /** What is neither yard nor wood, and what has no yards but may have woods. */
  built: readonly (readonly Ring[])[]; open: readonly (readonly Ring[])[];
  streets: readonly MapLine[]; paths: readonly MapLine[];
  /** Whether trees stand there. */
  tree(x: number, y: number): boolean;
}
export type YardMaps = (home: TileKey) => Promise<YardMap | undefined>;

const area = (ring: Ring) => { let sum = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) sum += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]; return Math.abs(sum) / 2; };
const cover = new EsaWorldCoverSampler(), TREES = 10;

export async function yardMap(home: TileKey): Promise<YardMap | undefined> {
  const pbf = await fetchCachedOpenFreeMapPbf(home);
  if (!pbf) return undefined;
  const layers = decodeLayers(pbf, ['landcover', 'landuse', 'transportation', 'water', 'building', 'aeroway']), metres = metresOf(home), b = tileBounds(home);
  await cover.preloadBBox(b.south, b.west, b.north, b.east);
  const shapes = (name: string, ...kinds: string[]) => mapShapes(layers, name, (tags) => !kinds.length || kinds.includes(String(tags.get('class'))) || kinds.includes(String(tags.get('subclass'))));
  const half = (tags: ReadonlyMap<string, unknown>) => (tags.get('brunnel') === 'tunnel' || ['transit', 'ferry'].includes(String(tags.get('class'))) ? 0 : ROAD_HALF_M[String(tags.get('class'))]?.paved ?? 0);
  const buildings = shapes('building');
  return {
    metres,
    houses: buildings.flat().filter((r) => { const m2 = area(r) * metres * metres; return m2 > HOUSE[0] && m2 < HOUSE[1]; }),
    streets: mapLines(layers, 'transportation', (tags) => (half(tags) ? (half(tags) - 0.5) / metres : 0)),
    paths: mapLines(layers, 'transportation', (tags) => (half(tags) || tags.get('brunnel') === 'tunnel' || ['transit', 'ferry'].includes(String(tags.get('class'))) ? 0 : PATH / metres)),
    built: [
      ...buildings, ...shapes('transportation'), ...shapes('water'), ...shapes('aeroway', 'runway', 'taxiway', 'apron', 'helipad'),
      ...shapes('landcover', 'sand'), ...shapes('landuse', 'pitch', 'playground', 'track', 'stadium'),
    ],
    open: [
      ...shapes('aeroway', 'aerodrome'), ...shapes('landcover', 'rock', 'wetland', 'farmland', 'ice', 'golf_course', 'meadow'),
      ...shapes('landuse', 'industrial', 'quarry', 'railway', 'commercial', 'retail', 'military'),
    ],
    tree: (x, y) => cover.sample(b.north + (b.south - b.north) * y, b.west + (b.east - b.west) * x) === TREES,
  };
}
const world = kept(128, yardMap);

/** How near houses a place is (m from one), and how much wood there is, 0..1. */
type Read = (u: number, v: number) => { house: number; wood: number };
const light = (r: number, g: number, b: number) => Math.max(1, (r + g + b) / 3);

export interface YardPainter {
  /** Turns one 256 x 256 RGB part of the photo (a tile of zoom z, 13 or finer), in place. */
  paint(rgb: Buffer, z: number, x: number, y: number): Promise<void>;
  /** Whether a photo tile (z12 or finer) is one that it changes. */
  has(tile: TileKey): Promise<boolean>;
}
/** photo: before it is cleaned, the same everywhere. */
export function yardPainter(photo: RawPhoto, maps: YardMaps = world): YardPainter {
  /** A home tile's houses and trees in its cells, rows from the north, and what the photo's trees say: how many have no leaves, and how many there are. */
  const cellsOf = kept(256, async (home) => {
    const map = await maps(home), house = new Uint8Array(CELLS * CELLS), tree = new Uint8Array(CELLS * CELLS), votes = [0, 0];
    if (!map) return { house, tree, votes };
    for (const ring of map.houses) {
      const x = ring.reduce((s, p) => s + p[0], 0) / ring.length, y = ring.reduce((s, p) => s + p[1], 0) / ring.length, i = Math.floor(x * CELLS), j = Math.floor(y * CELLS);
      if (i >= 0 && j >= 0 && i < CELLS && j < CELLS) house[j * CELLS + i] = 1;
    }
    for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) if (map.tree((i + 0.5) / CELLS, (j + 0.5) / CELLS)) tree[j * CELLS + i] = 1;
    const rgb = tree.includes(1) ? await photo(HOME, home.x, home.y) : undefined;
    if (rgb) for (let at = 0; at < tree.length; at++) {
      const [r, g, b] = [rgb[at * 3], rgb[at * 3 + 1], rgb[at * 3 + 2]], l = light(r, g, b);
      if (!tree[at] || r + g + b < 6) continue;
      votes[1]++;
      if ((g - r) / l < LEAFLESS && (r - b) / l < SANDY && l > BARE_LIGHT[0] && l < BARE_LIGHT[1]) votes[0]++;
    }
    return { house, tree, votes };
  });
  const round = (home: TileKey) => Promise.all(Array.from({ length: 9 }, (_, k) => cellsOf({ z: HOME, x: home.x + k % 3 - 1, y: home.y + Math.floor(k / 3) - 1 })));

  /** How far the photo is one of early spring: at the tile's corners, each from the four tiles that meet there, so that it is the same on both sides of an edge. */
  const spring = kept(256, async (home) => {
    const nine = await round(home);
    return [0, 1, 2, 3].map((c) => {
      const four = [0, 1, 3, 4].map((k) => nine[k + c % 2 + (c >> 1) * 3].votes), bare = four.reduce((s, v) => s + v[0], 0), all = four.reduce((s, v) => s + v[1], 0);
      return smooth(...SPRING, bare / Math.max(1, all)) * smooth(...TELLING, all);
    });
  });
  const read = kept(64, async (home): Promise<Read> => {
    const nine = await round(home), n = CELLS + 2 * PAST, house = new Uint8Array(n * n), metres = metresOf(home);
    let wood = new Float32Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = x - PAST + CELLS, j = y - PAST + CELLS, one = nine[Math.floor(j / CELLS) * 3 + Math.floor(i / CELLS)], at = (j % CELLS) * CELLS + i % CELLS;
      house[y * n + x] = one.house[at]; wood[y * n + x] = one.tree[at];
    }
    // The land cover's squares of 10 m, evened out.
    for (const step of [1, n, 1, n]) {
      const next = wood.slice();
      for (let at = n; at < n * n - n; at++) next[at] = (wood[at - step] + 2 * wood[at] + wood[at + step]) / 4;
      wood = next;
    }
    const far = distance(house, n);
    const between = (of: Float32Array, x: number, y: number) => { const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, at = j * n + i; return (of[at] * (1 - a) + of[at + 1] * a) * (1 - b) + (of[at + n] * (1 - a) + of[at + n + 1] * a) * b; };
    return (u, v) => { const x = u * CELLS + PAST - 0.5, y = v * CELLS + PAST - 0.5; return { house: between(far, x, y) * metres / CELLS, wood: between(wood, x, y) }; };
  });

  /** The mean colours round a place, each for itself: of the ground by houses, of woods and of streets. */
  const sums = (kind: 'yard' | 'wood' | 'street') => kept(128, async (home) => {
    const map = await maps(home), n = TILE * 2, w = { n, x: 0, y: 0, cells: n }, on = new Uint8Array(n * n);
    if (!map) return groundColours(async () => undefined, home, on);
    for (const { points, half } of map.streets) stroke(on, w, points, half);
    if (kind === 'street') return groundColours(photo, home, on);
    for (const { points, half } of map.paths) stroke(on, w, points, half);
    for (const rings of map.built) fill(on, w, rings);
    if (kind === 'yard') for (const rings of map.open) fill(on, w, rings);
    const at = await read(home);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const c = (n - 1 - j) * n + i;
      if (on[c]) { on[c] = 0; continue; }
      const { house, wood } = at((i + 0.5) / n, (j + 0.5) / n);
      on[c] = (kind === 'wood' ? wood > 0.7 : house < REACH[0] && wood < 0.5) ? 1 : 0;
    }
    return groundColours(photo, home, on);
  });
  const [yards, woods, streets] = (['yard', 'wood', 'street'] as const).map((kind) => { const of = sums(kind); return kept(48, (home) => coloursRound(home, of)); });

  async function part(rgb: Buffer, z: number, x: number, y: number, home: TileKey, px: number, py: number, size: number) {
    const map = await maps(home), corners = map && await spring(home);
    if (!map || !corners!.some((c) => c > 0)) return;
    const cells = TILE * 2 ** (z - HOME), cell = map.metres / cells, edge = Math.ceil(BORDER * 1.5 / cell) + 1, n = size + 2 * edge;
    const x0 = z >= HOME ? (x * TILE) / cells - home.x : 0, y0 = z >= HOME ? (y * TILE) / cells - home.y : 0, w = { n, x: x0 - edge / cells, y: y0 - edge / cells, cells };
    const off = new Uint8Array(n * n), open = new Uint8Array(n * n), trail = new Uint8Array(n * n);
    for (const rings of map.built) fill(off, w, rings);
    for (const rings of map.open) fill(open, w, rings);
    for (const { points, half } of map.streets) stroke(off, w, points, half);
    for (const { points, half } of map.paths) stroke(trail, w, points, half);
    // A pixel wider than a path shows mostly what is beside it.
    const trod = Math.min(1, 2 * PATH / cell), by = distance(trail, n);
    const beside = distance(off, n), past = distance(open, n), at14 = await read(home), [yard, wood, street] = [await yards(home), await woods(home), await streets(home)];
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const at = (n - 1 - edge - j) * n + edge + i;
      if (off[at]) continue;
      const u = x0 + (i + 0.5) / cells, v = y0 + (j + 0.5) / cells, to = ((py + j) * TILE + px + i) * 3;
      const season = (corners![0] * (1 - u) + corners![1] * u) * (1 - v) + (corners![2] * (1 - u) + corners![3] * u) * v;
      const near = at14(u, v);
      if (season <= 0 || (near.house > REACH[1] + WANDER && near.wood <= 0)) continue;
      const [r, g, b] = [rgb[to], rgb[to + 1], rgb[to + 2]], here = light(r, g, b), X = (home.x + u) * UNITS, Y = (home.y + v) * UNITS;
      const uneven = pattern(X, Y, UNITS / cells, PATCHES), ragged = patch(X, Y, 3.7, 0.6);
      const trees = smooth(0.3, 0.7, near.wood + uneven * 0.28), close = (1 - smooth(...REACH, near.house + patch(X, Y, 29, 0.3) * WANDER)) * smooth(0, BORDER, past[at] * cell + ragged * 2);
      const all = season * smooth(0, SOFT, (beside[at] - 0.5) * cell + ragged * 0.5);
      if (all <= 0 || (close <= 0 && trees <= 0)) continue;
      // A path, but for the crowns over it.
      const path = trod * (1 - smooth(0, SOFT, (by[at] - 0.5) * cell + ragged * 0.5)) * (1 - smooth(...CROWN, (g - r) / here));

      const own = [0, 1, 2].map((k) => yard(u, v, k) * (1 - trees) + wood(u, v, k) * trees), mean = light(own[0], own[1], own[2]), times = here / mean;
      const dark = 1 - (1 - trees) * smooth(SHADOW[1], SHADOW[0], times) - trees * smooth(GLOOM[1], GLOOM[0], times);
      const evergreen = Math.max(dark, trees);
      // How far it is from the street's colour towards the yard's.
      const s = [street(u, v, 0), street(u, v, 1), street(u, v, 2)], road = light(s[0], s[1], s[2]), o = [yard(u, v, 0), yard(u, v, 1), yard(u, v, 2)], lawn = light(o[0], o[1], o[2]);
      const like = [(s[0] - s[2]) / road, (s[1] - s[0]) / road, 1];
      const d = road > 1 ? [(o[0] - o[2]) / lawn - like[0] + UNLIKE[0], (o[1] - o[0]) / lawn - like[1] + UNLIKE[1], (1 - lawn / road) * 0.3 + UNLIKE[2] * 0.3] : [...UNLIKE];
      const t = (((r - b) / here - like[0]) * d[0] + ((g - r) / here - like[1]) * d[1] + (1 - here / Math.max(1, road)) * 0.3 * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2);
      const earth = Math.max(dark, smooth(...PAVED, road > 1 ? t : 1)), ground = close * earth * (1 - smooth(...BRIGHT, times)), under = trees * (1 - smooth(...TRUNKS, times)) * (1 - close * (1 - Math.max(earth, smooth(...PAVED, t + 0.5))));
      const share = all * (1 - path) * (1 - smooth(...GREENER, (g - r) / here) * (1 - evergreen * (1 - smooth(...SPRUCE, (g - b) / here)))) * (1 - (1 - evergreen) * smooth(...BLUE, (b - g) / here)) * (1 - (1 - ground) * (1 - under)) * (1 - smooth(...RED, (r - g) / here)) * (1 - smooth(...PALE, mean));
      if (share <= 0) continue;
      const shade = trees * (1 - close * (1 - SHADED)), lush = smooth(...LUSHER, uneven * PATTERN + Math.min(1, Math.max(-1, (1 - times) / 0.2 + (g - r - own[1] + own[0]) / 12)) * PHOTO);
      const lit = (Math.min(YARD_LIGHT[1], Math.max(YARD_LIGHT[0], mean * YARD_LIT)) * (1 - shade) + Math.min(WOOD_LIGHT[1], Math.max(WOOD_LIGHT[0], mean * WOOD_LIT)) * shade) * (1.1 - 0.16 * lush) * Math.min(1.6, Math.max(0.3, times)) ** LIGHT;
      for (let k = 0; k < 3; k++) {
        const grass = DRY[k] + (LUSH[k] - DRY[k]) * lush, floor = LITTER[k] + (MOSS[k] - LITTER[k]) * lush;
        const colour = (1 + grass * (1 - shade) + floor * shade) * lit + (rgb[to + k] - own[k] * times) * OWN;
        rgb[to + k] = Math.min(255, Math.max(0, Math.round(rgb[to + k] * (1 - share) + colour * share)));
      }
    }
  }

  async function has({ z, x, y }: TileKey): Promise<boolean> {
    const n = 2 ** Math.abs(HOME - z), many = z < HOME ? n : 1, side = z < HOME ? 1 : 1 / n;
    for (let j = 0; j < many; j++) for (let i = 0; i < many; i++) {
      const home = z < HOME ? { z: HOME, x: x * n + i, y: y * n + j } : { z: HOME, x: Math.floor(x / n), y: Math.floor(y / n) };
      if (!await maps(home) || !(await spring(home)).some((c) => c > 0)) continue;
      const at = await read(home), u = z < HOME ? 0 : x / n - home.x, v = z < HOME ? 0 : y / n - home.y, steps = Math.max(4, Math.ceil(CELLS * side));
      for (let b = 0; b <= steps; b++) for (let a = 0; a <= steps; a++) { const near = at(u + a / steps * side, v + b / steps * side); if (near.house < REACH[1] || near.wood > 0.2) return true; }
    }
    return false;
  }
  return { paint: byHome(HOME, part), has };
}
