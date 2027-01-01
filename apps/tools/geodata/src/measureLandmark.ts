// How landmarks' models from outside (place/outsideLandmarks.ts) stand against the laser scan and the city's own: place,
// outline and heights, what they would stand in the stead of, and what they cost. Run it before one goes into the list:
// the library's places and heights can be metres off. It prints the line for the list, or why there is none.
//   pnpm --filter geodata measure-landmark washington-dc/hirshhorn washington-dc/treasury ...
//   ... --library D:/dev/flight-simulator/data/tiltshift/glb    from the library, for those whose files are not copied yet
//   ... --take    copies the files of those taken, packed, to where the list reads them
//   ... --pictures C:/tmp/heights    of each: the scan, the model, the city's own; then model less own, scan less model
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { brotliCompressSync, constants } from 'node:zlib';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { help } from '../../../../scripts/help.ts';
import { PLACES_DIR } from './paths.ts';
import { CITY_SOURCES } from './place/cities.ts';
import { localPlace, type CityPart } from './place/cityTiles.ts';
import { landOf } from './place/deckCheck.ts';
import { readScan } from './place/lidar.ts';
import { fileOf, landmarkLine, packedOf, LOW, MOST, standing } from './place/outsideLandmarks.ts';
import { readOutside } from './place/outsideMesh.ts';
import { cityOf, geoToLocal, tileName, tileOf, WORLD_BUILDING_ZOOM, type CityId, type GeoPoint } from './place/simCore.ts';
import { facesOf, heights } from './place/solid.ts';

help(import.meta.url);

