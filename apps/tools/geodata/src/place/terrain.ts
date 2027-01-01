// Real ground heights for a place (the simulator's FieldMap.terrainFile, its core terrain.ts):
// elevation tiles (elevation.ts) resampled onto square chunks around the place's origin, finer
// near its places that matter (the manifest's flatten) and where it has walls, coarser far away. Airports are
// levelled, but for the water beside them; the sea is clamped to sea level. Each chunk is then simplified to as few triangles
// as its tolerance allows, with the same edge as its neighbour (terrainSeams.ts), and the grid made to match (core rtin.ts), so the physics flies over
// what is drawn. The players' devices get this file, never the tiles.
// Moved here from the simulator's old tools/maps (see git history).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { elevation, MAX_ZOOM } from './elevation.ts';
import { easeBanks, levelSamples, openWater, waterWeights, WIDE } from './levelWater.ts';
import type { RunwayAxes } from './recipes.ts';
import { applyPoiFlatten, encodeTerrain, flattenToMesh, geoToLocal, localToGeo, squareTo, type GeoPoint, type Poi, type TerrainChunk, waterAt, type WaterGrid } from './simCore.ts';
import { nearSwitzerland } from './swissGround.ts';
import { joinEdges, type Ground } from './terrainSeams.ts';
import { mercatorPixel, zoomFor } from './tiles.ts';
import { nearUnitedStates } from './usgsGround.ts';

/** Chunk side, m, and how many a side: 28 x 512 m covers the 14 km the scenery draws. */
const CHUNK = 512;
const COUNT = 28;
/** Half the side of the square the terrain covers, m. */
export const TERRAIN_HALF = COUNT * CHUNK / 2;

/** How fine a chunk is: samples a side (2^k + 1) and how far the mesh may stray from the ground, square to it (m). */
export interface Detail { k: number; tolerance: number }

/** By how far the chunk is from the nearest place that matters (0 when it overlaps one). */
function detail(distance: number): Detail {
  if (distance <= 0) return { k: 7, tolerance: 0.3 }; // 4 m apart
  if (distance < 1500) return { k: 6, tolerance: 0.3 + distance / 1500 }; // 8 m
  if (distance < 4000) return { k: 5, tolerance: 2 }; // 16 m
  return { k: 4, tolerance: 4 }; // 32 m
}

/** Ground steeper than this, as rise over run (41 degrees), is a wall: the photo from above says nothing of it, its shape says all. */
export const WALL = 0.87;
/** A chunk with more of its ground than this in walls is made finer. */
const WALLS = 0.02;
/** How much of a square grid of heights (size a side, spacing m apart) is steeper than WALL, 0 to 1. */
export function wallShare(heights: ArrayLike<number>, size: number, spacing: number): number {
  let walls = 0;
  for (let j = 0; j < size - 1; j++) for (let i = 0; i < size - 1; i++) {
    const at = j * size + i, a = heights[at], b = heights[at + 1], c = heights[at + size], d = heights[at + size + 1];
    if (Math.hypot(b - a + d - c, c - a + d - b) / (2 * spacing) > WALL) walls++;
  }
  return walls / (size - 1) ** 2;
}

/** Grids with samples this close together, m, or closer take steep ground from the finest heights there are. */
const FINE = 16;
/** They are its mean over this many times as far as the samples are apart: over once, a wall's samples are its top and its foot in turn where it runs aslant of them, and its edge is a saw. */
const EVEN = 2;
/**
 * How wide a square the ground at a spot is the mean of, m: as far as the samples of its chunk are apart, as a single height of
 * a cliff's edge is its top or its foot by chance. On an edge the widest of the chunks that meet there, so that all have the same height.
 * x, z: from the terrain's south-west corner; past its sides the nearest chunk's.
 */
export function cellAt(spacingOf: (ci: number, cj: number) => number, count: number, x: number, z: number): number {
  const sides = (v: number) => {
    const at = Math.floor(v / CHUNK), both = v % CHUNK === 0 ? [at - 1, at] : [at];
    return both.map((c) => Math.min(count - 1, Math.max(0, c)));
  };
  return Math.max(...sides(z).flatMap((cj) => sides(x).map((ci) => spacingOf(ci, cj))));
}
/**
 * Where the mesh may stray this much or more, m, it may stray twice as much once finer. The Grand Canyon's walls are nearer to
 * the ground than before all the same, as a wide grid steps over what lies between: 1.5 to 4 km away the worst hundredth is off by
 * 4.5 m instead of 8.1, for an eighth more triangles; at the same tolerance it would be 3.1 m for 2.2 times as many.
 */
