// The mountains seen from a place beyond the ground the game draws (docs/TERRAIN.md, "Distant
// mountains"): mountains.bin, a coarse mesh of the stretches of skyline worth drawing (core
// farMountains.ts has the rule and the file), and mountains.jpg, one small photo for all of it. A
// place whose skyline is flat gets neither.
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { TERRAIN_SOURCE, terrarium } from './elevation.ts';
import type { PlaceManifest } from './manifest.ts';
import {
  earthDrop, encodeMountains, MOUNTAIN_COLUMNS, MOUNTAIN_EYE, MOUNTAIN_FAR, MOUNTAIN_FORMAT, MOUNTAIN_NEAR, MOUNTAIN_ROWS, mountainDistance, mountainSectors, rtinFor,
  type FarMountains, type GeoPoint, type MountainSector,
} from './simCore.ts';
import { mercatorPixel, TILE } from './tiles.ts';
import { imageryPixels, type WorldImagerySource } from './worldImagery.ts';

export const MOUNTAIN_FILES = { mesh: 'mountains.bin', photo: 'mountains.jpg' } as const;
/** The photo's source: the world's, cloudless and at one season everywhere. */
export const MOUNTAIN_PHOTO_SOURCE = 'world-eox-s2cloudless';
/** The two files in place.json. */
export const placeMountains = (): NonNullable<PlaceManifest['mountains']> => ({
  file: MOUNTAIN_FILES.mesh, format: MOUNTAIN_FORMAT, sourceId: TERRAIN_SOURCE, photo: MOUNTAIN_FILES.photo, photoSourceId: MOUNTAIN_PHOTO_SOURCE,
});

/** The heights' zoom (some 50 m a sample) and the one that has to agree with it: each has false peaks where the other has none. */
const ZOOM = 11, CHECK_ZOOM = 10;
/** They agree within this, m; and nothing on land is lower than this. */
const APART = 250, HOLE = -500;
/** The height at a spot, m over the sea, from the two zooms' heights there: a false peak or hole in one of them is left out. */
export function agreedHeight(fine: number, coarse: number): number {
  if (Math.abs(fine - coarse) <= APART) return fine;
  const low = Math.min(fine, coarse);
  return low < HOLE ? Math.max(fine, coarse) : low;
}

const R = 6_371_000, RAD = Math.PI / 180;
/** The point this far along a bearing (radians, clockwise from north): on the sphere, as a flat map is a degree out at 100 km. */
export function along({ lat, lon }: Pick<GeoPoint, 'lat' | 'lon'>, bearing: number, distance: number): [lat: number, lon: number] {
  const d = distance / R, a = lat * RAD, la = Math.asin(Math.sin(a) * Math.cos(d) + Math.cos(a) * Math.sin(d) * Math.cos(bearing));
  return [la / RAD, lon + Math.atan2(Math.sin(bearing) * Math.sin(d) * Math.cos(a), Math.cos(d) - Math.sin(a) * Math.sin(la)) / RAD];
}

/** The tiles of a zoom that reach as far as the mountains (and the viewpoints beside the field) do. */
function tilesAbout(origin: GeoPoint, z: number): [x: number, y: number][] {
  const far = MOUNTAIN_FAR + 10_000, north = along(origin, 0, far)[0], south = along(origin, Math.PI, far)[0], side = far / R / RAD / Math.cos(Math.max(Math.abs(north), Math.abs(south)) * RAD);
  const [x0, y0] = mercatorPixel(north, origin.lon - side, z), [x1, y1] = mercatorPixel(south, origin.lon + side, z), tiles: [number, number][] = [];
  for (let y = Math.floor(y0 / TILE); y <= Math.floor(y1 / TILE); y++) for (let x = Math.floor(x0 / TILE); x <= Math.floor(x1 / TILE); x++) tiles.push([x, y]);
  return tiles;
}

/** What a zoom's tiles hold at a point, between their pixels: channel by channel. undefined: a tile not there. */
function sampler(tiles: ReadonlyMap<number, ArrayLike<number>>, z: number, channels: number) {
  const at = (x: number, y: number, c: number) => tiles.get(Math.floor(x / TILE) * 65536 + Math.floor(y / TILE))?.[((y % TILE) * TILE + (x % TILE)) * channels + c] ?? 0;
  return (lat: number, lon: number, c = 0) => {
    const [px, py] = mercatorPixel(lat, lon, z), x = Math.floor(px - 0.5), y = Math.floor(py - 0.5), tx = px - 0.5 - x, ty = py - 0.5 - y;
    return (at(x, y, c) * (1 - tx) + at(x + 1, y, c) * tx) * (1 - ty) + (at(x, y + 1, c) * (1 - tx) + at(x + 1, y + 1, c) * tx) * ty;
  };
}

