// A city's buildings as tiles of core cityModels.ts, whatever they are read from: a city's own model
// (bostonModels.ts, washingtonModels.ts: each a CityReader) and the airports measured from laser
// scans (scans/, scanBuildings.ts), which every city's tiles hold where they lie. A layer apart from
// the OpenStreetMap buildings (ODbL): nothing of those may come in here.
import { MeshoptSimplifier } from 'meshoptimizer';
import {
  COVER, covered, emptyCover, encodeCityTile, geoToLocal, setCover, tileBounds, tileOf, type CityBuilding, type GeoPoint, type TileKey,
} from './simCore.ts';
import { bySize, type Colours, type Look } from './cityWalls.ts';
import { scannedBuildings, scanPlans, solidOf, type ScannedBuilding } from './scanned.ts';
import { facesOf, type Solid } from './solid.ts';
import { mercatorPixel, TILE } from './tiles.ts';
import { compositeSubTile, type WorldImagerySource } from './worldImagery.ts';

export const numberOf = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const within = (ring: [number, number][], [x, z]: readonly [number, number]) => {
  let is = false;
  ring.forEach(([a, b], i) => { const [c, d] = ring[(i + 1) % ring.length]; if ((b > z) !== (d > z) && x < a + (c - a) * (z - b) / (d - b)) is = !is; });
  return is;
};
/** From the least of them to the most, and a hair more. */
const span = (of: number[]) => [Math.min(...of) - 1e-3, Math.max(...of) + 1e-3] as const;
const ROAD = [112, 112, 114] as const;

/** One building of a city's model, or one part of a bridge. */
export interface CityPart {
  solid: Solid;
  /** What its corners are counted from, on the ground. */
  centre: GeoPoint;
  /** The same each time: its colours are chosen by it. */
  lot: number;
  look: (tall: number, area: number, lot: number) => Look;
  /** Its heights are from the sea, and its underside shows. */
  bridge?: boolean;
  /** How high above the sea its height 0 is in the city's model, m, where that says so (seaHeights.ts). */
  zero?: number;
  /** How far the shape for far away may be from its own, m. */
  error?: number;
  /** How far the one near by may be, m: for a model with more in it than shows. */
  fine?: number;
  /** How far down its walls go, m, on a slope. */
  foot?: number;
  /** All of it shows from as far as the largest of it does, on every graphics level, however low it is; but for what is `slight`. */
  whole?: boolean;
  /** Of a whole one: pieces no longer than this are small parts all the same, m. */
  slight?: number;
  /** Its shape for far away, made by hand. */
  far?: Solid;
  /** Where the open map has buildings that are none, as the stairs up to it: corners round it, m, from its centre. */
  clears?: [number, number][];
  /** Found in a scan by its shape alone: where one of our own bridges stands, it is that bridge's tower or pier. Of a bridge: found so itself. */
  loose?: boolean;
}
/** What a city's reader gives: the buildings that a tile of the world meets, those over its edge too. */
export type CityReader = (tile: TileKey) => AsyncIterable<CityPart>;

/**
 * A city's own buildings and the airports' scanned ones (scans/) as one tile.
 * photos: the aerial pictures that the roofs' colours are taken from, each where those before it have nothing.
 */
