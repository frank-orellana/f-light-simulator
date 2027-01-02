// Reads a laser scan (scanPieces.ts) into a grid of heights, for scanBuildings.ts.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createLazPerf } from 'laz-perf';
import { keepFile } from '../keepFile.ts';
import { BUILD_CACHE } from '../paths.ts';
import type { ScanPlan } from './scanned.ts';
import { scanPieces, type Bounds, type Detail, type Points } from './scanPieces.ts';
import { geoToLocal } from './simCore.ts';
import { cached } from './tiles.ts';
import { findRoofs, RULES } from './unmarkedRoofs.ts';

export interface ScanGrid {
  /** Cells east and north from the area's south-west corner; cell: their side, m. */
  width: number; height: number; cell: number;
  /** The highest of what is looked for in each cell, m from the sea; NaN where there is none. */
  top: Float32Array;
  /** The ground's heights in each cell added up, and how many they are. */
  sum: Float32Array; hits: Uint16Array;
  /** Of a plan of bridges with outlines: the cells in them. */
  inside?: Uint8Array;
  /** Of an unmarked scan: the roofs that want a second witness (roofWitness.ts). */
  late?: Uint8Array;
  latAt: (z: number) => number; lonAt: (x: number) => number;
}
/** The scan's own marks. */
export const GROUND = 2, BUILDING = 6, NOISE: readonly number[] = [7, 18], WATER = 9, BRIDGE_DECK = 17;
const NOT_BUILT = [...NOISE, WATER, BRIDGE_DECK, 20];
type Ring = (readonly [number, number])[];

/** A scan's name, which is its folder in the build cache. */
export const projectOf = (scan: string) => scan.replace(/\/(items)?$/, '').split('/').pop()!;

/** One for the process: each takes memory and listens for its end. */
let reader: ReturnType<typeof createLazPerf> | undefined;
/** Each point of some scans round some boxes, sixteen pieces at a time. at: a place on its scan's map, in degrees. */
export async function eachPoint(scans: readonly string[], boxes: readonly Bounds[], detail: Detail, got: (point: ReturnType<Points['next']>, at: Points['at']) => void) {
  const laz = await (reader ??= createLazPerf()), pieces = (await Promise.all(scans.map((s) => scanPieces(s, projectOf(s), boxes, detail)))).flat();
  let next = 0;
  await Promise.all(Array.from({ length: 16 }, async () => {
    while (next < pieces.length) {
      const points = await pieces[next++](laz);
      for (let k = points.count; k > 0; k--) got(points.next(), points.at);
      points.free();
    }
  }));
}

/** Marks a grid's cells whose middle is in one of the outlines, in cells. */
export function mark(outlines: readonly Ring[], W: number, H: number): Uint8Array {
  const is = new Uint8Array(W * H);
  for (const ring of outlines) for (let j = Math.max(0, Math.floor(Math.min(...ring.map((p) => p[1])))); j < Math.min(H, Math.max(...ring.map((p) => p[1]))); j++) {
    const y = j + 0.5, cuts: number[] = [];
    ring.forEach(([a, b], i) => { const [c, d] = ring[(i + 1) % ring.length]; if ((b > y) !== (d > y)) cuts.push(a + (c - a) * (y - b) / (d - b)); });
    cuts.sort((a, b) => a - b);
    for (let k = 0; k + 1 < cuts.length; k += 2) for (let i = Math.max(0, Math.ceil(cuts[k] - 0.5)); i < Math.min(W, cuts[k + 1] - 0.5); i++) is[j * W + i] = 1;
  }
  return is;
}

/**
 * The scan's buildings and ground over a plan's area, found by what they look like where the plan says that none are marked (unmarkedRoofs.ts); of a plan of bridges their decks, the ground and the water.
 * Decks are what the scan marks as such outside the outlines or, where the plan says that it marks none, the highest of anything inside them.
 * Read once: another area or scan has another file. keep false: nothing of it stays on the disk.
 */
