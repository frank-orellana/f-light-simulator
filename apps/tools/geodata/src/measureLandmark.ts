// How a landmark's model from outside (place/outsideLandmarks.ts) stands against the laser scan and the city's own model:
// size, turn, place and height, what it would stand in the stead of, and what it costs. Run before one goes into the list,
// as the library's places and heights can be metres off:
//   pnpm --filter geodata measure-landmark washington-dc/natural-history          how it stands, and its `foot` for the list
//   ... --library D:/dev/flight-simulator/data/tiltshift/glb                       from the library, before its file is copied
//   ... --picture C:/tmp/heights.png          the scan, the model, the city's own; then model less own, scan less model
//   ... --shift 0,-1.5 --turn 0.4                                                  placed otherwise, m and degrees
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { PLACES_DIR } from './paths.ts';
import { CITY_SOURCES } from './place/cities.ts';
import { localPlace, type CityPart } from './place/cityTiles.ts';
import { landOf } from './place/deckCheck.ts';
import { readScan } from './place/lidar.ts';
import { landmarkLine, LOW, standing } from './place/outsideLandmarks.ts';
import { cityOf, geoToLocal, tileName, tileOf, WORLD_BUILDING_ZOOM } from './place/simCore.ts';
import { facesOf } from './place/solid.ts';