const MUCH = 2;
/** A chunk with walls gets a step finer, but no finer than `finest`, a k: more would show nothing that the heights know. */
export function finerForWalls(plain: Detail, walls: number, finest: number): Detail {
  if (walls <= WALLS || plain.k >= finest) return plain;
  return { k: plain.k + 1, tolerance: plain.tolerance >= MUCH ? plain.tolerance * 2 : plain.tolerance };
}

/** The finest k that the heights at a place are good for: Switzerland's every 2 m, the United States' every 10 m (every 1 m on walls, but 4 m apart would be four times the file), elsewhere every 30 m. */
const finestAt = (lat: number, lon: number) => nearSwitzerland(lat, lon) ? 7 : nearUnitedStates(lat, lon) ? 6 : 5;

/** Distance from a chunk (its square) to the edge of the nearest place, 0 if they overlap. */
function nearest(pois: readonly Poi[], x0: number, z0: number) {
  let best = Infinity;
  for (const p of pois) {
    const dx = Math.max(x0 - p.x, 0, p.x - (x0 + CHUNK)), dz = Math.max(z0 - p.z, 0, p.z - (z0 + CHUNK));
    best = Math.min(best, Math.max(0, Math.hypot(dx, dz) - p.radius));
  }
  return best;
}

/** How far from a runway's middle line and past its ends the ground is levelled over water too, m: some stand on piles. */
const BESIDE = 75, BEYOND = 60;
const onRunway = (runways: readonly RunwayAxes[], x: number, z: number) => runways.some((r) => {
  const { along, across } = r.axes(x, z);
  return Math.abs(across) < BESIDE && Math.abs(along) < r.length / 2 + BEYOND;
});

/** The squares that a shore beside an airport is drawn in, m: followed any closer, it costs several times the airport's own ground. */
export const SHORE = 16;

/**
 * Levels a chunk's ground at the airports. Water lower than the airport stays at its own height: the
 * harbour round one stood as high as its runways. The place's own water says where it is, its
 * shallows too, which are not quite level; its shores follow the heights', where level ground goes on
 * past them. Past the place's water only the sea, at height `sea`, is known.
 * The bank between the two lies in the water, in squares of SHORE: a shore road does not sink. Water with
 * no room for that, narrower than about two of them, is levelled too. A square starts at x0, z0.
 * Returns which samples are lower than the airport, too: the water and its banks.
 */
export function levelChunk(
  pois: readonly Poi[], runways: readonly RunwayAxes[], water: WaterGrid, sea: number,
  raw: Float32Array, size: number, spacing: number, x0: number, z0: number,
): { heights: Float32Array; water: Uint8Array } {
  const isWater = (i: number, j: number) => {
    const x = x0 + i * spacing, z = z0 + j * spacing;
    return Math.max(Math.abs(x), Math.abs(z)) < water.reach ? waterAt(water, x, z) : raw[Math.floor(j) * size + Math.floor(i)] <= sea + 0.02;
  };
  const open = openWater(raw, size, spacing, isWater), heights = new Float32Array(raw.length), wet = new Uint8Array(raw.length);
  for (let n = 0; n < raw.length; n++) {
    const i = n % size, j = (n - i) / size, x = x0 + i * spacing, z = z0 + j * spacing;
    heights[n] = applyPoiFlatten(pois, x, z, raw[n]); // levels the airports, as the game does
    if (raw[n] < heights[n] && (open[n] || isWater(i, j)) && !onRunway(runways, x, z)) wet[n] = 1;
  }
  const g = SHORE / spacing, levelled = heights.slice(), low = new Uint8Array(raw.length);
  if (!wet.includes(1)) return { heights, water: low };
  /** Whether a square's corner is in the water, with none of its squares on land. */
  const inWater = (i: number, j: number) => {
    for (let v = Math.max(0, j - g); v <= Math.min(size - 1, j + g); v++) {
      for (let u = Math.max(0, i - g); u <= Math.min(size - 1, i + g); u++) if (!wet[v * size + u]) return false;
    }
    return true;
  };
  const corners = new Map<number, boolean>();
  for (let j = 0; j < size; j += g) for (let i = 0; i < size; i += g) corners.set(j * size + i, inWater(i, j));
  for (let j = 0; j + g < size; j += g) for (let i = 0; i + g < size; i += g) {
    const at = j * size + i, four = [at, at + g, at + g * size, at + g * size + g], deep = four.map((n) => corners.get(n)!);
    if (!deep.includes(true)) continue;
    const [sw, se, nw, ne] = four.map((n, k) => (deep[k] ? raw : levelled)[n]), all = !deep.includes(false);
    for (let v = 0; v <= g; v++) for (let u = 0; u <= g; u++) {
      const n = at + v * size + u, s = u / g, f = v / g;
      heights[n] = all ? raw[n] : (sw * (1 - s) + se * s) * (1 - f) + (nw * (1 - s) + ne * s) * f;
      low[n] = +(heights[n] < levelled[n]);
    }
  }
  return { heights, water: low };
}

