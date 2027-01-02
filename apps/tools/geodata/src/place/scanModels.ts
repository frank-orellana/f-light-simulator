// A city out of a public laser scan alone, for cityTiles.ts: where no open model of its buildings has
// roofs and the scan does not mark them, any tile's are measured when it is asked for. Only an address
// and a box are needed for the next city; a map of outlines, where a free one is,
// tells the houses of a row apart and gives them their straight walls.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { parseCsv } from '../csv.ts';
import { keepFile } from '../keepFile.ts';
import { BUILD_CACHE } from '../paths.ts';
import { numberOf, type CityReader } from './cityTiles.ts';
import type { Look } from './cityWalls.ts';
import { mark, readScan } from './lidar.ts';
import { keepRoofs, type GreenAt } from './roofWitness.ts';
import { buildingsOf, compact, packed } from './scannedBlocks.ts';
import { clearDecks, deckParts } from './scannedDecks.ts';
import { scanPlans, solidOf, type ScannedBuilding, type ScanPlan } from './scanned.ts';
import { geoToLocal, tileBounds, tileOf, type TileKey } from './simCore.ts';
import { cached } from './tiles.ts';
import { triangulate } from './triangulate.ts';
import { parcelFinder, type Parcel } from './wallRecords.ts';

export type Ring = (readonly [number, number])[];
export interface ScannedCity {
  /** Its folder in the build cache. */
  name: string;
  scan: ScanPlan['scan'];
  /** How near to each other the points that are read are, m: about 3 a m² are enough. */
  spacing: number;
  /** Any place in it. */
  origin: { lat: number; lon: number };
  look: (tall: number, area: number, lot: number, year?: number) => Look;
  /** When the building at a place on the tile was built, where the city records it. */
  years?: (tile: TileKey) => Promise<(lat: number, lon: number) => number | undefined>;
  /** The outlines (lon, lat) of the buildings that a tile meets, of a source that may stand apart from OpenStreetMap's licence. */
  outlines?: (tile: TileKey) => Promise<Ring[]>;
  /** Where it is green, by an aerial's near infrared. */
  greenAt?: GreenAt;
}

/** A building that a tile's edge cuts is read whole, if it reaches no further than this over it, m. */
const OVER = 150;
/** What is smaller than this on a building is left out, m. */
const FINE = 0.4;
/** The smallest building without an outline, m²: smaller ones are lumps, and the open map has them. */
const LEAST = 400;
/** Raised when what is found changes: what is in the build cache is then found again. */
const VERSION = 7;

export const scanned = (city: ScannedCity): CityReader => async function* (tile) {
  // First, as what stands under them or is joined to them is told by them.
  for (const s of await decksOf(city, tile)) yield { solid: solidOf(s), centre: { lat: s.lat, lon: s.lon, elevation: 0 }, lot: 0, look: () => CONCRETE, error: 1, bridge: true };
  const yearAt = await city.years?.(tile);
  for (const s of await found(city, tile)) {
    const year = yearAt?.(s.lat, s.lon);
    yield { solid: solidOf(s), centre: { lat: s.lat, lon: s.lon, elevation: 0 }, lot: numberOf(`${s.lat},${s.lon}`), look: (tall, area, lot) => city.look(tall, area, lot, year), error: 1, fine: FINE, foot: s.foot, loose: true };
  }
};

const CONCRETE: Look = { facade: 'concrete', wall: [172, 170, 164], roof: [124, 123, 120] };
/** The side of the blocks that a tile's raised roads are cut into, m, and how far over its edge they are looked at. */
const DECK_BLOCK = 300, DECK_OVER = 60;
/** Raised when raised roads are found otherwise. */
const DECKS = 1;
/**
 * The raised roads and bridges that the scan marks, cut off at the tile's edge, where the next tile's go on. Not where a plan (scans/) has
 * every bridge of an area.
 */
