// Buildings measured from a laser scan, for an airport that no open model has. Run by hand; what it
// writes is in Git, and place/cityTiles.ts puts it in the tiles:
//   pnpm scan-buildings logan     scans/logan.json (what is where) -> scans/logan.solids.json
// The scans are the USGS's (3DEP, public domain), in Entwine point tiles; a few hundred MB, kept in the build cache.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import earcut from 'earcut';
import { createLazPerf } from 'laz-perf';
import { BUILD_CACHE } from './paths.ts';
import { fillHoles, roofSolid } from './place/scannedRoofs.ts';
import { geoToLocal } from './place/simCore.ts';
import type { Solid } from './place/solid.ts';
import { cached } from './place/tiles.ts';
import { PASSENGER_BRIDGE, type ScannedBuilding, type ScanPlan } from './place/scanned.ts';

const name = process.argv[2];
if (!name) throw new Error('usage: scan-buildings <name of a file in scans/>');
const at = (file: string) => fileURLToPath(new URL(`../scans/${file}`, import.meta.url));
const plan = JSON.parse(readFileSync(at(`${name}.json`), 'utf8')) as ScanPlan;
const { origin, area } = plan, CELL = 0.5, W = (area.east - area.west) / CELL, H = (area.north - area.south) / CELL;
const project = plan.scan.replace(/\/$/, '').split('/').pop()!;

const R = 6378137, DEG = 180 / Math.PI, mx = (lon: number) => R * lon / DEG, my = (lat: number) => R * Math.log(Math.tan(Math.PI / 4 + lat / DEG / 2));
const reach = [geoToLocal({ ...origin, elevation: 0 }, origin.lat + 0.01, origin.lon + 0.01)][0];
const lonAt = (x: number) => origin.lon + x / reach[0] * 0.01, latAt = (z: number) => origin.lat + z / reach[1] * 0.01;
const box = [mx(lonAt(area.west - 20)), my(latAt(area.south - 20)), mx(lonAt(area.east + 20)), my(latAt(area.north + 20))];

/** The scan's files over the area. */
async function files(): Promise<string[]> {
  const get = async (path: string) => JSON.parse((await cached(`lidar/${project}/${path}`, `${plan.scan}${path}`)).toString());
  const { bounds } = await get('ept.json') as { bounds: number[] }, side = bounds[3] - bounds[0], found: string[] = [];
  const read = async (from: string): Promise<void> => {
    for (const [key, count] of Object.entries(await get(`ept-hierarchy/${from}.json`) as Record<string, number>)) {
      const [d, x, y] = key.split('-').map(Number), s = side / 2 ** d, a = bounds[0] + x * s, b = bounds[1] + y * s;
      if (d > (plan.depth ?? Infinity)) continue;
      if (a > box[2] || a + s < box[0] || b > box[3] || b + s < box[1]) continue;
      if (count > 0) found.push(key); else if (count < 0 && key !== from) await read(key);
    }
  };
  await read('0-0-0-0');
  return found;
}

const roof = new Float32Array(W * H).fill(NaN), sum = new Float32Array(W * H), hits = new Uint16Array(W * H);
async function readScan() {
  const laz = await createLazPerf(), keys = await files();
  let next = 0;
  const work = async () => {
    while (next < keys.length) {
      const key = keys[next++], buf = await cached(`lidar/${project}/${key}.laz`, `${plan.scan}ept-data/${key}.laz`);
      const from = laz._malloc(buf.length), zip = new laz.LASZip();
      laz.HEAPU8.set(buf, from);
      zip.open(from, buf.length);
      const to = laz._malloc(zip.getPointLength()), size = zip.getPointLength(), wide = zip.getPointFormat() >= 6;
      const scale = [131, 139, 147].map((o) => buf.readDoubleLE(o)), shift = [155, 163, 171].map((o) => buf.readDoubleLE(o));
      for (let n = zip.getCount(); n > 0; n--) {
        zip.getPoint(to);
        const d = new DataView(laz.HEAPU8.buffer, to, size), kind = wide ? d.getUint8(16) : d.getUint8(15) & 31;
        if (kind !== 6 && kind !== 2) continue; // buildings and ground
        const lon = (d.getInt32(0, true) * scale[0] + shift[0]) / R * DEG, lat = (2 * Math.atan(Math.exp((d.getInt32(4, true) * scale[1] + shift[1]) / R)) - Math.PI / 2) * DEG;
        const [x, z] = geoToLocal({ ...origin, elevation: 0 }, lat, lon), i = Math.floor((x - area.west) / CELL), j = Math.floor((z - area.south) / CELL);
        if (i < 0 || j < 0 || i >= W || j >= H) continue;
        const o = j * W + i, y = d.getInt32(8, true) * scale[2] + shift[2];
        if (kind === 2) { sum[o] += y; hits[o]++; } else if (!(roof[o] >= y)) roof[o] = y;
      }
      zip.delete();
      laz._free(from);
      laz._free(to);
    }
  };
  await Promise.all(Array.from({ length: 8 }, work));
}

