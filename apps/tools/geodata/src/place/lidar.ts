// Reads a laser scan (USGS 3DEP, public domain, in Entwine point tiles) into a grid of heights, for scanBuildings.ts.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createLazPerf } from 'laz-perf';
import { BUILD_CACHE } from '../paths.ts';
import type { ScanPlan } from './scanned.ts';
import { geoToLocal } from './simCore.ts';
import { cached } from './tiles.ts';

export interface ScanGrid {
  /** Cells east and north from the area's south-west corner; cell: their side, m. */
  width: number; height: number; cell: number;
  /** The highest of what is looked for in each cell, m from the sea; NaN where there is none. */
  top: Float32Array;
  /** The ground's heights in each cell added up, and how many they are. */
  sum: Float32Array; hits: Uint16Array;
  /** Of a plan of bridges with outlines: the cells in them. */
  inside?: Uint8Array;
  latAt: (z: number) => number; lonAt: (x: number) => number;
}
/** The scan's own marks. */
const GROUND = 2, BUILDING = 6, NOISE = [7, 18], WATER = 9, BRIDGE_DECK = 17;
type Ring = (readonly [number, number])[];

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
 * The scan's buildings and ground over a plan's area; of a plan of bridges their decks, the ground and the water.
 * Decks are what the scan marks as such outside the outlines or, where the plan says that it marks none, the highest of anything inside them.
 * Read once: another area or scan has another file.
 */
export async function readScan(plan: ScanPlan): Promise<ScanGrid> {
  const { origin, area, bridges } = plan, cell = bridges ? 1 : 0.5, W = (area.east - area.west) / cell, H = (area.north - area.south) / cell, n = W * H;
  const project = plan.scan.replace(/\/$/, '').split('/').pop()!;
  const R = 6378137, DEG = 180 / Math.PI, mx = (lon: number) => R * lon / DEG, my = (lat: number) => R * Math.log(Math.tan(Math.PI / 4 + lat / DEG / 2));
  const from = { ...origin, elevation: 0 }, reach = geoToLocal(from, origin.lat + 0.01, origin.lon + 0.01);
  const lonAt = (x: number) => origin.lon + x / reach[0] * 0.01, latAt = (z: number) => origin.lat + z / reach[1] * 0.01;
  const grid: ScanGrid = { width: W, height: H, cell, top: new Float32Array(n).fill(NaN), sum: new Float32Array(n), hits: new Uint16Array(n), latAt, lonAt };
  const { top, sum, hits } = grid;
  const file = join(BUILD_CACHE, 'lidar', project, `${Object.values(area).join('_')}${plan.depth ? `-${plan.depth}` : ''}${bridges ? '-bridges' : ''}.grid`);
  const rings: Ring[] = [];
  if (bridges?.outlines) {
    type Shape = { type: 'Polygon'; coordinates: Ring[] } | { type: 'MultiPolygon'; coordinates: Ring[][] };
    const { features } = JSON.parse((await cached(`lidar/${project}/${plan.name}.geojson`, bridges.outlines)).toString()) as { features: { geometry: Shape }[] };
    for (const { geometry: g } of features) for (const [outer] of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
      rings.push(outer.map(([lon, lat]) => { const [x, z] = geoToLocal(from, lat, lon); return [(x - area.west) / cell, (z - area.south) / cell] as const; }));
    }
  }
  const inside = rings.length ? grid.inside = mark(rings, W, H) : undefined, unmarked = !!bridges?.unmarked;
  if (existsSync(file)) {
    const bytes = readFileSync(file);
    top.set(new Float32Array(bytes.buffer, bytes.byteOffset, n));
    sum.set(new Float32Array(bytes.buffer, bytes.byteOffset + 4 * n, n));
    hits.set(new Uint16Array(bytes.buffer, bytes.byteOffset + 8 * n, n));
    return grid;
  }

  const box = [mx(lonAt(area.west - 20)), my(latAt(area.south - 20)), mx(lonAt(area.east + 20)), my(latAt(area.north + 20))], keys: string[] = [];
  const get = async (path: string) => JSON.parse((await cached(`lidar/${project}/${path}`, `${plan.scan}${path}`)).toString());
  const { bounds } = await get('ept.json') as { bounds: number[] }, side = bounds[3] - bounds[0];
  const list = async (under: string): Promise<void> => {
    for (const [key, count] of Object.entries(await get(`ept-hierarchy/${under}.json`) as Record<string, number>)) {
      const [d, x, y] = key.split('-').map(Number), s = side / 2 ** d, a = bounds[0] + x * s, b = bounds[1] + y * s;
      if (d > (plan.depth ?? Infinity)) continue;
      if (a > box[2] || a + s < box[0] || b > box[3] || b + s < box[1]) continue;
      if (unmarked && !boxes.some((r) => a < r[2] && a + s > r[0] && b < r[3] && b + s > r[1])) continue;
      if (count > 0) keys.push(key); else if (count < 0 && key !== under) await list(key);
    }
  };
  const boxes = unmarked ? rings.map((r) => {
    const x = r.map((p) => p[0] * cell + area.west), z = r.map((p) => p[1] * cell + area.south);
    return [mx(lonAt(Math.min(...x) - 20)), my(latAt(Math.min(...z) - 20)), mx(lonAt(Math.max(...x) + 20)), my(latAt(Math.max(...z) + 20))];
  }) : [];
  await list('0-0-0-0');

  const laz = await createLazPerf(), wanted = bridges ? BRIDGE_DECK : BUILDING;
  let next = 0;
  const work = async () => {
    while (next < keys.length) {
      const key = keys[next++], buf = await cached(`lidar/${project}/${key}.laz`, `${plan.scan}ept-data/${key}.laz`);
      const at = laz._malloc(buf.length), zip = new laz.LASZip();
      laz.HEAPU8.set(buf, at);
      zip.open(at, buf.length);
      const to = laz._malloc(zip.getPointLength()), size = zip.getPointLength(), wide = zip.getPointFormat() >= 6;
      const scale = [131, 139, 147].map((o) => buf.readDoubleLE(o)), shift = [155, 163, 171].map((o) => buf.readDoubleLE(o));
      for (let k = zip.getCount(); k > 0; k--) {
        zip.getPoint(to);
        const d = new DataView(laz.HEAPU8.buffer, to, size), kind = wide ? d.getUint8(16) : d.getUint8(15) & 31;
        const low = kind === GROUND || (bridges && kind === WATER);
        if (unmarked ? NOISE.includes(kind) : kind !== wanted && !low) continue;
        const lon = (d.getInt32(0, true) * scale[0] + shift[0]) / R * DEG, lat = (2 * Math.atan(Math.exp((d.getInt32(4, true) * scale[1] + shift[1]) / R)) - Math.PI / 2) * DEG;
        const [x, z] = geoToLocal(from, lat, lon), i = Math.floor((x - area.west) / cell), j = Math.floor((z - area.south) / cell);
        if (i < 0 || j < 0 || i >= W || j >= H) continue;
        const o = j * W + i, y = d.getInt32(8, true) * scale[2] + shift[2];
        if (low) { sum[o] += y; hits[o]++; }
        if ((unmarked ? inside![o] : !low) && !(top[o] >= y)) top[o] = y;
      }
      zip.delete();
      laz._free(at);
      laz._free(to);
    }
  };
  await Promise.all(Array.from({ length: 8 }, work));
  writeFileSync(file, Buffer.concat([top, sum, hits].map((a) => Buffer.from(a.buffer))));
  return grid;
}
