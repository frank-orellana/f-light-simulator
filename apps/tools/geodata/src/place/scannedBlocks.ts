// A laser scan's grid of roofs as buildings, each a solid of its own: for the airports measured by hand
// (scanBuildings.ts) and for the cities read from a scan as their tiles are asked for (scanModels.ts).
import earcut from 'earcut';
import { mark, type ScanGrid } from './lidar.ts';
import { PASSENGER_BRIDGE, type ScannedBuilding, type ScanPlan } from './scanned.ts';
import { fillHoles, roofSolid } from './scannedRoofs.ts';
import type { Solid } from './solid.ts';
import { groundUnder } from './unmarkedRoofs.ts';

const middle = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1];
export function triangulate(rings: [number, number][][]) {
  const all = rings.flat(), holes = rings.slice(0, -1).map((_, i) => rings.slice(0, i + 1).reduce((n, r) => n + r.length, 0)), t = earcut(all.flat(), holes);
  return Array.from({ length: t.length / 3 }, (_, i) => [all[t[3 * i]], all[t[3 * i + 1]], all[t[3 * i + 2]]] as [[number, number], [number, number], [number, number]]);
}


/** How far down a hill a building's walls go, m. */
const DEEPEST = 15;
/**
 * owner: whose each cell is by a map of outlines (0: nobody's), so that a row of houses is not one building: those are taken however small;
 * whole: leaves out what the area's edge cuts.
 */
export function buildingsOf(scan: ScanGrid, plan: ScanPlan, { owner, whole }: { owner?: Int32Array; whole?: boolean } = {}): ScannedBuilding[] {
  const { area } = plan, { width: W, height: H, cell: CELL, top: roof, sum, hits, latAt, lonAt } = scan, floor = plan.unmarked && groundUnder(scan);
  // What was built since.
  const cellsIn = (outline: readonly (readonly [number, number])[]) => mark([outline.map(([x, z]) => [(x - area.west) / CELL, (z - area.south) / CELL])], W, H);
  for (const { outline, top } of plan.added ?? []) cellsIn(outline).forEach((is, o) => { if (is && !(roof[o] >= top)) roof[o] = top; });
  // Whose each cell is: the plan's first outline round it.
  /** How far from a zone's box a passenger bridge may be, m. */
  const REACH = 80;
  const REST = plan.zones.length, BRIDGE = REST + 1, zone = new Int32Array(W * H).fill(REST);
  for (let k = REST - 1; k >= 0; k--) cellsIn(plan.zones[k].outline).forEach((is, o) => { if (is) zone[o] = k; });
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
  if (REST) {
    const solidRoof = fillHoles({ width: W, height: H, cell: CELL, roof }), filled = Uint8Array.from(solidRoof, (v) => (v === v ? 1 : 0));
    const core = grown(filled, 5, 0).map((v, o) => (filled[o] && !v ? 1 : 0)), wide = grown(core, 6, 1);
    for (let o = 0; o < zone.length; o++) if (has(o) && !wide[o] && near(o) && !plan.zones[zone[o]]?.deep && !plan.zones[zone[o]]?.skip) zone[o] = BRIDGE;
  }

  if (owner) for (let o = 0; o < zone.length; o++) if (owner[o] && zone[o] === REST) zone[o] = BRIDGE + owner[o];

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
    if (whole && (west < 2 || south < 2 || east > W - 3 || north > H - 3)) continue;
    const pad = 4, lowI = west - pad, lowJ = south - pad, wide = east - west + 1 + 2 * pad, high = north - south + 1 + 2 * pad;
    const grounds: number[] = [];
    for (let j = Math.max(0, south - 20); j < Math.min(H, north + 20); j += 2) for (let i = Math.max(0, west - 20); i < Math.min(W, east + 20); i += 2) { const o = j * W + i; if (hits[o] && !has(o)) grounds.push(sum[o] / hits[o]); }
    if (!grounds.length) continue;
    // On a hill: the ground under its middle, where the game sets it down, and walls down to the lowest.
    const ground = floor ? floor(((south + north) >> 1) * W + ((west + east) >> 1)) : middle(grounds), foot = floor ? Math.min(DEEPEST, ground - cells.reduce((l, o) => Math.min(l, floor(o)), Infinity)) : 0, tall = middle(cells.map((o) => roof[o])) - ground, bridge = mine === BRIDGE;
    if (tall < 2.2 || (bridge && (tall < 4 || tall > 9 || Math.hypot(wide, high) * CELL < 12))) continue;
    const grid = new Float32Array(wide * high).fill(NaN);
    for (const o of cells) grid[(Math.floor(o / W) - lowJ) * wide + o % W - lowI] = roof[o] - ground;
    if (at.facade === 'decks') clearCars(grid, wide, high, CELL);
    const under = bridge ? tall - 2.9 : at.deep ? tall - at.deep : 0;
    // Of a bridge only what is at its height: not the stairs down from it.
    if (under) for (let o = 0; o < grid.length; o++) if (grid[o] < under + 1.5) grid[o] = NaN;
    const solid = compact(roofSolid({ width: wide, height: high, cell: CELL, roof: grid, under: new Float32Array(wide * high).fill(under) }, triangulate));
    if (!solid.triangles.length) continue;
    const w = Math.round(wide * CELL / 2), h = Math.round(high * CELL / 2), x = area.west + lowI * CELL + w, z = area.south + lowJ * CELL + h;
    buildings.push({
      name: bridge ? PASSENGER_BRIDGE : at.name, ...((mine === REST || mine > BRIDGE) && { rest: true as const }), ...(bridge ? { facade: 'plain' as const, wall: [206, 208, 208] as [number, number, number] } : at.facade && { facade: at.facade, wall: at.wall }), ...(!bridge && at.roof && { roof: at.roof }),
      lat: +latAt(z).toFixed(7), lon: +lonAt(x).toFixed(7),
      ...(foot > 0.5 && { foot: +(1.2 + foot).toFixed(1) }),
      ...packed({ ...solid, points: solid.points.map(([a, y, b]) => [a - w, y, b - h]) }),
    });
  }
  return buildings;
}
/** A car park's roof without what stands on it: a rise less than a van's height and narrower than two rows of cars goes. */
function clearCars(grid: Float32Array, wide: number, high: number, CELL: number) {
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
export function compact(s: Solid): Solid {
  const ids = new Map<string, number>(), points: Solid['points'] = [], id = s.points.map((p) => {
    const k = p.map((v) => Math.round(v * 100)).join();
    let n = ids.get(k);
    if (n === undefined) { ids.set(k, n = points.length); points.push(p); }
    return n;
  });
  return { points, triangles: s.triangles.map((t) => t.map((i) => id[i]) as [number, number, number]).filter(([a, b, c]) => a !== b && b !== c && a !== c) };
}
export function packed({ points, triangles }: Solid) { return { points: points.flat().map((v) => Math.round(v * 100)), triangles: triangles.flat() }; }
