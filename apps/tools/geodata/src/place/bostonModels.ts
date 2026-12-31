// Boston's own 3D model of its buildings (BPDA, Public Domain Dedication and License), for
// cityTiles.ts, their walls from the city's property records (data.boston.gov, the same
// licence): what each is finished with, never whose it is. Boston-only, public domain: a layer
// apart from the OpenStreetMap buildings (ODbL).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { keepFile } from '../keepFile.ts';
import { parseCsv } from '../csv.ts';
import { BUILD_CACHE, UA } from '../paths.ts';
import { atTrueHeight, bridgeHeights } from './bridgeHeights.ts';
import { besideBridge, bridgeOf, meetingRoads } from './libraryBridges.ts';
import { geoToLocal, tileBounds, type Facade, type TileKey } from './simCore.ts';
import { numberOf, type CityPart } from './cityTiles.ts';
import { BRICK, CONCRETE, GLASS, HOUSES, METAL, PALE, WOOD, type Colours } from './cityWalls.ts';
import { closeDecks, type Model, otherSides } from './decks.ts';
import { grounded } from './grounded.ts';
import { turnShells } from './shells.ts';
import type { Solid } from './solid.ts';
import { fromStatePlane, toStatePlane } from './statePlane.ts';
import { cached, network } from './tiles.ts';