const inside = (ring: readonly (readonly [number, number])[], x: number, z: number) => {
  let is = false;
  ring.forEach(([a, b], i) => { const [c, d] = ring[(i + 1) % ring.length]; if ((b > z) !== (d > z) && x < a + (c - a) * (z - b) / (d - b)) is = !is; });
  return is;
};
const middle = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1];
function triangulate(rings: [number, number][][]) {
  const all = rings.flat(), holes = rings.slice(0, -1).map((_, i) => rings.slice(0, i + 1).reduce((n, r) => n + r.length, 0)), t = earcut(all.flat(), holes);
  return Array.from({ length: t.length / 3 }, (_, i) => [all[t[3 * i]], all[t[3 * i + 1]], all[t[3 * i + 2]]] as [[number, number], [number, number], [number, number]]);
}

// Read once; changing the outlines is quick then. Another area or scan has another file.
const read = join(BUILD_CACHE, 'lidar', project, `${Object.values(area).join('_')}${plan.depth ? `-${plan.depth}` : ''}.grid`);
if (existsSync(read)) {
  const bytes = readFileSync(read), n = W * H;
  roof.set(new Float32Array(bytes.buffer, bytes.byteOffset, n));
  sum.set(new Float32Array(bytes.buffer, bytes.byteOffset + 4 * n, n));
  hits.set(new Uint16Array(bytes.buffer, bytes.byteOffset + 8 * n, n));
} else {
  await readScan();
  writeFileSync(read, Buffer.concat([roof, sum, hits].map((a) => Buffer.from(a.buffer))));
}
// What was built since.
for (const { outline, top } of plan.added ?? []) for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  const o = j * W + i;
  if (!(roof[o] >= top) && inside(outline, area.west + (i + 0.5) * CELL, area.south + (j + 0.5) * CELL)) roof[o] = top;
}
// Whose each cell is: the plan's first outline round it.
/** How far from a zone's box a passenger bridge may be, m. */
const REACH = 80;
const REST = plan.zones.length, BRIDGE = REST + 1, zone = new Uint8Array(W * H).fill(REST);
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  const x = area.west + (i + 0.5) * CELL, z = area.south + (j + 0.5) * CELL, k = plan.zones.findIndex((s) => inside(s.outline, x, z));
  if (k >= 0) zone[j * W + i] = k;
}
// Passenger bridges: what is too narrow for a building, within reach of the terminals.
const boxes = plan.zones.map(({ outline }) => [0, 1].flatMap((k) => [Math.min(...outline.map((p) => p[k])) - REACH, Math.max(...outline.map((p) => p[k])) + REACH]));
const near = (o: number) => { const x = area.west + (o % W) * CELL, z = area.south + Math.floor(o / W) * CELL; return boxes.some(([w, e, s, n]) => x > w && x < e && z > s && z < n); };
const has = (o: number) => roof[o] === roof[o];
const grown = (from: Uint8Array, r: number, want: 0 | 1) => {
  // The cells with a `want` within r of them.
  const spots: [number, number][] = [];
  for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) if (a * a + b * b <= r * r) spots.push([a, b]);
  const out = new Uint8Array(W * H);
  for (let j = r; j < H - r; j++) for (let i = r; i < W - r; i++) for (const [a, b] of spots) if (from[(j + b) * W + i + a] === want) { out[j * W + i] = 1; break; }
  return out;
};
const solidRoof = fillHoles({ width: W, height: H, cell: CELL, roof }), filled = Uint8Array.from(solidRoof, (v) => (v === v ? 1 : 0));
const core = grown(filled, 5, 0).map((v, o) => (filled[o] && !v ? 1 : 0)), wide = grown(core, 6, 1);
for (let o = 0; o < zone.length; o++) if (has(o) && !wide[o] && near(o) && !plan.zones[zone[o]]?.deep && !plan.zones[zone[o]]?.skip) zone[o] = BRIDGE;

