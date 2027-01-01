// Cities' landmarks whose model comes from outside, its mesh as it came (outsideMesh.ts): one line each here, after
// `pnpm --filter geodata measure-landmark <id>` has said where the model stands against the laser scan and ours. One
// that is off, or looks no better than the city's own, does not go in. Their records: ../provenance.json.
import { readFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { MeshoptSimplifier } from 'meshoptimizer';
import { numberOf, type CityPart, type CityReader } from './cityTiles.ts';
import { elevation } from './elevation.ts';
import { outsideParts, readOutside, type OutsideFace, type Placing } from './outsideMesh.ts';
import { cityOf, geoToLocal, localToGeo, tileBounds, type CityId, type GeoPoint, type TileKey } from './simCore.ts';
import { heights } from './solid.ts';
import { mercatorPixel } from './tiles.ts';

export interface OutsideLandmark extends Pick<Placing, 'sea' | 'turn'> {
  /** Its file: imported/tiltshift/<id>.glb.br and, for far away, <id>-small.glb.br. */
  id: string;
  /** How far to move it from the place its file names, m east and north. */
  shift?: readonly [east: number, north: number];
  /** Our ground is level at its own: the data still have the pit it was built in. */
  level?: true;
  /** Corners that its file has at a wrong height, all there are in that place, and the right one: m, x east, y up, z north of its own middle. */
  mend?: readonly (readonly [x: number, y: number, z: number, right: number])[];
}

export const LANDMARKS: Partial<Record<CityId, readonly OutsideLandmark[]>> = {
  washington: [
    { id: 'washington-dc/natural-history', sea: 5.2 }, // its dome is 15 m too far north and too wide
    { id: 'washington-dc/smithsonian-castle', sea: 9.5 }, // its towers differ, its highest is 4 m too low
    { id: 'washington-dc/national-gallery-west', sea: 3.6 },
    { id: 'washington-dc/african-american-history', sea: 4, level: true }, // 29,000 triangles, but newer than the city's model, which has nothing there
    { id: 'washington-dc/air-and-space', sea: 6.8 },
    { id: 'washington-dc/american-history', sea: 9.8 },
    { id: 'washington-dc/american-indian', sea: 3.2 },
    { id: 'washington-dc/arts-and-industries', sea: 7.1 },
    { id: 'washington-dc/commerce-building', sea: 2 },
    { id: 'washington-dc/freer-gallery', sea: 10.6 },
    { id: 'washington-dc/hirshhorn', sea: 8.3 },
    { id: 'washington-dc/holocaust-museum', sea: 12.1, shift: [-2, -1] },
    { id: 'washington-dc/library-of-congress', sea: 28.9 },
    { id: 'washington-dc/old-post-office', sea: 4.2 },
    { id: 'washington-dc/reagan-building', sea: 4.8 },
    { id: 'washington-dc/supreme-court', sea: 28, mend: [[-45, 21.42, 0, 26.23], [45, 21.42, 0, 26.23]] }, // its porticoes' ridges fell 5 m at the house, their ribs did not
    { id: 'washington-dc/treasury', sea: 11.1 },
  ],
  boston: [
    { id: 'boston/custom-house', sea: 2.8 },
    { id: 'boston/state-house', sea: 27.2 },
    { id: 'boston/fenway-park', sea: 1.6, shift: [0, -2] }, // 40,000 triangles and roofs 4 m off, but the city's is a block with windows
    { id: 'boston/boston-city-hall', sea: 5 },
    { id: 'boston/bunker-hill', sea: 25, shift: [-1, -1] },
    { id: 'boston/faneuil-hall', sea: 2.9 },
    { id: 'boston/harvard-stadium', sea: 2.4 },
    { id: 'boston/old-state-house', sea: 8.6 },
    { id: 'boston/quincy-market', sea: 1.4 },
    { id: 'boston/trinity-church', sea: 1.7 },
  ],
};

/** Where a file of the library is, packed: as it came, but for that. */
export const packedOf = (id: string) => new URL(`../../../asset-pipeline/models/imported/tiltshift/${id}.glb.br`, import.meta.url);
export const fileOf = (id: string) => brotliDecompressSync(readFileSync(packedOf(id)));

/** Its faces, mended where its line says so. */
export function mended(faces: readonly OutsideFace[], { mend = [] }: Pick<OutsideLandmark, 'mend'>): readonly OutsideFace[] {
  if (!mend.length) return faces;
  const right = (q: OutsideFace['p'][number]) => mend.find(([x, y, z]) => Math.hypot(x - q[0], y - q[1], z - q[2]) < 0.01)?.[3] ?? q[1];
  return faces.map((f) => ({ ...f, p: f.p.map((q) => [q[0], right(q), q[2]]) as unknown as OutsideFace['p'] }));
}

/** Its own ground's side of a cell, m, and how much of a building has to stand in it to be the same one. */
const CELL = 1;
export const MOST = 0.5;
/** What is lower than this is a terrace or stairs, m: no building of the city's goes for it. */
export const LOW = 2.5;

export interface Standing { /** How high its own ground is over its foot, m. */ down: number; parts: CityPart[]; centre: GeoPoint; /** Of a building's cells, the share that stands where this does. */ covers: (part: CityPart) => number; /** The highest of it at a place, m from its foot; NaN: nothing. */ top: (at: GeoPoint) => number }
/** A landmark's parts, and where they stand. */
export async function standing(l: OutsideLandmark, read = fileOf): Promise<Standing> {
  const near = readOutside(read(l.id)), far = readOutside(read(`${l.id}-small`));
  if (!near.location) throw new Error(`${l.id}: its file names no place`);
  const { lat, lon } = near.location, [east, north] = l.shift ?? [0, 0];
  const at = { lat: lat + north / 110990, lon: lon + east / (111320 * Math.cos(lat * Math.PI / 180)), elevation: 0 };
  const [ground] = await Promise.all([l.level ? () => l.sea : groundRound(at, near.faces), MeshoptSimplifier.ready]);
  const { parts, down } = outsideParts(mended(near.faces, l), mended(far.faces, l), { ...l, at, ground, lot: numberOf(l.id) }), centre = parts[0].centre;
  const grid = roofs(parts, centre);
  const top = (p: GeoPoint) => { const [x, z] = geoToLocal(centre, p.lat, p.lon); return grid.at(x, z); };
  const covers = (part: CityPart) => {
    const own = roofs([part], part.centre), [dx, dz] = geoToLocal(centre, part.centre.lat, part.centre.lon);
    let all = 0, on = 0;
    for (const [x, z] of own.cells()) { all++; if (grid.at(x + dx, z + dz) > LOW + down) on++; }
    return on / (all || 1);
  };
  return { down, parts, centre, covers, top };
}

/** Our ground this far apart, m, and at this zoom, as in steep.ts, for all of a model. */
const STEP = 4, ZOOM = 15;
async function groundRound(at: GeoPoint, faces: readonly OutsideFace[]): Promise<Placing['ground']> {
  const reach = faces.reduce((m, { p }) => p.reduce((n, [x, , z]) => Math.max(n, Math.hypot(x, z)), m), 0), n = Math.ceil(reach / STEP) + 1, side = 2 * n + 1;
  const heights = await Promise.all(Array.from({ length: side * side }, (_, i) => elevation(ZOOM, ...mercatorPixel(...localToGeo(at, (i % side - n) * STEP, (Math.floor(i / side) - n) * STEP), ZOOM))));
  return (x, z) => {
    const u = x / STEP + n, v = z / STEP + n, i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j, h = (a: number, b: number) => heights[(j + b) * side + i + a];
    return (1 - t) * ((1 - s) * h(0, 0) + s * h(1, 0)) + t * ((1 - s) * h(0, 1) + s * h(1, 1));
  };
}

/** The highest of some parts over each cell. */
function roofs(parts: readonly CityPart[], centre: GeoPoint) {
  const all = parts.filter((p) => p.centre === centre).flatMap(({ solid }) => solid.triangles.map((t) => t.map((i) => solid.points[i])));
  const [x0, x1, z0, z1] = all.flat().reduce(([a, b, c, d], [x, , z]) => [Math.min(a, x), Math.max(b, x), Math.min(c, z), Math.max(d, z)], [Infinity, -Infinity, Infinity, -Infinity]);
  const width = Math.max(1, Math.ceil((x1 - x0) / CELL)), height = Math.max(1, Math.ceil((z1 - z0) / CELL)), top = heights(all, x0, z0, width, height, CELL);
  return {
    at(x: number, z: number) { const i = Math.floor((x - x0) / CELL), j = Math.floor((z - z0) / CELL); return i < 0 || j < 0 || i >= width || j >= height ? NaN : top[j * width + i]; },
    * cells(): Generator<[x: number, z: number]> { for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) if (top[j * width + i] === top[j * width + i]) yield [x0 + (i + 0.5) * CELL, z0 + (j + 0.5) * CELL]; },
  };
}

