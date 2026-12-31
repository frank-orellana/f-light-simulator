// The airport's buildings as they are, where a public laser scan covers it: the box and the roof of each
// from the scan's points on it (roofFit.ts), and the paint of its roof from the photo. What the points
// say too little of keeps the size its outline gave it.
import { createLazPerf } from 'laz-perf';
import type { Box, Footprint, Part } from './footprints.ts';
import { fitRoofs, type RoofFit } from './roofFit.ts';
import { scanPieces, type Bounds } from './scanPieces.ts';
import { geoToLocal, localToGeo, paintsFor, random, ROOF_PAINTS, type BuildingKind, type BuildingLook, type GeoPoint, type RoofPaint } from './simCore.ts';
import { mercatorPixel, TILE, tile, zoomFor } from './tiles.ts';

/** What the scan's points are on: USGS's marks. */
const PLAIN = 1, GROUND = 2, BUILDING = 6;
/** How near to each other the points are that are read, m: a small hangar has a thousand. */
const SPACING = 0.6;
/** Where the ground beside a building is looked for: from and to this far off its walls, m. */
const BESIDE = [1, 6] as const;
/** What is left out along the walls of a roof on the photo, and how near to each other its pixels are read, m. */
const PHOTO_EDGE = 1, PHOTO_STEP = 0.3;
/** A hangar: more ground than this, m², most of it under one roof that is no steeper, rise per metre. */
const HANGAR = { area: 300, share: 0.7, slope: 0.36 };

/** A USGS project's name, such as MA_CentralEastern_1_2021, in the public bucket of its scans; the photo's tiles. */
export interface AirportScan { project: string; photo?: { sourceId: string; tiles: string; maxZoom: number } }
export type AirportBuilding = Footprint & { id: number; kind: BuildingKind; look?: BuildingLook };

/** The sources row of the scan. */
export const LIDAR_SOURCE_ID = 'us-3dep-lidar-ept';
const USGS = 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/';
const median = (list: number[]) => list.sort((a, b) => a - b)[list.length >> 1];
const around = (box: Box, reach: number) => Math.hypot(box.width, box.length) / 2 + reach;

/** How far a place is outside a box's walls, m (less than 0: inside). */
function outside(box: Box, x: number, z: number): number {
  const dx = x - box.x, dz = z - box.z, sin = Math.sin(box.heading), cos = Math.cos(box.heading);
  return Math.max(Math.abs(dx * cos - dz * sin) - box.width / 2, Math.abs(dx * sin + dz * cos) - box.length / 2);
}

/** The scan's points near each of the boxes: three numbers each, x, z and height; on: what may be a roof. */
async function pointsNear(origin: GeoPoint, project: string, boxes: readonly Box[]) {
  const bounds = boxes.map((b): Bounds => {
    const r = around(b, BESIDE[1]), [south, west] = localToGeo(origin, b.x - r, b.z - r), [north, east] = localToGeo(origin, b.x + r, b.z + r);
    return { south, west, north, east };
  });
  const near = boxes.map(() => ({ marked: [] as number[], loose: [] as number[], ground: [] as number[] }));
  const laz = await createLazPerf();
  for (const piece of await scanPieces(`${USGS}${project}/`, project, bounds, { spacing: SPACING })) {
    const points = await piece(laz);
    for (let k = points.count; k > 0; k--) {
      const { x: mapX, y: mapY, height, kind, last } = points.next();
      if (kind !== GROUND && kind !== BUILDING && !(kind === PLAIN && last)) continue;
      const [lat, lon] = points.at(mapX, mapY);
      let at: [number, number] | undefined;
      bounds.forEach((b, i) => {
        if (lat < b.south || lat > b.north || lon < b.west || lon > b.east) return;
        at ??= geoToLocal(origin, lat, lon) as [number, number];
        const off = outside(boxes[i], ...at);
        if (kind === GROUND) { if (off > BESIDE[0] && off < BESIDE[1]) near[i].ground.push(height); }
        else if (off < 0) near[i][kind === BUILDING ? 'marked' : 'loose'].push(at[0], at[1], height);
      });
    }
    points.free();
  }
  const isMarked = near.some((n) => n.marked.length);
  return near.map((n) => ({ on: isMarked ? n.marked : n.loose, ground: n.ground.length ? median(n.ground) : undefined }));
}