const buildings: ScannedBuilding[] = [], seen = new Uint8Array(W * H);
for (let first = 0; first < seen.length; first++) {
  if (seen[first] || !has(first)) continue;
  const mine = zone[first], cells = [first], at: ScanPlan['rest'] & Partial<ScanPlan['zones'][number]> = plan.zones[mine] ?? plan.rest;
  seen[first] = 1;
  let west = W, east = 0, south = H, north = 0;
  for (let n = 0; n < cells.length; n++) {
    const o = cells[n], i = o % W, j = Math.floor(o / W);
    west = Math.min(west, i); east = Math.max(east, i); south = Math.min(south, j); north = Math.max(north, j);
    // Specks of the scan are skipped over: up to 1 m apart is one building.
    for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) {
      const q = o + b * W + a;
      if (i + a >= 0 && i + a < W && j + b >= 0 && j + b < H && !seen[q] && has(q) && zone[q] === mine) { seen[q] = 1; cells.push(q); }
    }
  }
  if (at.skip || cells.length * CELL * CELL < (mine === BRIDGE ? 20 : 30)) continue;
  const pad = 4, lowI = west - pad, lowJ = south - pad, wide = east - west + 1 + 2 * pad, high = north - south + 1 + 2 * pad;
  const grounds: number[] = [];
  for (let j = Math.max(0, south - 20); j < Math.min(H, north + 20); j += 2) for (let i = Math.max(0, west - 20); i < Math.min(W, east + 20); i += 2) { const o = j * W + i; if (hits[o] && !has(o)) grounds.push(sum[o] / hits[o]); }
  if (!grounds.length) continue;
  const ground = middle(grounds), tall = middle(cells.map((o) => roof[o])) - ground, bridge = mine === BRIDGE;
  if (tall < 2.2 || (bridge && (tall < 4 || tall > 9 || Math.hypot(wide, high) * CELL < 12))) continue;
  const grid = new Float32Array(wide * high).fill(NaN);
  for (const o of cells) grid[(Math.floor(o / W) - lowJ) * wide + o % W - lowI] = roof[o] - ground;
  if (at.facade === 'decks') clearCars(grid, wide, high);
  const under = bridge ? tall - 2.9 : at.deep ? tall - at.deep : 0;
  // Of a bridge only what is at its height: not the stairs down from it.
  if (under) for (let o = 0; o < grid.length; o++) if (grid[o] < under + 1.5) grid[o] = NaN;
  const solid = compact(roofSolid({ width: wide, height: high, cell: CELL, roof: grid, under: new Float32Array(wide * high).fill(under) }, triangulate));
  if (!solid.triangles.length) continue;
  const w = Math.round(wide * CELL / 2), h = Math.round(high * CELL / 2), x = area.west + lowI * CELL + w, z = area.south + lowJ * CELL + h;
  buildings.push({
    name: bridge ? PASSENGER_BRIDGE : at.name, ...(mine === REST && { rest: true as const }), ...(bridge ? { facade: 'plain' as const, wall: [206, 208, 208] as [number, number, number] } : at.facade && { facade: at.facade, wall: at.wall }), ...(!bridge && at.roof && { roof: at.roof }),
    lat: +latAt(z).toFixed(7), lon: +lonAt(x).toFixed(7),
    points: solid.points.flatMap(([a, y, b]) => [a - w, y, b - h].map((v) => Math.round(v * 100))), triangles: solid.triangles.flat(),
  });
}
/** A car park's roof without what stands on it: a rise less than a van's height and narrower than two rows of cars goes. */
function clearCars(grid: Float32Array, wide: number, high: number) {
  const R = Math.round(6.5 / CELL);
  /** The lowest or highest within R cells each way, of what is roof. */
  const reach = (from: Float32Array, step: number, best: (a: number, b: number) => number) => from.map((v, o) => {
    if (v !== v) return v;
    const at = step === 1 ? o % wide : Math.floor(o / wide), end = step === 1 ? wide : high;
    for (let k = -R; k <= R; k++) if (at + k >= 0 && at + k < end && from[o + k * step] === from[o + k * step]) v = best(v, from[o + k * step]);
    return v;
  });
  const low = reach(reach(grid, 1, Math.min), wide, Math.min), deck = reach(reach(low, 1, Math.max), wide, Math.max);
  for (let o = 0; o < grid.length; o++) if (grid[o] - deck[o] < 2.7) grid[o] = deck[o];
}

/** Each corner once. */
function compact(s: Solid): Solid {
  const ids = new Map<string, number>(), points: Solid['points'] = [], id = s.points.map((p) => {
    const k = p.map((v) => Math.round(v * 100)).join();
    let n = ids.get(k);
    if (n === undefined) { ids.set(k, n = points.length); points.push(p); }
    return n;
  });
  return { points, triangles: s.triangles.map((t) => t.map((i) => id[i]) as [number, number, number]).filter(([a, b, c]) => a !== b && b !== c && a !== c) };
}
writeFileSync(at(`${name}.solids.json`), `[\n${buildings.map((b) => JSON.stringify(b)).join(',\n')}\n]\n`);
for (const b of buildings.filter((b) => b.name !== PASSENGER_BRIDGE)) console.log(`${b.name}: ${b.triangles.length / 3} triangles`);
console.log(`${buildings.length} buildings, ${buildings.reduce((n, b) => n + b.triangles.length / 3, 0)} triangles`);