/** Ground that is level whatever the elevation data has, as under a landmark made by hand: metres from the sea, evening out over blend, m. */
export interface Levelled { lat: number; lon: number; height: number; radius: number; blend: number }

/**
 * Ground cut to a curved slope, as the rock behind a dam's face: rings round a place, each from one heading to another (radians from north, clockwise)
 * at a height from the sea; even between two rings, and evening out over blend, m, past its sides. One shape and no row of discs,
 * whose edge against the rock is a row of scallops.
 */
export interface Fan { lat: number; lon: number; rings: readonly { r: number; from: number; to: number; height: number }[]; blend: number }

/** The ground at a point (m east and north of the fan's middle) where a fan is cut in it. */
export function cutFan({ rings, blend }: Pick<Fan, 'rings' | 'blend'>, east: number, north: number, ground: number): number {
  const r = Math.hypot(east, north), first = rings[0], last = rings[rings.length - 1];
  const past = Math.max(first.r - r, r - last.r, 0);
  if (past >= blend) return ground;
  let n = 1;
  while (n < rings.length - 1 && rings[n].r < r) n++;
  const a = rings[n - 1], b = rings[n], t = Math.min(1, Math.max(0, (r - a.r) / (b.r - a.r))), mix = (k: 'from' | 'to' | 'height') => a[k] + (b[k] - a[k]) * t;
  const middle = (mix('from') + mix('to')) / 2, off = Math.atan2(east, north) - middle;
  const aside = Math.max(0, Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) - (mix('to') - mix('from')) / 2) * r;
  const s = Math.min(1, Math.hypot(aside, past) / blend);
  return mix('height') + (ground - mix('height')) * s * s * (3 - 2 * s);
}