async function decksOf(city: ScannedCity, tile: TileKey): Promise<ScannedBuilding[]> {
  const file = join(BUILD_CACHE, 'scanned', city.name, `decks-${tile.z}-${tile.x}-${tile.y}-v${DECKS}.json.gz`);
  if (existsSync(file)) return JSON.parse(gunzipSync(readFileSync(file)).toString());
  const b = tileBounds(tile), from = { ...city.origin, elevation: 0 }, [w, s] = geoToLocal(from, b.south, b.west), [e, n] = geoToLocal(from, b.north, b.east);
  const area = { west: Math.floor(w) - DECK_OVER, south: Math.floor(s) - DECK_OVER, east: Math.ceil(e) + DECK_OVER, north: Math.ceil(n) + DECK_OVER };
  const scan = await readScan({ name: city.name, scan: city.scan, credit: '', origin: city.origin, area, spacing: city.spacing, bridges: {}, rest: { name: 'Bridge' }, zones: [] }, false), { width: W, height: H, top } = scan;
  for (const plan of scanPlans()) {
    if (!plan.bridges) continue;
    const [x, z] = geoToLocal(from, plan.origin.lat, plan.origin.lon), a = plan.area;
    for (let j = Math.max(0, Math.round(z + a.south - area.south)); j < Math.min(H, z + a.north - area.south); j++) for (let i = Math.max(0, Math.round(x + a.west - area.west)); i < Math.min(W, x + a.east - area.west); i++) top[j * W + i] = NaN;
  }
  clearDecks(top, W, H, Uint8Array.from(top, (v) => (v === v ? 1 : 0)));
  const across = Math.ceil((e - w) / DECK_BLOCK), parts = deckParts(scan, {}, area, triangulate, (x, z) => {
    const east = x + area.west - w, north = z + area.south - s;
    return east < 0 || north < 0 || east >= e - w || north >= n - s ? undefined : Math.floor(north / DECK_BLOCK) * across + Math.floor(east / DECK_BLOCK);
  });
  const found = parts.map(({ x, z, solid }): ScannedBuilding => ({ name: 'Bridge', bridge: true, lat: +scan.latAt(area.south + z).toFixed(7), lon: +scan.lonAt(area.west + x).toFixed(7), ...packed(compact(solid)) }));
  keepFile(file, gzipSync(JSON.stringify(found)));
  return found;
}

async function found(city: ScannedCity, tile: TileKey): Promise<ScannedBuilding[]> {
  const file = join(BUILD_CACHE, 'scanned', city.name, `${tile.z}-${tile.x}-${tile.y}-v${VERSION}.json.gz`);
  if (existsSync(file)) return JSON.parse(gunzipSync(readFileSync(file)).toString());
  const b = tileBounds(tile), from = { ...city.origin, elevation: 0 };
  const [west, south] = geoToLocal(from, b.south, b.west).map((v) => Math.floor(v) - OVER), [east, north] = geoToLocal(from, b.north, b.east).map((v) => Math.ceil(v) + OVER);
  const plan: ScanPlan = {
    name: city.name, scan: city.scan, credit: '', origin: city.origin, area: { west, south, east, north }, spacing: city.spacing, unmarked: true, armless: true, rest: { name: 'Building', least: LEAST }, zones: [],
  };
  const outlines = await city.outlines?.(tile), scan = await readScan(plan, false);
  const rings = outlines?.map((r) => r.map(([lon, lat]) => { const [x, z] = geoToLocal(from, lat, lon); return [(x - west) / scan.cell, (z - south) / scan.cell] as const; }));
  if (scan.late) await keepRoofs(scan, scan.late, rings && mark(rings, scan.width, scan.height), south, west, city.greenAt);
  const all = buildingsOf(scan, plan, { owner: rings && owners(scan.top, rings, scan.width, scan.height, scan.cell), whole: true });
  // The tile next to it finds the others.
  const mine = all.filter((s) => { const t = tileOf(s.lat, s.lon, tile.z); return t.x === tile.x && t.y === tile.y; });
  keepFile(file, gzipSync(JSON.stringify(mine)));
  return mine;
}

/** Roofs stick out over their outlines, which are not all in their place: what is this near to one is cut off, in cells. */
const NEAR = 5;
/** An outline that has less roof than this share in it is of something that is gone. */
const STANDS = 0.5;
/** A building smaller than this, m², has its outline's walls and one height: a scan has too few points for more, and trees among them. */
const SMALL = 400;
/**
 * Which outline each cell is in, counted from 1. Their buildings get their outline's straight edges in `roof`: all of it is
 * filled, and what sticks out goes.
 */