/** A landmark's line in the list. */
export const landmarkLine = (id: string) => Object.values(LANDMARKS).flat().find((l) => l.id === id);

/** Cells this wide say where a landmark stands, m: a gate narrower than this shuts its yard. What is lower than TREE over its ground is ground, where trees may stand. */
const PLOT = 4, TREE = 1;
const plots = new Map<string, { at: GeoPoint; rows: readonly [x0: number, x1: number, z: number][] }>();
/** Where no tree stands for a landmark: under it and in what it encloses, a stadium's field or a yard. Strips PLOT wide, m from its place. */
function plotOf(l: OutsideLandmark) {
  let plot = plots.get(l.id);
  if (plot) return plot;
  const { faces, location } = readOutside(fileOf(l.id)), [east, north] = l.shift ?? [0, 0];
  if (!location) throw new Error(`${l.id}: its file names no place`);
  const rows = closedRows(faces);
  plots.set(l.id, plot = { at: { lat: location.lat + north / 110990, lon: location.lon + east / (111320 * Math.cos(location.lat * Math.PI / 180)), elevation: 0 }, rows });
  return plot;
}
export function closedRows(faces: readonly OutsideFace[]): [x0: number, x1: number, z: number][] {
  const n = Math.ceil(faces.reduce((m, { p }) => p.reduce((k, [x, , z]) => Math.max(k, Math.abs(x), Math.abs(z)), m), 0) / PLOT) + 2, side = 2 * n, fine = 4;
  const top = heights(faces.map((f) => f.p), -n * PLOT, -n * PLOT, side * fine, side * fine, PLOT / fine), open = new Uint8Array(side * side), stands = new Uint8Array(side * side);
  top.forEach((y, o) => { if (y > TREE) stands[Math.floor(Math.floor(o / (side * fine)) / fine) * side + Math.floor(o % (side * fine) / fine)] = 1; });
  for (const todo = [0]; todo.length;) {
    const o = todo.pop()!;
    if (open[o] || stands[o]) continue;
    open[o] = 1;
    const i = o % side;
    if (i > 0) todo.push(o - 1);
    if (i < side - 1) todo.push(o + 1);
    if (o >= side) todo.push(o - side);
    if (o < side * (side - 1)) todo.push(o + side);
  }
  // A wall less than half a metre into a cell covers no middle there, and a trunk has its thickness: a metre past what stands is its own too. After the yards, whose gates stay as wide.
  top.forEach((y, o) => { if (y > TREE) for (const k of [-1, 0, 1]) for (const m of [-1, 0, 1]) open[Math.floor((Math.floor(o / (side * fine)) + k) / fine) * side + Math.floor((o % (side * fine) + m) / fine)] = 0; });
  const rows: [number, number, number][] = [];
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) if (!open[j * side + i]) { const from = i; while (i < side && !open[j * side + i]) i++; rows.push([(from - n) * PLOT, (i - n) * PLOT, (j - n) * PLOT]); }
  return rows;
}
/** The same of all landmarks near a tile, as shapes in its units, as the map's buildings are (treeClearings.ts). */
export function landmarkPlots(tile: TileKey, extent: number): [x: number, y: number][][][] {
  const city = cityOf(tile), b = tileBounds(tile);
  const unit = (at: GeoPoint, x: number, z: number): [number, number] => { const [lat, lon] = localToGeo(at, x, z); return [(lon - b.west) / (b.east - b.west) * extent, (b.north - lat) / (b.north - b.south) * extent]; };
  return (city && LANDMARKS[city] || []).map(plotOf).filter(({ at }) => at.lat > b.south - REACH && at.lat < b.north + REACH && at.lon > b.west - REACH && at.lon < b.east + REACH)
    .flatMap(({ at, rows }) => rows.map(([x0, x1, z]) => [[unit(at, x0, z), unit(at, x1, z), unit(at, x1, z + PLOT), unit(at, x0, z + PLOT)]]));
}

const made = new Map<string, Promise<Standing>>();
/** No landmark reaches farther from its middle, degrees. */
const REACH = 0.004;
/** A city's buildings with its landmarks from outside in the stead of its own. One made by hand stays. */
export const withLandmarks = (city: CityId, read: CityReader): CityReader => async function* (tile) {
  const b = tileBounds(tile), here: Standing[] = [];
  for (const l of LANDMARKS[city] ?? []) {
    let own = made.get(l.id);
    if (!own) made.set(l.id, own = standing(l));
    const it = await own, { lat, lon } = it.centre;
    if (lat > b.south - REACH && lat < b.north + REACH && lon > b.west - REACH && lon < b.east + REACH) here.push(it);
  }
  for (const { parts } of here) yield* parts;
  for await (const part of read(tile)) if (part.bridge || part.whole || !here.some((l) => l.covers(part) > MOST)) yield part;
};