export async function bakeCityTile(tile: TileKey, parts: CityReader, photos: readonly WorldImagerySource[] = []): Promise<Uint8Array> {
  const buildings: CityBuilding[] = [], cover = emptyCover(), b = tileBounds(tile);
  const inTile = (lat: number, lon: number) => [(lon - b.west) / (b.east - b.west), (lat - b.south) / (b.north - b.south)] as const;
  await MeshoptSimplifier.ready;
  const colourAt = photos.length ? await photoOf(photos, tile) : undefined;
  /** Where each building that is in stands: the city has some twice. */
  const stood: { lat: number; lon: number; tall: number; area: number }[] = [];
  /** Heights from the ground, or a bridge's from the sea. */
  function add(solid: Solid, centre: GeoPoint, lot: number, look: CityPart['look'], { bridge = false, error = 2, fine, foot, whole, slight, far, clears = [] }: Pick<CityPart, 'bridge' | 'error' | 'fine' | 'foot' | 'whole' | 'slight' | 'far' | 'clears'> = {}) {
    const { points, faces, large, own } = facesOf(solid, { raised: bridge, error, fine, foot, whole, slight, far });
    if (!faces.length) return;
    /** Its triangles that face up by more than this, on the tile. */
    const from = (up: number) => solid.triangles.map((t) => t.map((i) => solid.points[i])).filter((t) => upward(t) > up).map((t) => t.map(([x, , z]) => {
      const at = localPlace(centre, x, z);
      return inTile(at.lat, at.lon);
    }));
    const spots = from(0.35);
    if (!bridge) for (const t of from(0.01)) fill(cover, t); // an obelisk's leaning sides too
    // Of a bridge only its towers: the open map has them as buildings.
    else for (const [x, y, z] of solid.points) if (y > 50) for (const p of [-6, 0, 6]) for (const q of [-6, 0, 6]) { const at = localPlace(centre, x + p, z + q); setCover(cover, ...inTile(at.lat, at.lon)); }
    const clear = clears.map(([x, z]) => { const at = localPlace(centre, x, z); return inTile(at.lat, at.lon); });
    for (let i = 1; i + 1 < clear.length; i++) fill(cover, [clear[0], clear[i], clear[i + 1]]);
    const home = tileOf(centre.lat, centre.lon, tile.z);
    if (home.x !== tile.x || home.y !== tile.y) return; // the tile next to it has it
    const tall = Math.max(...points.map((p) => p[1]));
    if (tall < 2 && !bridge && !whole) return;
    const xs = points.map((p) => p[0]), zs = points.map((p) => p[2]);
    const area = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...zs) - Math.min(...zs));
    if (!bridge) {
      // Its own middle: the parts of one building (a control tower) may be counted from one place.
      const { lat, lon } = localPlace(centre, (Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...zs) + Math.min(...zs)) / 2);
      const twin = stood.some((o) => Math.abs(o.tall - tall) < 1 && Math.abs(o.area / area - 1) < 0.1 && Math.hypot(...geoToLocal({ lat, lon, elevation: 0 }, o.lat, o.lon)) < 3);
      if (twin && !whole) return; // the parts of one made by hand may well be as large as each other
      stood.push({ lat, lon, tall, area });
    }
    const [u, v] = inTile(centre.lat, centre.lon), { roof, ...walls } = look(tall, area, lot);
    buildings.push({ u, v, tall: Math.max(0, tall), sea: bridge, ...walls, roof: roof ?? (colourAt && roofColour(spots, colourAt)) ?? (bridge ? ROAD : ROOFS[(lot >>> 8) % ROOFS.length]), points: points.flat(), faces, large, own });
  }

  const near = scannedBuildings().filter((s) => { const [u, v] = inTile(s.lat, s.lon); return u > -0.6 && v > -0.6 && u < 1.6 && v < 1.6; });
  const addScanned = (s: ScannedBuilding) => add(solidOf(s), { lat: s.lat, lon: s.lon, elevation: 0 }, numberOf(s.name + (s.facade ? '' : s.points.length + s.lat)), (tall, area, lot) => (s.facade && s.wall ? { facade: s.facade, wall: s.wall, roof: s.roof } : bySize(tall, area, lot)), { bridge: s.bridge, foot: s.foot, error: 1 }); // roofs that lie near each other's heights: 2 m made tents of them
  /** Under and over our own bridges' decks, a tower's feet too. */
  const decks = cover.slice().fill(0), foundDecks = decks.slice();
  for (const s of near) {
    if (!s.rest) addScanned(s);
    if (s.bridge) for (const t of solidOf(s).triangles) fill(decks, t.map((i) => { const at = localPlace({ ...s, elevation: 0 }, s.points[3 * i] / 100, s.points[3 * i + 2] / 100); return inTile(at.lat, at.lon); }));
  }
  const scanned = cover.slice();
  // Nothing else stands among the terminals: the scan has all that there is. What its plan leaves out (a parked airliner) is no building of the city's either.
  for (const plan of near.length ? scanPlans() : []) {
    const origin = { ...plan.origin, elevation: 0 }, [west, south] = geoToLocal(origin, b.south, b.west), [east, north] = geoToLocal(origin, b.north, b.east);
    // Nothing is within a zone that is not within its box, a hair wider.
    const zones = plan.zones.map((z) => ({ z, xs: span(z.outline.map((p) => p[0])), ys: span(z.outline.map((p) => p[1])) })).filter(({ xs, ys }) => xs[0] <= east && xs[1] >= west && ys[0] <= north && ys[1] >= south);
    if (zones.length) for (let y = 0; y < COVER; y++) for (let x = 0; x < COVER; x++) {
      const u = (x + 0.5) / COVER, v = (y + 0.5) / COVER, at = geoToLocal(origin, b.south + v * (b.north - b.south), b.west + u * (b.east - b.west));
      const on = zones.filter(({ z, xs, ys }) => at[0] >= xs[0] && at[0] <= xs[1] && at[1] >= ys[0] && at[1] <= ys[1] && within(z.outline, at));
      if (on.length) setCover(cover, u, v);
      if (on.some(({ z }) => z.skip)) setCover(scanned, u, v);
    }
  }

  for await (const part of parts(tile)) {
    if (part.bridge) for (const t of part.solid.triangles) fill(part.loose ? foundDecks : decks, t.map((i) => { const [x, , z] = part.solid.points[i], at = localPlace(part.centre, x, z); return inTile(at.lat, at.lon); }));
    if (!part.bridge && covered(scanned, ...inTile(part.centre.lat, part.centre.lon))) continue;
    if (part.loose && !part.bridge) {
      const on = (of: Uint8Array) => part.solid.points.filter(([x, , z]) => { const at = localPlace(part.centre, x, z); return covered(of, ...inTile(at.lat, at.lon)); }).length / part.solid.points.length;
      // A deck that the scan marks can be a house's own terrace, which costs no house.
      if (on(decks) > 0.25 || on(foundDecks) > 0.5) continue;
    }
    add(part.solid, part.centre, part.lot, part.look, part);
  }
  // Hangars and sheds that only the scan has.
  const city = cover.slice();
  for (const s of near) {
    if (!s.rest) continue;
    let on = 0, all = 0;
    for (let i = 0; i < s.points.length; i += 3) { const at = localPlace({ ...s, elevation: 0 }, s.points[i] * 0.007, s.points[i + 2] * 0.007); all++; if (covered(city, ...inTile(at.lat, at.lon))) on++; }
    if (on < 0.3 * all) addScanned(s);
  }
  return encodeCityTile({ cover, buildings });
}

