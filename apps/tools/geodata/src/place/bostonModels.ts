// Boston's own 3D model of its buildings (BPDA, Public Domain Dedication and License), as tiles of
// core cityModels.ts, their walls from the city's property records (data.boston.gov, the same
// licence): what each is finished with, never whose it is. Boston-only, public domain: a layer
// apart from the OpenStreetMap buildings (ODbL).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { MeshoptSimplifier } from 'meshoptimizer';
import { parseCsv } from '../csv.ts';
import { BUILD_CACHE, UA } from '../paths.ts';
import {
  COVER, covered, emptyCover, encodeCityTile, geoToLocal, setCover, tileBounds, tileOf, type CityBuilding, type Facade, type GeoPoint, type TileKey,
} from './simCore.ts';
import { closeDecks } from './decks.ts';
import { loganTower } from './loganTower.ts';
import type { ScannedBuilding, ScanPlan } from './scanned.ts';
import { facesOf, type Solid } from './solid.ts';
import { fromStatePlane, toStatePlane } from './statePlane.ts';
import { cached, mercatorPixel, network, TILE } from './tiles.ts';
import { imageryPixels, type WorldImagerySource } from './worldImagery.ts';

const MODELS = 'https://maps.bostonplans.org/3d/Bos3d_BldgModels_20260624_OBJ';
const RECORDS = 'https://data.boston.gov/dataset/e02c44d2-3c64-459c-8fe2-e1ce5f38a035/resource/ee73430d-96c0-423e-ad21-c4cfb54c8961/download/fy2026-property-assessment-data_rev.csv';
const FOOT = 1200 / 3937;
/** The models' own origin, State Plane feet; and their tiles' side. A_14's corner is at (5000, 0). */
const SHIFT = [731100, 2902900] as const, SIDE = 5000;
/** The city's tiles that there are. */
const TILES = new Set((
  'A_9 A_10 B_4 B_5 B_6 B_8 B_9 B_10 B_11 C_4 C_5 C_6 C_8 C_9 C_10 C_11 D_3 D_4 D_5 D_6 D_7 D_8 D_9 D_10 D_11 D_12 D_13 '
  + 'E_3 E_4 E_5 E_6 E_7 E_8 E_9 E_10 E_11 E_12 E_13 F_4 F_5 F_6 F_7 F_8 F_9 F_10 F_11 F_12 G_2 G_4 G_5 G_6 G_7 G_8 G_9 G_10 G_11 '
  + 'H_2 H_3 H_4 H_5 H_6 H_7 H_8 H_9 H_10 H_11 I_2 I_3 I_4 I_5 I_6 I_7 I_8 I_9 I_10 J_2 J_3 J_4 J_5 J_6 J_7 J_9 '
  + 'K_1 K_2 K_3 K_4 K_5 K_6 K_7 L_1 L_2 L_4 L_6 L_7 M_4 M_6 M_7 N_4 N_5 N_6 N_7 O_6 O_7').split(' '));

const toLatLon = (x: number, y: number) => ({ ...fromStatePlane(x + SHIFT[0], y + SHIFT[1]), elevation: 0 });

/** The city's tiles that a tile of the world meets. */
export function bostonTiles(tile: TileKey): string[] {
  const b = tileBounds(tile), xs: number[] = [], ys: number[] = [];
  for (const lat of [b.south, b.north]) for (const lon of [b.west, b.east]) {
    const [x, y] = toStatePlane(lat, lon);
    xs.push(x - SHIFT[0]);
    ys.push(y - SHIFT[1]);
  }
  const names: string[] = [];
  for (let c = Math.floor(Math.min(...xs) / SIDE) - 1; c <= Math.floor(Math.max(...xs) / SIDE) - 1; c++) {
    for (let r = 14 - Math.floor(Math.max(...ys) / SIDE); r <= 14 - Math.floor(Math.min(...ys) / SIDE); r++) {
      const name = `${String.fromCharCode(65 + c)}_${r}`;
      if (TILES.has(name)) names.push(name);
    }
  }
  return names;
}