async function gather<T>(tiles: [number, number][], get: (x: number, y: number) => Promise<T | undefined>) {
  const got = new Map<number, T>();
  for (let i = 0; i < tiles.length; i += 12) {
    await Promise.all(tiles.slice(i, i + 12).map(async ([x, y]) => {
      const data = await get(x, y);
      if (data) got.set(x * 65536 + y, data);
    }));
  }
  return got;
}

/** Heights over the sea around a place out to the mountains' far edge; the sea and what lies under it at 0. */
async function heightsAround(origin: GeoPoint) {
  const coarse = await gather(tilesAbout(origin, CHECK_ZOOM), (x, y) => terrarium(CHECK_ZOOM, x, y)), scale = 2 ** (ZOOM - CHECK_ZOOM);
  let replaced = 0;
  const fine = await gather(tilesAbout(origin, ZOOM), async (x, y) => {
    const from = await terrarium(ZOOM, x, y), heights = new Float32Array(from.length);
    const check = coarse.get(Math.floor(x / scale) * 65536 + Math.floor(y / scale)), left = (x % scale) * TILE, top = (y % scale) * TILE;
    for (let i = 0; i < from.length; i++) {
      const h = check ? agreedHeight(from[i], check[Math.floor((top + Math.floor(i / TILE)) / scale) * TILE + Math.floor((left + i % TILE) / scale)]) : from[i];
      heights[i] = Math.max(0, h);
      if (heights[i] !== Math.max(0, from[i])) replaced++;
    }
    return heights;
  });
  return { heightAt: sampler(fine, ZOOM, 1), replaced };
}

/** Bearings the skyline is looked at, and the viewpoints: over the middle of the map and to each side, m. */
const BEARINGS = 720, ASIDE = 4000;
/** The skyline's angle over the flat horizon, degrees, for each bearing from the origin: of what is 12 to 120 km from it, the most that any viewpoint sees over all nearer ground. */
export function skylineAround(origin: GeoPoint, heightAt: (lat: number, lon: number) => number): Float64Array {
  const line = new Float64Array(BEARINGS).fill(-90);
  for (const [east, north] of [[0, 0], [ASIDE, 0], [-ASIDE, 0], [0, ASIDE], [0, -ASIDE]]) {
    const from = along(origin, Math.atan2(east, north), Math.hypot(east, north)), eye = Math.max(origin.elevation + MOUNTAIN_EYE, heightAt(...from) + 50);
    for (let i = 0; i < BEARINGS; i++) {
      const bearing = i / BEARINGS * 2 * Math.PI, s = Math.sin(bearing), c = Math.cos(bearing);
      let most = -Infinity;
      for (let d = 300; d <= MOUNTAIN_FAR; d += Math.max(60, d * 0.002)) {
        const slope = (heightAt(...along({ lat: from[0], lon: from[1] }, bearing, d)) - earthDrop(d) - eye) / d;
        if (slope <= most) continue;
        most = slope;
        const e = east + s * d, n = north + c * d, away = Math.hypot(e, n);
        if (away < MOUNTAIN_NEAR || away > MOUNTAIN_FAR) continue;
        const k = Math.floor(((Math.atan2(e, n) / RAD + 360) % 360) / 360 * BEARINGS) % BEARINGS, angle = Math.atan(slope) / RAD;
        if (angle > line[k]) line[k] = angle;
      }
    }
  }
  return line;
}

const SIDE = MOUNTAIN_COLUMNS + 1;
/** The most triangles for a place, and the widest one may be across, degrees: a wide one would cut a corner off the circle. */
const TRIANGLES = 5500, WIDEST = 23;
/** The heights they are seen from, m over the field; and how much what none of them sees counts, or what is hazed to nothing. */
const EYES = [MOUNTAIN_EYE, 1500], UNSEEN = 0.15, HAZED = 0.02;