const ROOFS: Colours = [[92, 94, 98], [120, 120, 118], [70, 70, 74], [140, 138, 132]];

type Spot = readonly [number, number];
type ColourAt = (u: number, v: number) => readonly number[] | undefined;
/** Fine enough for a row house's roof: 0.9 m a pixel. */
const PHOTO_ZOOM = 17;
/** Photo tiles asked for at once. */
const LANES = 4;
async function photoOf(sources: readonly WorldImagerySource[], tile: TileKey): Promise<ColourAt> {
  const n = 2 ** (PHOTO_ZOOM - tile.z), parts: (Buffer | undefined)[] = [], b = tileBounds(tile);
  let next = 0;
  const lane = async () => { while (next < n * n) { const i = next++; parts[i] = await compositeSubTile(sources, PHOTO_ZOOM, tile.x * n + i % n, tile.y * n + Math.floor(i / n)); } };
  await Promise.all(Array.from({ length: LANES }, lane));
  return (u, v) => {
    const [px, py] = mercatorPixel(b.south + v * (b.north - b.south), b.west + u * (b.east - b.west), PHOTO_ZOOM);
    const x = Math.floor(px) - tile.x * n * TILE, y = Math.floor(py) - tile.y * n * TILE;
    if (x < 0 || y < 0 || x >= n * TILE || y >= n * TILE) return undefined;
    const part = parts[Math.floor(y / TILE) * n + Math.floor(x / TILE)], at = (y % TILE * TILE + x % TILE) * 3;
    return part && [part[at], part[at + 1], part[at + 2]];
  };
}

/** The middle colour of a building's roofs as seen from the air. */
function roofColour(roofs: readonly Spot[][], colourAt: ColourAt): [number, number, number] | undefined {
  const seen: (readonly number[])[] = [], step = 1 / 1800;
  for (const [a, b, c] of roofs) {
    const n = Math.min(24, Math.max(2, Math.ceil(Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - a[0], c[1] - a[1])) / step / 2)));
    for (let i = 0; i < n; i++) for (let j = 0; i + j < n; j++) {
      const s = (i + 1 / 3) / n, t = (j + 1 / 3) / n;
      const colour = colourAt(a[0] + s * (b[0] - a[0]) + t * (c[0] - a[0]), a[1] + s * (b[1] - a[1]) + t * (c[1] - a[1]));
      if (colour) seen.push(colour);
    }
  }
  if (seen.length < 4) return undefined;
  return [0, 1, 2].map((k) => seen.map((c) => c[k]).sort((p, q) => p - q)[seen.length >> 1]) as [number, number, number];
}

export const localPlace = (o: GeoPoint, x: number, z: number) => {
  const [e, n] = geoToLocal(o, o.lat + 0.001, o.lon + 0.001);
  return { lat: o.lat + z / n * 0.001, lon: o.lon + x / e * 0.001 };
};

/** How much a triangle faces up, -1..1 (the game's winding). */
function upward([a, b, c]: (readonly [number, number, number])[]): number {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [u[2] * v[1] - u[1] * v[2], u[0] * v[2] - u[2] * v[0], u[1] * v[0] - u[0] * v[1]];
  return n[1] / (Math.hypot(...n) || 1);
}

/** Marks the cells whose middle is in a triangle of tile coordinates. */
export function fill(cover: Uint8Array, [a, b, c]: (readonly [number, number])[]) {
  const side = (p: readonly [number, number], q: readonly [number, number], u: number, v: number) => (q[0] - p[0]) * (v - p[1]) - (q[1] - p[1]) * (u - p[0]);
  const from = (k: 0 | 1) => Math.max(0, Math.floor(Math.min(a[k], b[k], c[k]) * COVER)), to = (k: 0 | 1) => Math.min(COVER - 1, Math.ceil(Math.max(a[k], b[k], c[k]) * COVER));
  for (let y = from(1); y <= to(1); y++) for (let x = from(0); x <= to(0); x++) {
    const u = (x + 0.5) / COVER, v = (y + 0.5) / COVER, s = [side(a, b, u, v), side(b, c, u, v), side(c, a, u, v)];
    if (s.every((n) => n >= 0) || s.every((n) => n <= 0)) setCover(cover, u, v);
  }
}