export async function readScan(plan: ScanPlan, keep = true): Promise<ScanGrid> {
  const { origin, area, bridges } = plan, cell = bridges ? 1 : 0.5, W = (area.east - area.west) / cell, H = (area.north - area.south) / cell, n = W * H;
  const scans = [plan.scan].flat(), project = projectOf(scans[0]);
  const from = { ...origin, elevation: 0 }, reach = geoToLocal(from, origin.lat + 0.01, origin.lon + 0.01);
  const lonAt = (x: number) => origin.lon + x / reach[0] * 0.01, latAt = (z: number) => origin.lat + z / reach[1] * 0.01;
  const grid: ScanGrid = { width: W, height: H, cell, top: new Float32Array(n).fill(NaN), sum: new Float32Array(n), hits: new Uint16Array(n), latAt, lonAt };
  const { top, sum, hits } = grid;
  const file = join(BUILD_CACHE, 'lidar', project, `${Object.values(area).join('_')}${plan.depth ? `-${plan.depth}` : ''}${bridges ? '-bridges' : plan.unmarked ? '-unmarked' : ''}${plan.below ? `-below${plan.below}` : ''}.grid`);
  const rings: Ring[] = [];
  if (bridges?.outlines) {
    type Shape = { type: 'Polygon'; coordinates: Ring[] } | { type: 'MultiPolygon'; coordinates: Ring[][] };
    const { features } = JSON.parse((await cached(`lidar/${project}/${plan.name}.geojson`, bridges.outlines)).toString()) as { features: { geometry: Shape }[] };
    for (const { geometry: g } of features) for (const [outer] of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
      rings.push(outer.map(([lon, lat]) => { const [x, z] = geoToLocal(from, lat, lon); return [(x - area.west) / cell, (z - area.south) / cell] as const; }));
    }
  }
  const inside = rings.length ? grid.inside = mark(rings, W, H) : undefined, unmarked = !!bridges?.unmarked;
  const loose = plan.unmarked && !bridges ? { above: new Uint8Array(n), through: new Uint8Array(n) } : undefined;
  const done = () => { if (loose) grid.top = findRoofs({ ...grid, ...loose }, plan.armless ? { ...RULES, arm: 0, bridge: 0 } : RULES, grid.late = new Uint8Array(n)); return grid; };
  if (existsSync(file)) {
    const bytes = readFileSync(file);
    top.set(new Float32Array(bytes.buffer, bytes.byteOffset, n));
    sum.set(new Float32Array(bytes.buffer, bytes.byteOffset + 4 * n, n));
    hits.set(new Uint16Array(bytes.buffer, bytes.byteOffset + 8 * n, n));
    loose?.above.set(bytes.subarray(10 * n, 11 * n));
    loose?.through.set(bytes.subarray(11 * n));
    return done();
  }

  const around = (west: number, south: number, east: number, north: number) => ({ west: lonAt(west - 20), south: latAt(south - 20), east: lonAt(east + 20), north: latAt(north + 20) });
  const boxes = unmarked ? rings.map((r) => {
    const x = r.map((p) => p[0] * cell + area.west), z = r.map((p) => p[1] * cell + area.south);
    return around(Math.min(...x), Math.min(...z), Math.max(...x), Math.max(...z));
  }) : [around(area.west, area.south, area.east, area.north)];
  const wanted = bridges ? BRIDGE_DECK : BUILDING;
  await eachPoint(scans, boxes, { depth: plan.depth, spacing: plan.spacing, keep }, ({ x: mapX, y: mapY, height: y, kind, last }, at) => {
    const low = kind === GROUND || (bridges && kind === WATER);
    if (unmarked ? NOISE.includes(kind) : loose ? NOT_BUILT.includes(kind) : kind !== wanted && !low) return;
    if (plan.below && y > plan.below) return;
    const [x, z] = geoToLocal(from, ...at(mapX, mapY)), i = Math.floor((x - area.west) / cell), j = Math.floor((z - area.south) / cell);
    if (i < 0 || j < 0 || i >= W || j >= H) return;
    const o = j * W + i;
    if (low) { sum[o] += y; hits[o]++; }
    if (loose && !low && loose.above[o] < 255) { loose.above[o]++; if (!last) loose.through[o]++; }
    if (loose && !last) return; // a leaf, a wire or a roof's edge, with something below it
    if ((unmarked ? inside![o] : !low) && !(top[o] >= y)) top[o] = y;
  });
  if (keep) keepFile(file, Buffer.concat([top, sum, hits, ...loose ? [loose.above, loose.through] : []].map((a) => Buffer.from(a.buffer))));
  return done();
}