/** The coarse mesh of the sectors: heights over the field with the earth's curve off, as fine as the triangles allow where it shows. */
export function meshMountains(origin: GeoPoint, sectors: readonly MountainSector[], heightAt: (lat: number, lon: number) => number, triangles = TRIANGLES): FarMountains {
  const rtin = rtinFor(SIDE);
  const grids = sectors.map(({ start, width }) => {
    const heights = new Float32Array(SIDE * SIDE), weights = new Float32Array(SIDE * SIDE);
    for (let col = 0; col < SIDE; col++) {
      const bearing = (start + col / MOUNTAIN_COLUMNS * width) * RAD, most = EYES.map(() => -Infinity);
      for (let row = 0; row < SIDE; row++) {
        const d = mountainDistance(row), i = row * SIDE + col, h = heights[i] = heightAt(...along(origin, bearing, d)) - earthDrop(d) - origin.elevation;
        let seen = false;
        EYES.forEach((eye, k) => {
          const slope = (h - eye) / d;
          if (slope >= most[k]) { most[k] = slope; seen = true; }
        });
        weights[i] = MOUNTAIN_NEAR / d * (h <= MOUNTAIN_EYE ? HAZED : seen ? 1 : UNSEEN);
      }
    }
    const errors = rtin.errors(heights, Infinity, weights);
    let step = MOUNTAIN_COLUMNS;
    while (step * width / MOUNTAIN_COLUMNS > WIDEST) step /= 2;
    for (let row = 0; row < SIDE; row += step) for (let col = 0; col < SIDE; col += step) errors[row * SIDE + col] = Infinity;
    return { heights, errors };
  });
  for (let tolerance = 4; ; tolerance *= 1.1) {
    const columns: number[] = [], rows: number[] = [], levels: number[] = [], faces: { away: number; corners: number[] }[] = [];
    grids.forEach(({ heights, errors }, part) => {
      const mesh = rtin.mesh(errors, tolerance), index = new Map<number, number>();
      const height = (v: number) => heights[mesh.vertices[v * 2 + 1] * SIDE + mesh.vertices[v * 2]];
      for (let t = 0; t < mesh.triangles.length; t += 3) {
        const corners = [...mesh.triangles.subarray(t, t + 3)];
        if (corners.every((v) => height(v) <= MOUNTAIN_EYE)) continue; // all haze: the sky's colour over whatever is behind
        faces.push({
          away: corners.reduce((sum, v) => sum + mountainDistance(mesh.vertices[v * 2 + 1]), 0),
          corners: corners.map((v) => {
            let at = index.get(v);
            if (at === undefined) {
              index.set(v, at = columns.length);
              columns.push(part * SIDE + mesh.vertices[v * 2]);
              rows.push(mesh.vertices[v * 2 + 1]);
              levels.push(Math.round(height(v)));
            }
            return at;
          }),
        });
      }
    });
    if (faces.length > triangles) continue;
    faces.sort((a, b) => b.away - a.away);
    return {
      sectors: [...sectors], columns: Uint16Array.from(columns), rows: Uint16Array.from(rows), heights: Int16Array.from(levels), triangles: Uint16Array.from(faces.flatMap((f) => f.corners)),
    };
  }
}

/** The photo: the sectors side by side as wide as they are, the nearest ground in the first row. */
const PHOTO = { width: 1024, height: 512, zoom: 10, quality: 70 };
async function photoMountains(origin: GeoPoint, sectors: readonly MountainSector[], source: WorldImagerySource) {
  const { width, height, zoom, quality } = PHOTO, needed = new Set<number>(), spots: [number, number][] = [], total = sectors.reduce((sum, s) => sum + s.width, 0);
  for (let row = 0; row < height; row++) {
    const d = mountainDistance((row + 0.5) / height * MOUNTAIN_ROWS);
    for (let col = 0; col < width; col++) {
      let across = (col + 0.5) / width * total, part = 0;
      while (across > sectors[part].width && part < sectors.length - 1) across -= sectors[part++].width;
      const spot = along(origin, (sectors[part].start + across) * RAD, d), [x, y] = mercatorPixel(...spot, zoom);
      spots.push(spot);
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) needed.add(Math.floor((x + dx) / TILE) * 65536 + Math.floor((y + dy) / TILE));
    }
  }
  const tiles = await gather([...needed].map((k) => [Math.floor(k / 65536), k % 65536]), async (x, y) => {
    const pixels = await imageryPixels(source, zoom, x, y);
    if (!pixels) throw new Error(`no ${source.id} photo at ${zoom}/${x}/${y}`); // rather than a black mountain
    return pixels;
  });
  const colour = sampler(tiles, zoom, 3), out = Buffer.alloc(width * height * 3);
  spots.forEach(([lat, lon], i) => { for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.round(colour(lat, lon, c)); });
  return sharp(out, { raw: { width, height, channels: 3 } }).jpeg({ quality, mozjpeg: true }).toBuffer();
}

/** Writes the place's two files, or takes them away where its skyline has nothing. Whether it has mountains. */
export async function buildMountains(origin: GeoPoint, source: WorldImagerySource, outDir: string): Promise<boolean> {
  const { heightAt, replaced } = await heightsAround(origin), sectors = mountainSectors(skylineAround(origin, heightAt));
  if (replaced) console.log(`  ${replaced} false heights left out`);
  if (!sectors.length) {
    for (const file of Object.values(MOUNTAIN_FILES)) rmSync(join(outDir, file), { force: true });
    console.log('  no mountains in sight');
    return false;
  }
  const mountains = meshMountains(origin, sectors, heightAt), bytes = encodeMountains(mountains), photo = await photoMountains(origin, sectors, source);
  writeFileSync(join(outDir, MOUNTAIN_FILES.mesh), bytes);
  writeFileSync(join(outDir, MOUNTAIN_FILES.photo), photo);
  console.log(`  ${sectors.map((s) => `${s.start}+${s.width}°`).join(', ')}: ${mountains.triangles.length / 3} triangles, ${mountains.columns.length} vertices, ${(bytes.length / 1000).toFixed(0)} + ${(photo.length / 1000).toFixed(0)} kB`);
  return true;
}