/** What a model has to be like to be taken: of both outlines the share in common, the roofs' middle distance from the scan's and the difference of the highest, m, and its triangles near by. */
const ACCEPT = { outline: 0.75, roofs: 2.5, top: 5, triangles: 25_000 };
/** The laser scan of each city, and whether it marks its buildings; origin: areas are counted from there. */
const SCANS: Partial<Record<CityId, { scan: string; unmarked?: true; origin: GeoPoint }>> = {
  washington: { scan: 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/USGS_LPC_MD_VA_Sandy_NCR_2014_LAS_2015/', unmarked: true, origin: { lat: 38.89, lon: -77.03, elevation: 0 } },
  boston: { scan: 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/MA_CentralEastern_1_2021/', origin: { lat: 42.35, lon: -71.07, elevation: 0 } },
};
/** Looked at this far round it, so far off its place, and the scan's roofs this far from it are its own, m. */
const ROUND = 30, OFF = 6, NEAR = 6;

const { values: args, positionals: ids } = parseArgs({ allowPositionals: true, options: { library: { type: 'string' }, pictures: { type: 'string' }, take: { type: 'boolean' } } });
if (!ids.length) throw new Error('usage: measure-landmark <city>/<name> ... [--library DIR] [--take] [--pictures DIR]');
const read = args.library ? (name: string) => readFileSync(join(args.library!, `${name}.glb`)) : fileOf;
const middle = (v: number[], share = 0.5) => v.sort((a, b) => a - b)[Math.floor(v.length * share)] ?? NaN;
const m = (v: number) => v.toFixed(1), kb = (v: number) => `${(v / 1024).toFixed(0)} kB`;
type Top = Float32Array;

await MeshoptSimplifier.ready;
const lines: string[] = [];
for (const id of ids) try { await measure(id); } catch (err) { console.log(`${id}: NOT TAKEN, ${err instanceof Error ? err.message : String(err)}`); }
console.log(`\nFor the list (${lines.length} of ${ids.length}):\n${lines.join('\n')}`);

async function measure(id: string) {
  const { faces, location } = readOutside(read(id));
  if (!location) throw new Error('its file names no place');
  const place = { ...location, elevation: 0 }, tile = tileOf(place.lat, place.lon, WORLD_BUILDING_ZOOM), city = cityOf(tile), known = city && SCANS[city];
  if (!known) throw new Error('no scan known there');
  const { origin, ...how } = known;

  // Everything over cells of 1 m, from the south-west of a square round it.
  const [cx, cz] = geoToLocal(origin, place.lat, place.lon).map(Math.round), reach = faces.reduce((n, { p }) => p.reduce((k, [x, , z]) => Math.max(k, Math.abs(x), Math.abs(z)), n), 0);
  const side = Math.ceil(reach + ROUND), wide = 2 * side, middleOf = { ...localPlace(origin, cx, cz), elevation: 0 }, [ox, oz] = geoToLocal(middleOf, place.lat, place.lon);
  const scan = await readScan({ name: id, credit: '', origin, area: { west: cx - side, south: cz - side, east: cx + side, north: cz + side }, ...how, rest: { name: '' }, zones: [] });
  // The highest within a metre: the scan's points lie farther apart than its cells.
  const roof: Top = new Float32Array(wide * wide).fill(NaN);
  for (let j = 0; j < scan.height; j++) for (let i = 0; i < scan.width; i++) {
    const y = scan.top[j * scan.width + i];
    if (y === y) for (let b = Math.max(0, (j >> 1) - 1); b <= Math.min(wide - 1, (j + 1) >> 1); b++) for (let a = Math.max(0, (i >> 1) - 1); a <= Math.min(wide - 1, (i + 1) >> 1); a++) if (!(roof[b * wide + a] >= y)) roof[b * wide + a] = y;
  }
  const topOf = (triangles: Parameters<typeof heights>[0]) => heights(triangles, -side, -side, wide, wide, 1).map((y) => (y > LOW ? y : NaN));
  const model = topOf(faces.map(({ p }) => p.map(([x, y, z]) => [x + ox, y, z + oz] as const)));
  const close = new Uint8Array(wide * wide);
  model.forEach((y, o) => { if (y === y) for (let j = -NEAR; j <= NEAR; j++) for (let i = -NEAR; i <= NEAR; i++) close[o + j * wide + i] = 1; });
  function against(top: Top, dx = 0, dz = 0) {
    const up: number[] = [];
    let both = 0, either = 0;
    for (let z = OFF; z < wide - OFF; z++) for (let x = OFF; x < wide - OFF; x++) {
      const o = z * wide + x, s = roof[o], y = top[(z - dz) * wide + x - dx], there = s === s && close[o];
      if (y !== y && !there) continue;
      either++;
      if (y === y && there) { both++; up.push(s - y); }
    }
    const high = middle(up);
    return { outline: both / (either || 1), high, off: middle(up.map((v) => Math.abs(v - high))), most: middle(up.map((v) => Math.abs(v - high)), 0.9) };
  }
  const at = against(model);
  let best = { dx: 0, dz: 0, ...at };
  for (let dz = -OFF; dz <= OFF; dz++) for (let dx = -OFF; dx <= OFF; dx++) { const a = against(model, dx, dz); if (a.outline > best.outline + 0.01) best = { dx, dz, ...a }; }
  // Its highest, against the scan's in its own outline; one in a hundred of the cells may be higher, a mast or a crane.
  const highest = middle([...model].filter((y) => y === y), 0.99) + best.high - middle([...roof].filter((y, o) => y === y && model[o] === model[o]), 0.99);

  // Built after the scan: nothing there to stand against, so on our ground.
  const land = landOf(middleOf, (kind, key) => { const file = join(PLACES_DIR, 'tiles', kind, `${tileName(key)}.bin`); return existsSync(file) ? readFileSync(file) : undefined; });
  const fresh = best.outline < 0.02, sea = fresh ? middle([...model].flatMap((y, o) => (y === y ? [land(o % wide - side, Math.floor(o / wide) - side)] : []))) : best.high;

  const line = { ...landmarkLine(id), id, sea: +sea.toFixed(1), ...((best.dx || best.dz) && { shift: [best.dx, best.dz] as const }) };
  const own = await standing(line, read), cost = costOf(own.parts), gone: CityPart[] = [], stays: string[] = [];
  for await (const part of CITY_SOURCES[city].own(tile)) {
    if (part.bridge) continue;
    const [x, z] = geoToLocal(middleOf, part.centre.lat, part.centre.lon);
    if (Math.hypot(x, z) > reach + 200) continue;
    const share = own.covers(part);
    if (share > MOST) gone.push(part); else if (share > 0.05) stays.push(`${Math.round(100 * share)} % of lot ${part.lot}`);
  }
  const tops = topOf(gone.flatMap(({ solid, centre }) => { const [x0, z0] = geoToLocal(middleOf, centre.lat, centre.lon); return solid.triangles.map((t) => t.map((i) => { const [x, y, z] = solid.points[i]; return [x + x0, y, z + z0] as const; })); }));
  const was = against(tops), before = costOf(gone);
  const [fx, fz] = geoToLocal(middleOf, own.centre.lat, own.centre.lon), lifted = land(fx, fz) + own.down - line.sea;

  // The scan sees no roof under a tree or of glass, so the city's own outline does as well.
  let both = 0, either = 0;
  tops.forEach((y, o) => { const is = y === y, there = model[o] === model[o]; if (is && there) both++; if (is || there) either++; });
  const same = both / either || 0, outline = Math.max(best.outline, same);
  const bad = fresh && !gone.length ? [cost.near > ACCEPT.triangles && `${cost.near} triangles`, stays.length && 'a building in its way'].filter(Boolean) : [
    outline < ACCEPT.outline && `outline ${Math.round(100 * outline)} %`, best.off > ACCEPT.roofs && `roofs ${m(best.off)} m off`,
    Math.abs(highest) > ACCEPT.top && `its top ${m(Math.abs(highest))} m too ${highest > 0 ? 'high' : 'low'}`, cost.near > ACCEPT.triangles && `${cost.near} triangles`, !gone.length && 'stands for no building of the city\'s',
  ].filter(Boolean);
  const say = (a: ReturnType<typeof against>) => `outline ${Math.round(100 * a.outline)} %, roofs ${m(a.off)} m off (nine in ten within ${m(a.most)} m)`;
  console.log(`${id}: ${bad.length ? `NOT TAKEN, ${bad.join(', ')}` : fresh ? 'taken, with nothing in the scan to stand against: look at it' : 'taken'}`);
  console.log(`  model:  ${say(best)}, top ${m(highest)} m, moved ${best.dx}, ${best.dz} m, its ground ${m(sea)} m over the sea; ${cost.near} triangles near, ${cost.far} far, ${kb(cost.bytes)}, ${own.parts.length} parts; the game's ground lifts it ${m(lifted)} m`);
  console.log(`  city's: ${gone.length ? `${say(was)}, the model's outline ${Math.round(100 * same)} % of its` : 'none'}; ${before.near} near, ${before.far} far, ${kb(before.bytes)}, ${gone.length} buildings${stays.length ? `; stay: ${stays.join(', ')}` : ''}`);
  if (!bad.length) lines.push(`    { id: '${id}', sea: ${line.sea}${line.shift ? `, shift: [${line.shift.join(', ')}]` : ''} },`);
  if (!bad.length && args.take && args.library) for (const name of [id, `${id}-small`]) {
    const to = packedOf(name);
    mkdirSync(new URL('.', to), { recursive: true });
    writeFileSync(to, brotliCompressSync(readFileSync(join(args.library, `${name}.glb`)), { params: { [constants.BROTLI_PARAM_LGWIN]: 24 } }));
  }
  if (args.pictures) await picture(join(args.pictures, `${id.replace('/', '-')}.png`), wide, roof, model.map((y) => y + best.high), tops.map((y) => y + was.high));
}

function costOf(parts: readonly CityPart[]) {
  return parts.reduce(({ near, far, bytes }, p) => {
    const { points, faces, own } = facesOf(p.solid, p), count = (from: number, to: number) => faces.slice(from, to).reduce((n, f) => n + f.corners.length / 3, 0);
    return { near: near + count(0, own), far: far + count(own, faces.length), bytes: bytes + 22 + 6 * points.length + faces.reduce((n, f) => n + 6 + 2 * f.corners.length, 0) };
  }, { near: 0, far: 0, bytes: 0 });
}

async function picture(file: string, wide: number, roof: Top, model: Top, city: Top) {
  mkdirSync(join(file, '..'), { recursive: true });
  const out = Buffer.alloc(5 * wide * wide * 3), low = middle([...roof].filter((y) => y === y), 0.02) - 10, high = middle([...roof].filter((y) => y === y), 0.995);
  const grey = (v: number) => Array<number>(3).fill((v - low) / (high - low)), differs = (v: number) => [1 + v / 8, 1 - Math.abs(v) / 8, 1 - v / 8];
  ([[roof, grey], [model, grey], [city, grey], [model.map((y, o) => y - city[o]), differs], [roof.map((y, o) => y - model[o]), differs]] as const).forEach(([top, colour], n) => top.forEach((y, o) => {
    out.set(y === y ? colour(y).map((c) => 255 * Math.max(0, Math.min(1, c))) : [20, 30, 90], 3 * ((wide - 1 - Math.floor(o / wide)) * 5 * wide + n * wide + o % wide));
  }));
  await sharp(out, { raw: { width: 5 * wide, height: wide, channels: 3 } }).png().toFile(file);
}
