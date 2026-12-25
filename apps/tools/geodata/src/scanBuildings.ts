// Buildings, or bridges, measured from a laser scan, for places that no open model has. Run by hand; what it
// writes is in Git, and place/cityTiles.ts puts it in the tiles:
//   pnpm scan-buildings logan     scans/logan.json (what is where) -> scans/logan.solids.json
// The scans are the USGS's (3DEP, public domain), in Entwine point tiles; a few hundred MB, kept in the build cache.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import earcut from 'earcut';
import { readScan } from './place/lidar.ts';
import { fillHoles, roofSolid } from './place/scannedRoofs.ts';
import { clearDecks, deckParts } from './place/scannedDecks.ts';
import type { Solid } from './place/solid.ts';
import { PASSENGER_BRIDGE, type ScannedBuilding, type ScanPlan } from './place/scanned.ts';

const name = process.argv[2];
if (!name) throw new Error('usage: scan-buildings <name of a file in scans/>');
const at = (file: string) => fileURLToPath(new URL(`../scans/${file}`, import.meta.url));
const plan = JSON.parse(readFileSync(at(`${name}.json`), 'utf8')) as ScanPlan;
const { area } = plan, scan = await readScan(plan), { width: W, height: H, cell: CELL, top: roof, sum, hits, latAt, lonAt } = scan;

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

if (plan.bridges) {
  const { unmarked, arches = [] } = plan.bridges;
  if (!unmarked) for (let o = 0; o < roof.length; o++) if (scan.inside?.[o]) roof[o] = NaN; // another plan's
  clearDecks(roof, W, H, unmarked ? scan.inside! : Uint8Array.from(roof, (v) => (v === v ? 1 : 0)));
  const decks = deckParts(scan, arches, area, triangulate).map(({ x, z, solid }): ScannedBuilding => ({
    name: plan.rest.name, bridge: true, facade: 'plain', wall: plan.rest.wall, ...(plan.rest.roof && { roof: plan.rest.roof }), lat: +latAt(area.south + z).toFixed(7), lon: +lonAt(area.west + x).toFixed(7), ...packed(compact(solid)),
  }));
  write(decks);
  process.exit();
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
  if (at.skip || cells.length * CELL * CELL < (mine === BRIDGE ? 20 : mine === REST && plan.rest.least || 30)) continue;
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
    ...packed({ ...solid, points: solid.points.map(([a, y, b]) => [a - w, y, b - h]) }),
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
function packed({ points, triangles }: Solid) { return { points: points.flat().map((v) => Math.round(v * 100)), triangles: triangles.flat() }; }
function write(buildings: ScannedBuilding[]) {
  writeFileSync(at(`${name}.solids.json`), `[\n${buildings.map((b) => JSON.stringify(b)).join(',\n')}\n]\n`);
  for (const b of buildings.filter((b) => b.name !== PASSENGER_BRIDGE && !b.bridge)) console.log(`${b.name}: ${b.triangles.length / 3} triangles`);
  console.log(`${buildings.length} buildings, ${buildings.reduce((n, b) => n + b.triangles.length / 3, 0)} triangles`);
}
write(buildings);