export function owners(roof: Float32Array, rings: readonly Ring[], W: number, H: number, cell = 0.5): Int32Array {
  const of = new Int32Array(W * H);
  let edge: number[] = [];
  rings.forEach((ring, k) => {
    const x = ring.map((p) => p[0]), y = ring.map((p) => p[1]), west = Math.max(0, Math.floor(Math.min(...x))), south = Math.max(0, Math.floor(Math.min(...y)));
    const w = Math.min(W, Math.ceil(Math.max(...x))) - west, h = Math.min(H, Math.ceil(Math.max(...y))) - south;
    if (w <= 0 || h <= 0) return;
    const cells: number[] = [], tops: number[] = [];
    mark([ring.map(([a, b]) => [a - west, b - south])], w, h).forEach((is, n) => {
      const o = (south + Math.floor(n / w)) * W + west + n % w;
      if (!is || of[o]) return;
      cells.push(o);
      if (roof[o] === roof[o]) tops.push(roof[o]);
    });
    if (!cells.length || tops.length < STANDS * cells.length) return;
    const middle = tops.sort((a, b) => a - b)[tops.length >> 1], small = cells.length * cell * cell < SMALL;
    for (const o of cells) of[o] = k + 1;
    if (small) for (const o of cells) roof[o] = middle;
    else for (let from = cells.filter((o) => roof[o] === roof[o]); from.length;) {
      const next: number[] = [];
      for (const o of from) for (const q of [o - 1, o + 1, o - W, o + W]) if (of[q] === k + 1 && roof[q] !== roof[q]) { roof[q] = roof[o]; next.push(q); }
      from = next;
    }
    for (const cell of cells) edge.push(cell); // one by one: a hall has more than a call takes
  });
  const seen = Uint8Array.from(of, (v) => (v ? 1 : 0));
  for (let step = 0; step < NEAR; step++) {
    const next: number[] = [];
    for (const o of edge) for (const q of [o % W ? o - 1 : -1, o % W < W - 1 ? o + 1 : -1, o - W, o + W]) if (q >= 0 && q < of.length && !seen[q]) { seen[q] = 1; roof[q] = NaN; next.push(q); }
    edge = next;
  }
  return of;
}

interface Shape { properties: Record<string, string | null>; geometry: { coordinates: Ring[][] } | null }
/** A city's open data (Socrata), asked for by a tile's box; column: the one with the shapes; also: more of them. */
async function socrataShapes(name: string, file: string, url: string, column: string, tile: TileKey, also: string[] = []): Promise<Shape[]> {
  const b = tileBounds(tile), room = 0.002, box = [b.north + room, b.west - room, b.south - room, b.east + room].join();
  const query = new URLSearchParams({ $select: [column, ...also].join(), $where: `within_box(${column},${box})`, $limit: '50000' });
  return (JSON.parse((await cached(`scanned/${name}/${file}-${tile.z}-${tile.x}-${tile.y}.json`, `${url}?${query}`)).toString()) as { features: Shape[] }).features;
}
export const socrataOutlines = (name: string, url: string, column: string) => async (tile: TileKey): Promise<Ring[]> =>
  (await socrataShapes(name, 'outlines', url, column, tile)).flatMap((f) => f.geometry?.coordinates.map(([outer]) => outer) ?? []);

/** The year of each building by its parcel: parcel is the outlines' column with it, idOf how `years` writes it, years a file (CSV) with id and year. */
export function socrataYears(name: string, outlines: { url: string; column: string; parcel: string; idOf: (parcel: string) => string }, years: { url: string; id: string; year: string }) {
  let all: Promise<Map<string, number>> | undefined;
  const read = async () => new Map(parseCsv((await cached(`scanned/${name}/years-2026.csv`, `${years.url}?${new URLSearchParams({
    $select: `${years.id},${years.year}`, $where: `${years.year} IS NOT NULL`, $limit: '1000000',
  })}`)).toString()).flatMap((r) => { const year = Number(r[years.year]); return year > 1700 ? [[r[years.id], year] as const] : []; }));
  return async (tile: TileKey) => {
    all ??= read();
    all.catch(() => { all = undefined; }); // asked for again next time
    const known = await all, shapes = await socrataShapes(name, 'parcels', outlines.url, outlines.column, tile, [outlines.parcel]);
    const at = parcelFinder(shapes.flatMap(({ properties, geometry }): Parcel[] => geometry?.coordinates.map((rings) => ({ id: outlines.idOf(properties[outlines.parcel] ?? ''), rings })) ?? []));
    return (lat: number, lon: number) => at(lat, lon).flatMap((id) => known.get(id) ?? [])[0];
  };
}