const MODELS = 'https://maps.bostonplans.org/3d/Bos3d_BldgModels_20260624_OBJ';
const RECORDS = 'https://data.boston.gov/dataset/e02c44d2-3c64-459c-8fe2-e1ce5f38a035/resource/ee73430d-96c0-423e-ad21-c4cfb54c8961/download/fy2026-property-assessment-data_rev.csv';
const FOOT = 1200 / 3937;
/** The models' own origin, State Plane feet; and their tiles' side. A_14's corner is at (5000, 0). */
const SHIFT = [731100, 2902900] as const, SIDE = 5000;
/** The city's tiles that there are. */
const TILES = new Set((
  'A_10 B_4 B_5 B_6 B_8 B_9 B_10 B_11 C_4 C_5 C_6 C_8 C_9 C_10 C_11 D_3 D_4 D_5 D_6 D_7 D_8 D_9 D_10 D_11 D_12 D_13 '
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
    keepFile(file, JSON.stringify(Object.fromEntries(found)));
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

interface Meta { Status: string; StructType: string; Gnd_El_Ft: number | null; Z_MIn_Ft: number | null; Survey_Dt: string | null; Parcel_ID: string | null; Model_ID: string; Name: string | null }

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
/** Parts that a bridge is cut into, m a side: a tile holds what is near its middle. */
const SPAN = 300;
/** A bridge's colour, and that of those which are known, by the model's name. */
const BRIDGE = [182, 178, 170] as const;
const PAINT: Record<string, readonly [number, number, number]> = { 'Tobin-Bridge': [92, 140, 126] };

/** The current models in one of the city's tiles, each with its Wavefront file. */
async function* modelsIn(name: string, bridges: boolean): AsyncGenerator<{ meta: Meta; obj: string }> {
  const file = `BOS_${name}_BldgModels_OBJ.zip`;
  const pack = unzipSync(await cached(join('boston', file), `${MODELS}/${file}`), { filter: (f) => f.name.endsWith('.zip') });
  for (const one of Object.values(pack)) {
    const file = (end: string) => Object.values(unzipSync(one, { filter: (f) => f.name.endsWith(end) }))[0];
    const json = file('.json');
    if (!json) continue;
    const read = JSON.parse(strFromU8(json)) as Meta | Meta[], meta = Array.isArray(read) ? read[0] : read;
    if (meta.Status !== 'Current' || (meta.StructType !== 'Bridge' && (bridges || meta.StructType !== 'Building'))) continue;
    const obj = file('.obj');
    if (obj) yield { meta, obj: strFromU8(obj) };
  }
}

/** A model's corners in metres east and north of a place, and above the sea. */
const inMetres = (points: readonly (readonly [number, number, number])[], from: { lat: number; lon: number }) => points.map(([x, y, z]) => {
  const at = toLatLon(x, y), [east, north] = geoToLocal({ ...from, elevation: 0 }, at.lat, at.lon);
  return [east, z * FOOT, north] as [number, number, number];
});

/** Corners, and those added between two of them: how much of the way from the first to the second. */
function withBetween(corners: Model['points'], added: readonly (readonly [number, number, number])[]) {
  const points = [...corners];
  for (const [a, b, share] of added) points.push([0, 1, 2].map((k) => points[a][k] + (points[b][k] - points[a][k]) * share) as [number, number, number]);
  return points;
}

/** What the library's model of a bridge does not have of it. */
function besideLibrary(name: string | null | undefined, model: Model): Model {
  const bridge = bridgeOf(name);
  if (!bridge) return model;
  const { triangles, added } = besideBridge(bridge, inMetres(model.points, bridge), model.triangles);
  return { points: withBetween(model.points, added), triangles: triangles.map(([a, b, c]) => [a, b, c]) };
}

/** A bridge at the height that the laser scan has it at, where it was measured (bridgeHeights.ts). */
function atHeight(id: string, name: string | null | undefined, model: ReturnType<typeof parseObj>): ReturnType<typeof parseObj> {
  const measured = bridgeHeights()[id], library = bridgeOf(name);
  if (!measured) return model;
  const { heights, triangles, added } = atTrueHeight(inMetres(model.points, measured), model.triangles, library ? [...measured.at, ...meetingRoads(library, measured)] : measured.at), points = withBetween(model.points, added);
  return { points: points.map(([x, y], i) => [x, y, heights[i] / FOOT]), triangles: triangles.map(([a, b, c]) => [a, b, c]) };
}

/** Every bridge of the city, as its model has it: surveyed, or made by hand. */
export async function* bostonBridgeModels() {
  for (const tile of TILES) for await (const { meta, obj } of modelsIn(tile, true)) {
    const { points, triangles } = parseObj(obj);
    if (!triangles.length) continue;
    const [x0, x1, y0, y1] = points.reduce(([a, b, c, d], [x, y]) => [Math.min(a, x), Math.max(b, x), Math.min(c, y), Math.max(d, y)], [Infinity, -Infinity, Infinity, -Infinity]);
    const { lat, lon } = toLatLon((x0 + x1) / 2, (y0 + y1) / 2);
    yield { id: meta.Model_ID, name: meta.Name ?? meta.Model_ID, surveyed: !!meta.Survey_Dt, lat: +lat.toFixed(6), lon: +lon.toFixed(6), points: inMetres(points, { lat: +lat.toFixed(6), lon: +lon.toFixed(6) }), triangles };
  }
}

/** Only the bridges that a tile meets: a fraction of the work. */
export const bostonBridges = (tile: TileKey) => bostonParts(tile, true);
/** The city's buildings and bridges that a tile meets (a CityReader). */
export async function* bostonParts(tile: TileKey, bridges = false): AsyncGenerator<CityPart> {
  if (!bridges) walls ??= parcelWalls();
  walls?.catch(() => { walls = undefined; }); // asked for again next time
  const parcels = await walls;
  for (const name of bostonTiles(tile)) {
    for await (const { meta, obj } of modelsIn(name, bridges)) {
      const own = parseObj(obj), raw = meta.StructType === 'Bridge' ? atHeight(meta.Model_ID, meta.Name, own) : own;
      const read3d = turnShells(raw, 1 / FOOT), model = meta.StructType === 'Bridge' ? besideLibrary(meta.Name, closeDecks(read3d, 1 / FOOT)) : read3d, lot = numberOf(meta.Model_ID);
      if (!model.triangles.length) continue;
      /** Some of its triangles, their heights above `ground` (feet). */
      const placed = (triangles: typeof model.triangles, ground: number, points = model.points) => {
        const [x0, x1, y0, y1] = triangles.flat().reduce(([a, b, c, d], i) => { const [x, y] = points[i]; return [Math.min(a, x), Math.max(b, x), Math.min(c, y), Math.max(d, y)]; }, [Infinity, -Infinity, Infinity, -Infinity]);
        const centre = toLatLon((x0 + x1) / 2, (y0 + y1) / 2);
        // State Plane's north is up to half a degree off the true one: each corner by way of its place.
        const solid: Solid = {
          points: points.map(([x, y, z]) => {
            const at = toLatLon(x, y), [east, north] = geoToLocal(centre, at.lat, at.lon);
            return [east, (z - ground) * FOOT, north];
          }),
          triangles,
        };
        return { centre, solid };
      };
      if (meta.StructType === 'Bridge') {
        const parts = new Map<string, typeof model.triangles>();
        for (const t of [...model.triangles, ...otherSides(placed(model.triangles, 0).solid)]) {
          const key = [0, 1].map((k) => Math.floor((model.points[t[0]][k] + model.points[t[1]][k] + model.points[t[2]][k]) / 3 * FOOT / SPAN)).join(), part = parts.get(key);
          if (part) part.push(t); else parts.set(key, [t]);
        }
        for (const part of parts.values()) {
          const { centre, solid } = placed(part, 0);
          yield { solid: trimmed(solid), centre, lot, look: () => ({ facade: 'plain', wall: PAINT[meta.Name ?? ''] ?? BRIDGE }), bridge: true, error: 0.7 };
        }
        continue;
      }
      // The ground's height is in metres, whatever its name says; the model's own are feet.
      const stands = grounded(read3d, meta.Gnd_El_Ft != null ? meta.Gnd_El_Ft / FOOT : meta.Z_MIn_Ft ?? 0, 1 / FOOT), { centre, solid } = placed(stands.model.triangles, stands.ground, stands.model.points);
      const recorded = parcels?.get((meta.Parcel_ID ?? '').replace(/\s/g, '').padStart(10, '0')), known = KNOWN[meta.Name ?? ''];
      yield { solid, centre, lot, look: (tall, area) => dress(known ? { finish: known, year: recorded?.year ?? 0 } : recorded, tall, area, lot) };
    }
  }
}

/** Only the corners that its triangles have. */
function trimmed({ points, triangles }: Solid): Solid {
  const ids = new Map<number, number>(), kept: Solid['points'] = [];
  const id = (i: number) => { let n = ids.get(i); if (n === undefined) { ids.set(i, n = kept.length); kept.push(points[i]); } return n; };
  return { triangles: triangles.map(([a, b, c]) => [id(a), id(b), id(c)]), points: kept };
}