interface Walls { finish: string; year: number }
let walls: Promise<Map<string, Walls>> | undefined;
/** Each parcel's walls. Only that is kept of the records, which name the owners. */
async function parcelWalls(): Promise<Map<string, Walls>> {
  const file = join(BUILD_CACHE, 'boston', 'walls-2026.json');
  if (!existsSync(file)) {
    if (network.offline) throw new Error('offline, and not cached: Boston property records');
    const res = await fetch(RECORDS, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`Boston property records: HTTP ${res.status}`);
    const found = wallsOf(parseCsv(await res.text()));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(Object.fromEntries(found)));
  }
  return new Map(Object.entries(JSON.parse(readFileSync(file, 'utf8')) as Record<string, Walls>));
}

/** What most of a parcel's records say (a block of flats has one for each). */
export function wallsOf(records: Record<string, string>[]): Map<string, Walls> {
  const votes = new Map<string, Map<string, number>>(), years = new Map<string, number>();
  for (const r of records) {
    const finish = (r.EXT_FNISHED ?? '').replace(/^\w+ - /, '').trim(), year = parseInt(r.YR_BUILT, 10) || 0;
    for (const id of new Set([r.PID, r.GIS_ID].map((v) => (v ?? '').replace(/\s/g, '').padStart(10, '0')))) {
      if (year) years.set(id, year);
      if (!finish || !/[1-9]/.test(id)) continue;
      const of = votes.get(id) ?? new Map<string, number>();
      of.set(finish, (of.get(finish) ?? 0) + 1);
      votes.set(id, of);
    }
  }
  const all = new Map<string, Walls>();
  for (const id of new Set([...votes.keys(), ...years.keys()])) {
    const finish = [...(votes.get(id) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
    all.set(id, { finish, year: years.get(id) ?? 0 });
  }
  return all;
}

type Colours = readonly (readonly [number, number, number])[];
const BRICK: Colours = [[152, 88, 70], [166, 104, 84], [138, 90, 76], [178, 122, 98], [160, 110, 92], [146, 100, 86], [190, 146, 120]];
/** Brownstone and limestone stand among a street's bricks; the houses' records tell none of the three apart. */
const HOUSES: Colours = [...BRICK, ...BRICK, [132, 104, 88], [150, 122, 104], [188, 174, 152]];
const PALE: Colours = [[196, 188, 172], [180, 172, 158], [205, 200, 188]];
const CONCRETE: Colours = [[178, 174, 166], [164, 160, 152], [190, 186, 178]];
const GLASS: Colours = [[140, 153, 166], [120, 135, 148], [156, 164, 170]];
const WOOD: Colours = [[232, 232, 226], [190, 193, 190], [216, 204, 174], [172, 190, 206], [224, 210, 160], [196, 180, 164], [150, 160, 150]];
const METAL: Colours = [[186, 190, 194], [204, 200, 190], [170, 180, 188]];
/** How the records' finishes look; the first that fits. */
const FINISHES: readonly (readonly [RegExp, Facade, Colours])[] = [
  [/concr & glass/i, 'office', CONCRETE],
  [/glass/i, 'glass', GLASS],
  [/brick\/stone/i, 'brick', HOUSES],
  [/^brick|brck|sill/i, 'brick', BRICK],
  [/stone|marble/i, 'office', PALE],
  [/concr|stucco|tile/i, 'office', CONCRETE],
  [/block/i, 'hall', CONCRETE],
  [/metal siding|corrug/i, 'hall', METAL],
  [/vinyl|wood|frame|cement board|asbestos|asphalt|alum/i, 'boards', WOOD],
];

/** Walls known better than the records have them, by the model's name. */
const KNOWN: Record<string, string> = { 'Custom House': 'Stone' };

/** A building's walls: as recorded, or by its height and age where nothing is. */
export function dress(w: Walls | undefined, tall: number, area: number, lot: number): { facade: Facade; wall: readonly [number, number, number] } {
  let [, facade, colours] = FINISHES.find(([is]) => w?.finish && is.test(w.finish)) ?? [];
  if (tall < 4) return { facade: 'plain', wall: PALE[lot % PALE.length] }; // a monument, a kiosk: no windows
  if (!facade || !colours || (facade === 'boards' && tall > 25)) {
    if (tall > 45) [facade, colours] = (w?.year ?? 0) >= 1975 ? ['glass', GLASS] : ['office', CONCRETE];
    else if (area > 2500 && tall < 14) [facade, colours] = ['hall', CONCRETE];
    else if (tall < 9 && area < 200) [facade, colours] = ['boards', WOOD];
    else [facade, colours] = ['brick', BRICK];
  }
  return { facade, wall: colours[lot % colours.length] };
}

interface Meta { Status: string; StructType: string; Gnd_El_Ft: number | null; Z_MIn_Ft: number | null; Parcel_ID: string | null; Model_ID: string; Name: string | null }

/** A Wavefront file's corners and triangles, as it has them (x east, y north, z up, feet). */
export function parseObj(text: string) {
  const points: [number, number, number][] = [], triangles: [number, number, number][] = [];
  for (const line of text.split('\n')) {
    if (line.startsWith('v ')) {
      const [, x, y, z] = line.split(/\s+/);
      points.push([+x, +y, +z]);
    } else if (line.startsWith('f ')) {
      const c = line.trim().split(/\s+/).slice(1).map((v) => parseInt(v, 10) - 1);
      for (let i = 2; i < c.length; i++) triangles.push([c[0], c[i - 1], c[i]]);
    }
  }
  return { points, triangles };
}

const numberOf = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

/** Logan's, from a laser scan (scanBuildings.ts), and its tower: the city's model has little there. */
let scanned: ScannedBuilding[] | undefined;
const loganBuildings = () => scanned ??= [
  ...JSON.parse(readFileSync(new URL('../../scans/logan.solids.json', import.meta.url), 'utf8')) as ScannedBuilding[], ...loganTower(),
];

const plan = JSON.parse(readFileSync(new URL('../../scans/logan.json', import.meta.url), 'utf8')) as ScanPlan;
const within = (ring: [number, number][], [x, z]: readonly [number, number]) => {
  let is = false;
  ring.forEach(([a, b], i) => { const [c, d] = ring[(i + 1) % ring.length]; if ((b > z) !== (d > z) && x < a + (c - a) * (z - b) / (d - b)) is = !is; });
  return is;
};

/** Parts that a bridge is cut into, m a side: a tile holds what is near its middle. */
const SPAN = 300;
const BRIDGE = [182, 178, 170] as const, ROAD = [112, 112, 114] as const;

/** photo: the aerial picture that the roofs' colours are taken from. */
export async function bakeBostonTile(tile: TileKey, photo?: WorldImagerySource): Promise<Uint8Array> {
  const buildings: CityBuilding[] = [], cover = emptyCover(), b = tileBounds(tile);
  const inTile = (lat: number, lon: number) => [(lon - b.west) / (b.east - b.west), (lat - b.south) / (b.north - b.south)] as const;
  walls ??= parcelWalls();
  walls.catch(() => { walls = undefined; }); // asked for again next time
  const parcels = await walls;
  await MeshoptSimplifier.ready;
  const colourAt = photo ? await photoOf(photo, tile) : undefined;
  type Look = (tall: number, area: number) => Pick<CityBuilding, 'facade' | 'wall'> & { roof?: CityBuilding['roof'] };
  /** Where each building that is in stands: the city has some twice. */
  const stood: { lat: number; lon: number; tall: number; area: number }[] = [];
  /** Heights from the ground, or a bridge's from the sea. */
  function add(solid: Solid, centre: GeoPoint, lot: number, look: Look, { bridge = false, error = 2 } = {}) {
    const { points, faces, large, own } = facesOf(solid, { raised: bridge, error });
    if (!faces.length) return;
    const spots = solid.triangles.map((t) => t.map((i) => solid.points[i])).filter((t) => upward(t) > 0.35).map((t) => t.map(([x, , z]) => {
      const at = localPlace(centre, x, z);
      return inTile(at.lat, at.lon);
    }));
    if (!bridge) for (const t of spots) fill(cover, t);
    // Of a bridge only its towers: the open map has them as buildings.
    else for (const [x, y, z] of solid.points) if (y > 50) for (const p of [-6, 0, 6]) for (const q of [-6, 0, 6]) { const at = localPlace(centre, x + p, z + q); setCover(cover, ...inTile(at.lat, at.lon)); }
    const home = tileOf(centre.lat, centre.lon, tile.z);
    if (home.x !== tile.x || home.y !== tile.y) return; // the tile next to it has it
    const tall = Math.max(...points.map((p) => p[1]));
    if (tall < 2 && !bridge) return;
    const xs = points.map((p) => p[0]), zs = points.map((p) => p[2]);
    const area = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...zs) - Math.min(...zs));
    if (!bridge) {
      // Its own middle: the parts of one building (Logan's tower) may be counted from one place.
      const { lat, lon } = localPlace(centre, (Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...zs) + Math.min(...zs)) / 2);
      const twin = stood.some((o) => Math.abs(o.tall - tall) < 1 && Math.abs(o.area / area - 1) < 0.1 && Math.hypot(...geoToLocal({ lat, lon, elevation: 0 }, o.lat, o.lon)) < 3);
      if (twin) return;
      stood.push({ lat, lon, tall, area });
    }
    const [u, v] = inTile(centre.lat, centre.lon), { roof, ...walls } = look(tall, area);
    buildings.push({ u, v, tall: Math.max(0, tall), sea: bridge, ...walls, roof: roof ?? (colourAt && roofColour(spots, colourAt)) ?? (bridge ? ROAD : ROOFS[(lot >>> 8) % ROOFS.length]), points: points.flat(), faces, large, own });
  }

  const near = loganBuildings().filter((s) => { const [u, v] = inTile(s.lat, s.lon); return u > -0.6 && v > -0.6 && u < 1.6 && v < 1.6; });
  const addScanned = (s: ScannedBuilding) => add({
    points: Array.from({ length: s.points.length / 3 }, (_, i) => [s.points[3 * i] / 100, s.points[3 * i + 1] / 100, s.points[3 * i + 2] / 100]),
    triangles: Array.from({ length: s.triangles.length / 3 }, (_, i) => [s.triangles[3 * i], s.triangles[3 * i + 1], s.triangles[3 * i + 2]]),
  }, { lat: s.lat, lon: s.lon, elevation: 0 }, numberOf(s.name), () => ({ facade: s.facade, wall: s.wall, roof: s.roof }), { error: 1 }); // roofs that lie near each other's heights: 2 m made tents of them
  for (const s of near) if (!s.rest) addScanned(s);
  const logan = cover.slice();
  // Nothing else stands among the terminals: the scan has all that there is.
  if (near.length) for (let y = 0; y < COVER; y++) for (let x = 0; x < COVER; x++) {
    const u = (x + 0.5) / COVER, v = (y + 0.5) / COVER, at = geoToLocal({ ...plan.origin, elevation: 0 }, b.south + v * (b.north - b.south), b.west + u * (b.east - b.west));
    if (plan.zones.some((z) => within(z.outline, at))) setCover(cover, u, v);
  }

  for (const name of bostonTiles(tile)) {
    const file = `BOS_${name}_BldgModels_OBJ.zip`;
    const pack = unzipSync(await cached(join('boston', file), `${MODELS}/${file}`), { filter: (f) => f.name.endsWith('.zip') });
    for (const one of Object.values(pack)) {
      const files = unzipSync(one, { filter: (f) => /\.(json|obj)$/.test(f.name) }), names = Object.keys(files);
      const json = names.find((n) => n.endsWith('.json')), obj = names.find((n) => n.endsWith('.obj'));
      if (!json || !obj) continue;
      const read = JSON.parse(strFromU8(files[json])) as Meta | Meta[], meta = Array.isArray(read) ? read[0] : read;
      if (meta.Status !== 'Current' || (meta.StructType !== 'Building' && meta.StructType !== 'Bridge')) continue;
      const read3d = parseObj(strFromU8(files[obj])), model = meta.StructType === 'Bridge' ? closeDecks(read3d, 1 / FOOT) : read3d, lot = numberOf(meta.Model_ID);
      if (!model.triangles.length) continue;
      /** Some of its triangles, their heights above `ground` (feet). */
      const placed = (triangles: typeof model.triangles, ground: number) => {
        const [x0, x1, y0, y1] = triangles.flat().reduce(([a, b, c, d], i) => { const [x, y] = model.points[i]; return [Math.min(a, x), Math.max(b, x), Math.min(c, y), Math.max(d, y)]; }, [Infinity, -Infinity, Infinity, -Infinity]);
        const centre = toLatLon((x0 + x1) / 2, (y0 + y1) / 2);
        // State Plane's north is up to half a degree off the true one: each corner by way of its place.
        const solid: Solid = {
          points: model.points.map(([x, y, z]) => {
            const at = toLatLon(x, y), [east, north] = geoToLocal(centre, at.lat, at.lon);
            return [east, (z - ground) * FOOT, north];
          }),
          triangles,
        };
        return { centre, solid };
      };
      if (meta.StructType === 'Bridge') {
        const parts = new Map<string, typeof model.triangles>();
        for (const t of model.triangles) {
          const key = [0, 1].map((k) => Math.floor((model.points[t[0]][k] + model.points[t[1]][k] + model.points[t[2]][k]) / 3 * FOOT / SPAN)).join(), part = parts.get(key);
          if (part) part.push(t); else parts.set(key, [t]);
        }
        for (const part of parts.values()) {
          const { centre, solid } = placed(part, 0);
          add(trimmed(solid), centre, lot, () => ({ facade: 'plain', wall: BRIDGE }), { bridge: true, error: 0.7 });
        }
        continue;
      }
      // The ground's height is in metres, whatever its name says; the model's own are feet.
      const { centre, solid } = placed(model.triangles, meta.Gnd_El_Ft != null ? meta.Gnd_El_Ft / FOOT : meta.Z_MIn_Ft ?? 0);
      if (covered(logan, ...inTile(centre.lat, centre.lon))) continue;
      const recorded = parcels.get((meta.Parcel_ID ?? '').replace(/\s/g, '').padStart(10, '0')), known = KNOWN[meta.Name ?? ''];
      add(solid, centre, lot, (tall, area) => dress(known ? { finish: known, year: recorded?.year ?? 0 } : recorded, tall, area, lot));
    }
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

/** Only the corners that its triangles have. */
function trimmed({ points, triangles }: Solid): Solid {
  const ids = new Map<number, number>(), kept: Solid['points'] = [];
  const id = (i: number) => { let n = ids.get(i); if (n === undefined) { ids.set(i, n = kept.length); kept.push(points[i]); } return n; };
  return { triangles: triangles.map(([a, b, c]) => [id(a), id(b), id(c)]), points: kept };
}

const ROOFS: Colours = [[92, 94, 98], [120, 120, 118], [70, 70, 74], [140, 138, 132]];

type Spot = readonly [number, number];
type ColourAt = (u: number, v: number) => readonly number[] | undefined;
/** Fine enough for a row house's roof: 0.9 m a pixel. */
const PHOTO_ZOOM = 17;
async function photoOf(source: WorldImagerySource, tile: TileKey): Promise<ColourAt> {
  const n = 2 ** (PHOTO_ZOOM - tile.z), parts: (Buffer | undefined)[] = [], b = tileBounds(tile);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) parts.push(await imageryPixels(source, PHOTO_ZOOM, tile.x * n + x, tile.y * n + y));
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

const localPlace = (o: GeoPoint, x: number, z: number) => {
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
function fill(cover: Uint8Array, [a, b, c]: (readonly [number, number])[]) {
  const side = (p: readonly [number, number], q: readonly [number, number], u: number, v: number) => (q[0] - p[0]) * (v - p[1]) - (q[1] - p[1]) * (u - p[0]);
  const from = (k: 0 | 1) => Math.max(0, Math.floor(Math.min(a[k], b[k], c[k]) * COVER)), to = (k: 0 | 1) => Math.min(COVER - 1, Math.ceil(Math.max(a[k], b[k], c[k]) * COVER));
  for (let y = from(1); y <= to(1); y++) for (let x = from(0); x <= to(0); x++) {
    const u = (x + 0.5) / COVER, v = (y + 0.5) / COVER, s = [side(a, b, u, v), side(b, c, u, v), side(c, a, u, v)];
    if (s.every((n) => n >= 0) || s.every((n) => n <= 0)) setCover(cover, u, v);
  }
}
