// Cities' landmarks whose model comes from outside, its mesh as it came (outsideMesh.ts): one line each here, after
// `pnpm --filter geodata measure-landmark <id>` has said where the model stands against the laser scan and ours. One
// that is off, or looks no better than the city's own, does not go in. Their records: ../provenance.json.
import { readFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { numberOf, type CityPart, type CityReader } from './cityTiles.ts';
import { outsideParts, readOutside, type Placing } from './outsideMesh.ts';
import { geoToLocal, tileBounds, type CityId, type GeoPoint } from './simCore.ts';
import { heights } from './solid.ts';

export interface OutsideLandmark extends Omit<Placing, 'at' | 'lot'> {
  /** Its file: imported/tiltshift/<id>.glb.br and, for far away, <id>-small.glb.br. */
  id: string;
  /** How far to move it from the place its file names, m east and north. */
  shift?: readonly [east: number, north: number];
}

const LANDMARKS: Partial<Record<CityId, readonly OutsideLandmark[]>> = {
  washington: [
    { id: 'washington-dc/natural-history', foot: [-129, -21, 3.1] },
    { id: 'washington-dc/smithsonian-castle', foot: [63, 11, 0.8] },
    { id: 'washington-dc/national-gallery-west', foot: [90, 49, 2.3] },
    { id: 'washington-dc/union-station', foot: [-76, 85, 6.9] },
  ],
  boston: [
    { id: 'boston/custom-house', foot: [-17, 19, 0.1] },
    { id: 'boston/state-house', foot: [1, 86, 6.6] },
    { id: 'boston/fenway-park' },
  ],
};

const FILES = new URL('../../../asset-pipeline/models/imported/tiltshift/', import.meta.url);
/** A file of the library, packed: as it came, but for that. */
const fileOf = (id: string) => brotliDecompressSync(readFileSync(new URL(`${id}.glb.br`, FILES)));

/** Its own ground's side of a cell, m, and how much of a building has to stand in it to be the same one. */
const CELL = 1, MOST = 0.5;
/** What is lower than this is a terrace or stairs, m: no building of the city's goes for it. */
export const LOW = 2.5;

export interface Standing { parts: CityPart[]; centre: GeoPoint; /** Of a building's cells, the share that stands where this does. */ covers: (part: CityPart) => number; /** The highest of it at a place, m from its foot; NaN: nothing. */ top: (at: GeoPoint) => number }
/** A landmark's parts, and where they stand. */
export function standing(l: OutsideLandmark, read = fileOf): Standing {
  const near = readOutside(read(l.id)), far = readOutside(read(`${l.id}-small`));
  if (!near.location) throw new Error(`${l.id}: its file names no place`);
  const { lat, lon } = near.location, [east, north] = l.shift ?? [0, 0];
  const at = { lat: lat + north / 110990, lon: lon + east / (111320 * Math.cos(lat * Math.PI / 180)), elevation: 0 };
  const parts = outsideParts(near.faces, far.faces, { ...l, at, lot: numberOf(l.id) }), centre = parts[0].centre, down = l.foot?.[2] ?? 0;
  const grid = roofs(parts, centre);
  const top = (p: GeoPoint) => { const [x, z] = geoToLocal(centre, p.lat, p.lon); return grid.at(x, z); };
  const covers = (part: CityPart) => {
    const own = roofs([part], part.centre), [dx, dz] = geoToLocal(centre, part.centre.lat, part.centre.lon);
    let all = 0, on = 0;
    for (const [x, z] of own.cells()) { all++; if (grid.at(x + dx, z + dz) > LOW + down) on++; }
    return on / (all || 1);
  };
  return { parts, centre, covers, top };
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

const made = new Map<string, Standing>();
/** No landmark reaches farther from its middle, degrees. */
const REACH = 0.004;
/** A city's buildings with its landmarks from outside in the stead of its own. One made by hand stays. */
export const withLandmarks = (city: CityId, read: CityReader): CityReader => async function* (tile) {
  const b = tileBounds(tile), here: Standing[] = [];
  for (const l of LANDMARKS[city] ?? []) {
    let own = made.get(l.id);
    if (!own) made.set(l.id, own = standing(l));
    const { lat, lon } = own.centre;
    if (lat > b.south - REACH && lat < b.north + REACH && lon > b.west - REACH && lon < b.east + REACH) here.push(own);
  }
  for (const { parts } of here) yield* parts;
  for await (const part of read(tile)) if (part.bridge || part.whole || !here.some((l) => l.covers(part) > MOST)) yield part;
};