/** A fitted roof as a building's part. */
const partOf = ({ box, eave, rise, shape }: RoofFit): Part => ({
  ...box, eave, ...(rise > 0 && { roof: { slope: rise / (box.width / 2), highest: rise, ...(shape && { shape }) } }),
});

/** Whether these roofs are a hangar's: large, and most of it one low roof. */
export function isHangar(fits: readonly RoofFit[]): boolean {
  const size = ({ box }: RoofFit) => box.width * box.length, all = fits.reduce((sum, f) => sum + size(f), 0), [main] = fits;
  return all > HANGAR.area && size(main) > HANGAR.share * all
    && (main.shape === 'round' || main.rise / (main.shape ? main.box.width : main.box.width / 2) < HANGAR.slope);
}

/** A photo is paler than paint, even black shingles in the sun: what is white on it (0..1), and the power that makes the rest as dark as it is. */
const WHITE = 0.95, PALE = 2.4;
/** How much more a tint says than how light a roof is: that, the sun and the photo change. */
const TINT = 4;

/** The paint nearest to a roof's pixels, red, green and blue each (0..255). Its lit half counts: the rest is a slope turned from the sun, or shadow. */
export function roofPaint(pixels: readonly (readonly number[])[]): RoofPaint | undefined {
  if (!pixels.length) return undefined;
  const lit = [...pixels].sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]).slice(pixels.length >> 1);
  const colour = [0, 1, 2].map((c) => (median(lit.map((p) => p[c])) / 255 / WHITE) ** PALE);
  const far = (paint: RoofPaint) => {
    const [r, g, b] = ROOF_PAINTS[paint].map((v, c) => v - colour[c]);
    return r * r + g * g + b * b + TINT * ((r - g) ** 2 + (g - b) ** 2);
  };
  return (Object.keys(ROOF_PAINTS) as RoofPaint[]).reduce((best, paint) => (far(paint) < far(best) ? paint : best));
}

/** Reads the photo's pixels over boxes, their edges left out. */
function photoReader(origin: GeoPoint, { sourceId, tiles, maxZoom }: NonNullable<AirportScan['photo']>) {
  const zoom = zoomFor(origin.lat, PHOTO_STEP, maxZoom), kept = new Map<string, ReturnType<typeof tile>>();
  return async (boxes: readonly Box[]) => {
    const pixels: number[][] = [];
    for (const box of boxes) {
      const r = around(box, 0);
      for (let z = box.z - r; z < box.z + r; z += PHOTO_STEP) for (let x = box.x - r; x < box.x + r; x += PHOTO_STEP) {
        if (outside(box, x, z) > -PHOTO_EDGE) continue;
        const [px, py] = mercatorPixel(...(localToGeo(origin, x, z) as [number, number]), zoom), i = Math.floor(px / TILE), j = Math.floor(py / TILE), key = `${i}/${j}`;
        if (!kept.has(key)) kept.set(key, tile(sourceId, tiles, zoom, i, j));
        const at = 3 * ((Math.floor(py) - j * TILE) * TILE + Math.floor(px) - i * TILE), data = await kept.get(key)!;
        pixels.push([data[at], data[at + 1], data[at + 2]]);
      }
    }
    return pixels;
  };
}

/** Gives these buildings, the airport's, their real roofs, and paints: the roof's own, and walls that go with it. */
export async function seeAirport(origin: GeoPoint, { project, photo }: AirportScan, buildings: readonly AirportBuilding[]): Promise<void> {
  const parts = buildings.flatMap((b) => b.parts), near = await pointsNear(origin, project, parts), read = photo && photoReader(origin, photo);
  for (const b of buildings) {
    const fits = b.parts.map((part) => {
      const { on, ground } = near[parts.indexOf(part)];
      return ground === undefined ? [] : fitRoofs(part, on, ground);
    });
    if (fits.every((f) => f.length)) {
      const all = fits.flat().sort((p, q) => q.box.width * q.box.length - p.box.width * p.box.length);
      b.parts = all.map(partOf);
      b.measured = true;
      b.kind = isHangar(all) ? 'hangar' : 'building';
    }
    const cover = read && roofPaint(await read(b.parts));
    b.look = paintsFor(random(b.id)(), cover);
  }
  console.log(`${project}: the roofs of ${buildings.filter((b) => b.measured).length} of the airport's ${buildings.length} buildings`);
}