/** Writes the terrain file at outDir/file. */
export async function buildTerrain(
  origin: GeoPoint, pois: readonly Poi[], runways: readonly RunwayAxes[], water: WaterGrid | undefined, outDir: string, file: string, level: readonly Levelled[] = [], fans: readonly Fan[] = [],
) {
  const flat = level.map(({ lat, lon, height, radius, blend }): Poi => { const [x, z] = geoToLocal(origin, lat, lon); return { name: '', x, z, radius, flatten: height - origin.elevation, blend }; })
    .filter(({ x, z }) => Math.max(Math.abs(x), Math.abs(z)) < TERRAIN_HALF + CHUNK);
  const cuts = fans.map((fan) => ({ fan, at: geoToLocal(origin, fan.lat, fan.lon) }));
  const known = water ?? { cell: 1, reach: 0, rows: [] };
  const reach = TERRAIN_HALF;
  const grounds: Ground[] = [];
  const finest = finestAt(origin.lat, origin.lon);
  /** The walls are looked for in a grid of this many squares a side: 8 m each, 16 where the heights are coarse. */
  const look = 2 ** Math.min(finest, 6);
  /** The ground above the origin, across a side, spacing m apart from x0, z0, each the mean over its cell. */
  const sampled = async (x0: number, z0: number, across: number, spacing: number, cell: (x: number, z: number) => number) => {
    const raw = new Float32Array(across * across), zoom = zoomFor(origin.lat, spacing, MAX_ZOOM);
    for (let j = 0; j < across; j++) {
      for (let i = 0; i < across; i++) {
        const x = x0 + i * spacing, z = z0 + j * spacing, [px, py] = mercatorPixel(...localToGeo(origin, x, z), zoom), wide = cell(x, z);
        // The sea (and its floor) at sea level.
        let height = Math.max(0, await elevation(zoom, px, py, true, wide <= FINE ? EVEN * wide : 0));
        for (const { fan, at } of cuts) height = cutFan(fan, x - at[0], z - at[1], height);
        raw[j * across + i] = applyPoiFlatten(flat, x, z, height - origin.elevation);
      }
    }
    return raw;
  };
  const details: Detail[] = [];
  const chosen = async (ci: number, cj: number) => {
    const x0 = -reach + ci * CHUNK, z0 = -reach + cj * CHUNK, plain = detail(nearest(pois, x0, z0)), spacing = CHUNK / look;
    return plain.k < finest ? finerForWalls(plain, wallShare(await sampled(x0, z0, look + 1, spacing, () => spacing), look + 1, spacing), finest) : plain;
  };
  const cell = (x: number, z: number) => cellAt((ci, cj) => CHUNK / 2 ** details[cj * COUNT + ci].k, COUNT, x + reach, z + reach);
  for (let cj = 0; cj < COUNT; cj++) {
    // Two rows ahead: a chunk takes heights from its neighbours' ground too.
    while (details.length < Math.min(COUNT, cj + 3) * COUNT) details.push(await chosen(details.length % COUNT, Math.floor(details.length / COUNT)));
    for (let ci = 0; ci < COUNT; ci++) {
      const x0 = -reach + ci * CHUNK, z0 = -reach + cj * CHUNK;
      const { k, tolerance } = details[cj * COUNT + ci];
      const size = 2 ** k + 1, spacing = CHUNK / (size - 1);
      // Where it is levelled, some squares past its edges too: water across an edge is water in both chunks.
      const levelled = pois.some((p) => p.flatten !== undefined && nearest([p], x0, z0) < (p.blend ?? 300));
      const past = levelled ? (Math.ceil(WIDE / SHORE) + 1) * SHORE / spacing : 0, across = size + 2 * past;
      const raw = await sampled(x0 - past * spacing, z0 - past * spacing, across, spacing, cell);
      const ground = levelled ? levelChunk(pois, runways, known, -origin.elevation, raw, across, spacing, x0 - past * spacing, z0 - past * spacing) : undefined;
      const inner = <T extends Float32Array | Uint8Array>(all: T, own: T) => own.map((_, n) => all[(Math.floor(n / size) + past) * across + n % size + past]) as T;
      const heights = ground ? inner(ground.heights, new Float32Array(size * size)) : raw;
      const weights = waterWeights(levelSamples(heights, size), tolerance);
      const eased = ground ? easeBanks(weights, heights, inner(ground.water, new Uint8Array(size * size)), size, spacing, tolerance) : weights;
      // Water keeps to its own height; the rest strays by the tolerance, square to the ground.
      const square = squareTo(heights, size, spacing), counts = eased.map((weight, n) => (weight > 1 ? weight : Math.min(weight, square[n])));
      grounds.push({ size, heights, tolerance, weights: counts });
    }
    process.stdout.write(`\rterrain: ${cj + 1}/${COUNT} rows`);
  }
  joinEdges(grounds, COUNT);
  let triangles = 0, samples = 0;
  const chunks = grounds.map(({ size, heights, tolerance, weights }): TerrainChunk => {
    triangles += flattenToMesh(heights, size, tolerance, weights).triangles.length / 3;
    samples += heights.length;
    return { size, heights };
  });
  const path = join(outDir, file);
  mkdirSync(dirname(path), { recursive: true });
  const bytes = encodeTerrain(COUNT, CHUNK, chunks);
  writeFileSync(path, bytes);
  console.log(`\n${file}: ${samples} heights, ${triangles} triangles, ${(bytes.length / 1e6).toFixed(2)} MB`);
}