const { values: args, positionals: [id] } = parseArgs({ allowPositionals: true, options: { library: { type: 'string' }, shift: { type: 'string' }, turn: { type: 'string' }, picture: { type: 'string' } } });
if (!id) throw new Error('usage: measure-landmark <city>/<name> [--library DIR] [--shift east,north] [--turn degrees]');
/** The laser scan of each city, and whether it marks its buildings. */
const SCANS: Record<string, { scan: string; unmarked?: true }> = {
  washington: { scan: 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/USGS_LPC_MD_VA_Sandy_NCR_2014_LAS_2015/', unmarked: true },
  boston: { scan: 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/MA_CentralEastern_1_2021/' },
};
/** Looked at this far round it, and so far off its place, m. */
const ROUND = 30, OFF = 8;

const [east = 0, north = 0] = args.shift?.split(',').map(Number) ?? [], line = { ...landmarkLine(id) ?? { id }, ...(args.shift && { shift: [east, north] as const }), ...(args.turn && { turn: +args.turn * Math.PI / 180 }), foot: undefined };
const library = args.library, own = standing(line, library ? (name) => readFileSync(join(library, `${name}.glb`)) : undefined);
const tile = tileOf(own.centre.lat, own.centre.lon, WORLD_BUILDING_ZOOM), city = cityOf(tile);
if (!city || !SCANS[city]) throw new Error(`no scan known for ${id}`);

const reach = own.parts.reduce((m, p) => p.solid.points.reduce((n, [x, , z]) => Math.max(n, Math.abs(x), Math.abs(z)), m), 0), side = 10 * Math.ceil((reach + ROUND) / 10);
const origin = { lat: own.centre.lat, lon: own.centre.lon, elevation: 0 }, area = { west: -side, south: -side, east: side, north: side };
const scan = await readScan({ name: id, credit: '', origin, area, ...SCANS[city], rest: { name: '' }, zones: [] });
const land = landOf(origin, (kind, key) => { const file = join(PLACES_DIR, 'tiles', kind, `${tileName(key)}.bin`); return existsSync(file) ? readFileSync(file) : undefined; });
/** The scan's highest within a metre: its points lie farther apart than its cells. */
const roof = (x: number, z: number) => {
  const i = Math.floor((x + side) / scan.cell), j = Math.floor((z + side) / scan.cell), by = Math.round(1 / scan.cell);
  let high = NaN;
  for (let b = j - by; b <= j + by; b++) for (let a = i - by; a <= i + by; a++) { const y = a < 0 || b < 0 || a >= scan.width ? NaN : scan.top[b * scan.width + a] ?? NaN; if (y === y && !(high >= y)) high = y; }
  return high;
};
const middle = (v: number[], share = 0.5) => v.sort((a, b) => a - b)[Math.floor(v.length * share)] ?? NaN;

type Top = (x: number, z: number) => number;
/** What of the scan's roofs and of a model's are in one place, and how much higher the scan's are. */
function against(top: Top, dx = 0, dz = 0) {
  const up: number[] = [];
  let both = 0, either = 0;
  for (let z = -side + 10; z < side - 10; z++) for (let x = -side + 10; x < side - 10; x++) {
    const s = roof(x + 0.5, z + 0.5), m = top(x + 0.5 - dx, z + 0.5 - dz), is = m > LOW, there = s === s && near(x, z);
    if (!is && !there) continue;
    either++;
    if (is && there) { both++; up.push(s - m); }
  }
  const high = middle(up);
  return { overlap: both / (either || 1), high, off: middle(up.map((v) => Math.abs(v - high))), most: middle(up.map((v) => Math.abs(v - high)), 0.9) };
}
const height: Top = (x, z) => own.top({ ...localPlace(own.centre, x, z), elevation: 0 });
/** Whether the model stands within some metres of a place: neighbours are not its fault. */
const NEAR = 6, close = new Uint8Array(4 * side * side);
for (let z = 0; z < 2 * side; z++) for (let x = 0; x < 2 * side; x++) if (height(x - side + 0.5, z - side + 0.5) > LOW) {
  for (let j = Math.max(0, z - NEAR); j <= Math.min(2 * side - 1, z + NEAR); j++) for (let i = Math.max(0, x - NEAR); i <= Math.min(2 * side - 1, x + NEAR); i++) close[j * 2 * side + i] = 1;
}
const near = (x: number, z: number) => !!close[Math.floor(z + side) * 2 * side + Math.floor(x + side)];
const table = (fn: Top) => { const t = new Float32Array(4 * side * side); for (let z = 0; z < 2 * side; z++) for (let x = 0; x < 2 * side; x++) t[z * 2 * side + x] = fn(x - side + 0.5, z - side + 0.5); return (x: number, z: number) => t[Math.floor(z + side) * 2 * side + Math.floor(x + side)] ?? NaN; };

const top = table(height), is = against(top);
let best = { dx: 0, dz: 0, ...is };
for (let dz = -OFF; dz <= OFF; dz++) for (let dx = -OFF; dx <= OFF; dx++) { const a = against(top, dx, dz); if (a.overlap - a.off / 20 > best.overlap - best.off / 20) best = { dx, dz, ...a }; }
const say = (a: ReturnType<typeof against>) => `outlines ${(100 * a.overlap).toFixed(0)} % the same, roofs ${a.off.toFixed(1)} m off (nine in ten within ${a.most.toFixed(1)} m)`;
console.log(`${id}, against the scan: ${say(is)}; its ground at ${is.high.toFixed(1)} m from the sea`);
console.log(`  best ${best.dx} m east, ${best.dz} m north: ${say(best)}`);

// The game's ground at its foot: the lowest is what it is placed by, and nowhere may its walls end over it.
let low = { x: 0, z: 0, y: Infinity }, gap = { x: 0, z: 0, by: -Infinity };
const bottoms = new Map<string, number>();
for (const { solid } of own.parts) for (const t of solid.triangles) for (const [x, y, z] of t.map((i) => solid.points[i])) { const at = `${Math.round(x)},${Math.round(z)}`; bottoms.set(at, Math.min(y, bottoms.get(at) ?? Infinity)); }
for (const at of bottoms.keys()) {
  const [x, z] = at.split(',').map(Number), y = land(x, z);
  let bottom = Infinity;
  for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) bottom = Math.min(bottom, bottoms.get(`${x + i},${z + j}`) ?? Infinity);
  if (y < low.y) low = { x, z, y };
  const edge = [[-3, 0], [3, 0], [0, -3], [0, 3]].some(([i, j]) => { const v = top(x + i, z + j); return v !== v; });
  if (edge && bottom + is.high - y > gap.by && bottom < LOW) gap = { x, z, by: bottom + is.high - y };
}
console.log(`  the game's lowest ground under it: ${low.y.toFixed(1)} m, so  foot: [${low.x}, ${low.z}, ${(is.high - low.y).toFixed(1)}]; its walls end at most ${gap.by.toFixed(1)} m over the ground (${gap.x}, ${gap.z})`);

// The city's own.
await MeshoptSimplifier.ready;
const cost = (parts: readonly CityPart[]) => parts.reduce(({ near, far, bytes }, p) => {
  const { points, faces, own } = facesOf(p.solid, p), count = (from: number, to: number) => faces.slice(from, to).reduce((n, f) => n + f.corners.length / 3, 0);
  return { near: near + count(0, own), far: far + count(own, faces.length), bytes: bytes + 22 + 6 * points.length + faces.reduce((n, f) => n + 6 + 2 * f.corners.length, 0) };
}, { near: 0, far: 0, bytes: 0 });
const tell = (what: string, parts: readonly CityPart[]) => { const c = cost(parts); console.log(`  ${what}: ${c.near} triangles near by, ${c.far} far away, ${(c.bytes / 1024).toFixed(0)} kB before packing, ${parts.length} parts`); };
const gone: CityPart[] = [];
for await (const part of CITY_SOURCES[city].own(tile)) {
  if (part.bridge) continue;
  const [x, z] = geoToLocal(own.centre, part.centre.lat, part.centre.lon);
  if (Math.hypot(x, z) > reach + 150) continue;
  const share = own.covers(part);
  if (share > 0.5) gone.push(part);
  else if (share > 0.03) console.log(`  stays, with ${(100 * share).toFixed(0)} % of it in the model: lot ${part.lot}, ${Math.round(x)} m east, ${Math.round(z)} m north`);
}
tell('the model', own.parts);
tell(`the city's own (lots ${gone.map((p) => p.lot).join(', ')})`, gone);
const tops = new Float32Array(4 * side * side).fill(NaN);
for (const part of gone) {
  const [x0, z0] = geoToLocal(own.centre, part.centre.lat, part.centre.lon), t = standingTop(part);
  for (let z = 0; z < 2 * side; z++) for (let x = 0; x < 2 * side; x++) { const v = t(x - side + 0.5 - x0, z - side + 0.5 - z0), o = z * 2 * side + x; if (v > LOW && !(tops[o] >= v)) tops[o] = v; }
}
const cityIs = against((x, z) => tops[Math.floor(z + side) * 2 * side + Math.floor(x + side)] ?? NaN), cityHigh = cityIs.high;
if (gone.length) console.log(`  the city's own against the scan: ${say(cityIs)}`);

if (args.picture) {
  const wide = 2 * side, out = Buffer.alloc(5 * wide * wide * 3), over = is.high;
  const put = (at: number, height: (x: number, z: number) => number, colour: (v: number) => number[]) => {
    for (let z = 0; z < wide; z++) for (let x = 0; x < wide; x++) { const v = height(x - side + 0.5, z - side + 0.5); out.set(v === v ? colour(v).map((c) => 255 * Math.max(0, Math.min(1, c))) : [20, 30, 90], 3 * ((wide - 1 - z) * 5 * wide + at * wide + x)); }
  };
  const model: Top = (x, z) => { const y = top(x, z); return y > LOW ? y + over : NaN; }, city: Top = (x, z) => tops[Math.floor(z + side) * wide + Math.floor(x + side)] + cityHigh;
  const grey = (v: number) => [v / 60, v / 60, v / 60], differs = (v: number) => [1 + v / 8, 1 - Math.abs(v) / 8, 1 - v / 8];
  put(0, roof, grey); put(1, model, grey); put(2, city, grey); put(3, (x, z) => model(x, z) - city(x, z), differs); put(4, (x, z) => roof(x, z) - model(x, z), differs);
  await sharp(out, { raw: { width: 5 * wide, height: wide, channels: 3 } }).png().toFile(args.picture);
}

function standingTop(part: CityPart): Top {
  const all = part.solid.triangles.map((t) => t.map((i) => part.solid.points[i])).filter(([a, b, c]) => Math.abs((b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2])) > 1e-6);
  return (x, z) => all.reduce((best, [a, b, c]) => {
    const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]), u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det, v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det;
    if (u < 0 || v < 0 || u + v > 1) return best;
    const y = u * a[1] + v * b[1] + (1 - u - v) * c[1];
    return best >= y ? best : y;
  }, NaN);
}
