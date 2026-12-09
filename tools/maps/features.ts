// Buildings and trees for maps on real places, from public data:
// - building footprints (polygons) become boxes on their footprint's smallest enclosing
//   rectangle, with heights and roofs guessed from size and place (the data has no heights);
//   written into core (they are solid) as packages/core/src/data/<map>-buildings.json;
// - forest in a land-cover raster becomes trees on a jittered grid, written for the
//   renderer as apps/web/public/maps/<map>/trees.bin.
// Answers are cached in tools/.cache, so running it again downloads nothing.
//   pnpm --filter @f-light/tools features [map id]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { geoToLocal, localToGeo, random, type FieldMap, type GeoPoint } from '../../packages/core/src/map.ts';
import { MAPS } from '../../packages/core/src/maps.ts';
import type { BuildingRow } from '../../packages/core/src/buildings.ts';

interface Sources {
  /** ArcGIS feature layer of footprint polygons. */
  footprints: string;
  /** ArcGIS image service of land-cover classes, and which classes are trees: kind per class. */
  landCover: string;
  forest: Record<number, TreeKind>;
  /** Buildings are fetched this far from the origin (square measure), trees this far. */
  buildingReach: number;
  treeReach: number;
  /** Which buildings are the airport's: inside this test, in metres east and north. */
  airport: (x: number, z: number) => boolean;
  /** Where no trees grow, whatever the land cover says (it can be older than the photos). */
  treeless: (x: number, z: number) => boolean;
}

/** Runway axes (see marshfield.ts): along towards 24, across to the right (south-east). */
const marshfieldRunway = (x: number, z: number) => {
  const h = 46.09 * Math.PI / 180;
  return { along: x * Math.sin(h) + z * Math.cos(h), across: x * Math.cos(h) - z * Math.sin(h) };
};

/** 0 deciduous, 1 evergreen, 2 swamp (forested wetland: shorter, sparser). */
type TreeKind = 0 | 1 | 2;

const SOURCES: Record<string, Sources> = {
  marshfield: {
    footprints: 'https://services1.arcgis.com/hGdibHYSPO59RG1h/ArcGIS/rest/services/Building_Structures/FeatureServer/0',
    landCover: 'https://gis.eea.mass.gov/imgsvr/rest/services/Hosted/Massachusetts_C_CAP_Land_Cover_High_Res_2016/ImageServer',
    forest: { 9: 0, 10: 1, 13: 2 },
    buildingReach: 2500,
    treeReach: 1000,
    airport: (x, z) => {
      // The apron and hangars are 60-270 m north-west of the runway's middle third.
      const { along, across } = marshfieldRunway(x, z);
      return along > -420 && along < 120 && across < -60 && across > -270;
    },
    treeless: (x, z) => {
      // Cleared for the runway (2016 land cover still has trees here): its sides up to the
      // apron and the scrub south-east, and the approaches, 300 m past each end.
      const { along, across } = marshfieldRunway(x, z);
      return Math.abs(along) < 900 && across > -110 && across < 150;
    },
  },
};

const here = dirname(fileURLToPath(import.meta.url));
const CACHE = join(here, '..', '.cache');
const CORE_DATA = join(here, '..', '..', 'packages', 'core', 'src', 'data');
const PUBLIC = join(here, '..', '..', 'apps', 'web', 'public');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A GET with retries, cached on disk under key. */
async function cached(key: string, url: string): Promise<Buffer> {
  const file = join(CACHE, key);
  if (existsSync(file)) return readFileSync(file);
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, { headers: { 'User-Agent': 'f-light-simulator map tools' } });
    if (response.ok) {
      const body = Buffer.from(await response.arrayBuffer());
      if (!body.subarray(0, 200).toString().includes('"error"')) {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, body);
        await sleep(100);
        return body;
      }
    }
    if (attempt >= 3) throw new Error(`Failed: ${url}`);
    await sleep(2000 * (attempt + 1));
  }
}

// --- Buildings -------------------------------------------------------------------------

type Point = [number, number];

/** Convex hull (monotone chain), counter-clockwise. */
function hull(points: Point[]): Point[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const q of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  return [...half(p), ...half([...p].reverse())];
}

/** The smallest rectangle around the points: one of its sides lies on a hull edge. */
function rectangle(points: Point[]) {
  const h = hull(points);
  let best = { area: Infinity, x: 0, z: 0, width: 0, length: 0, heading: 0 };
  for (let i = 0; i < h.length; i++) {
    const [ax, az] = h[i], [bx, bz] = h[(i + 1) % h.length];
    const angle = Math.atan2(bx - ax, bz - az); // edge direction as a heading (from +z towards +x)
    const sin = Math.sin(angle), cos = Math.cos(angle);
    let minA = Infinity, maxA = -Infinity, minC = Infinity, maxC = -Infinity;
    for (const [x, z] of h) {
      const along = x * sin + z * cos, across = x * cos - z * sin;
      minA = Math.min(minA, along); maxA = Math.max(maxA, along);
      minC = Math.min(minC, across); maxC = Math.max(maxC, across);
    }
    const area = (maxA - minA) * (maxC - minC);
    if (area < best.area) {
      const a = (minA + maxA) / 2, c = (minC + maxC) / 2;
      best = { area, x: a * sin + c * cos, z: a * cos - c * sin, length: maxA - minA, width: maxC - minC, heading: angle };
    }
  }
  // Length along the longer side, which is where a pitched roof's ridge runs.
  if (best.width > best.length) {
    best = { ...best, width: best.length, length: best.width, heading: best.heading + Math.PI / 2 };
  }
  best.heading = ((best.heading % Math.PI) + Math.PI) % Math.PI; // a box looks the same turned half round
  return best;
}

/** Height and roof from what a building probably is, varied by a seed per building. */
function shape(area: number, width: number, airport: boolean, rand: () => number) {
  const pitched = (eave: number, slope: number) => ({ eave, ridge: eave + width / 2 * slope });
  if (airport) {
    if (area > 300) return { kind: 'hangar' as const, ...pitched(5.5 + rand() * 2, 0.22) };
    return { kind: 'building' as const, ...pitched(3.5 + rand(), 0.5) };
  }
  if (area < 60) return { kind: 'house' as const, ...pitched(2.6, 0.6) }; // sheds, garages
  if (area < 350) return { kind: 'house' as const, ...pitched(rand() < 0.5 ? 3.2 : 5.8, 0.55 + rand() * 0.25) };
  if (area < 1500) {
    return rand() < 0.5
      ? { kind: 'building' as const, eave: 6 + rand() * 3, ridge: 0 }
      : { kind: 'building' as const, ...pitched(5 + rand() * 2, 0.3) };
  }
  return { kind: 'building' as const, eave: 8 + rand() * 6, ridge: 0 }; // apartments, shops: flat
}

async function buildings(map: FieldMap, s: Sources) {
  const origin = map.origin!;
  const seen = new Set<number>();
  const rows: BuildingRow[] = [];
  const CELL = 500;
  for (let cz = -s.buildingReach; cz < s.buildingReach; cz += CELL) {
    for (let cx = -s.buildingReach; cx < s.buildingReach; cx += CELL) {
      const [south, west] = localToGeo(origin, cx, cz);
      const [north, east] = localToGeo(origin, cx + CELL, cz + CELL);
      for (let offset = 0; ; offset += 2000) {
        const url = `${s.footprints}/query?where=1%3D1&geometry=${west},${south},${east},${north}`
          + '&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects'
          + `&outFields=OBJECTID&returnGeometry=true&outSR=4326&resultOffset=${offset}&resultRecordCount=2000&f=geojson`;
        const json = JSON.parse((await cached(`footprints/${map.id}/${cx}_${cz}_${offset}.json`, url)).toString());
        for (const f of json.features ?? []) {
          const id = f.properties.OBJECTID as number;
          if (seen.has(id)) continue;
          seen.add(id);
          const rings: number[][][] = f.geometry.type === 'Polygon' ? f.geometry.coordinates : f.geometry.coordinates.flat();
          const points = rings[0].map(([lon, lat]) => geoToLocal(origin, lat, lon));
          if (points.length < 3) continue;
          const r = rectangle(points);
          if (r.width < 2 || r.length < 2) continue;
          if (Math.max(Math.abs(r.x), Math.abs(r.z)) > s.buildingReach) continue;
          const b = shape(r.area, r.width, s.airport(r.x, r.z), random(id));
          const round = (v: number, places = 1) => Number(v.toFixed(places));
          rows.push([round(r.x), round(r.z), round(r.width), round(r.length), round(r.heading, 3),
            round(b.eave), round(b.ridge), b.kind]);
        }
        if (!json.properties?.exceededTransferLimit && (json.features?.length ?? 0) < 2000) break;
      }
    }
  }
  mkdirSync(CORE_DATA, { recursive: true });
  const file = join(CORE_DATA, `${map.id}-buildings.json`);
  writeFileSync(file, `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);
  const counts = rows.reduce<Record<string, number>>((c, r) => ({ ...c, [r[7]]: (c[r[7]] ?? 0) + 1 }), {});
  console.log(`${map.id}: ${rows.length} buildings`, counts);
}

// --- Trees -----------------------------------------------------------------------------

/** Land-cover classes over the square, one byte a metre, north up. */
async function landCover(map: FieldMap, s: Sources, origin: GeoPoint) {
  const size = 2 * s.treeReach; // 1 m a pixel
  const [south, west] = localToGeo(origin, -s.treeReach, -s.treeReach);
  const [north, east] = localToGeo(origin, s.treeReach, s.treeReach);
  const url = `${s.landCover}/exportImage?bbox=${west},${south},${east},${north}&bboxSR=4326&imageSR=4326`
    + `&size=${size},${size}&format=tiff&pixelType=U8&interpolation=RSP_NearestNeighbor&f=image`;
  const tiff = await cached(`landcover/${map.id}_${s.treeReach}.tif`, url);
  const { data, info } = await sharp(tiff).raw().toBuffer({ resolveWithObject: true });
  return { data, info, south, west, north, east };
}

async function trees(map: FieldMap, s: Sources) {
  const origin = map.origin!;
  const cover = await landCover(map, s, origin);
  const { width, height, channels } = cover.info;
  const classAt = (x: number, z: number) => {
    const [lat, lon] = localToGeo(origin, x, z);
    const i = Math.floor((lon - cover.west) / (cover.east - cover.west) * width);
    const j = Math.floor((cover.north - lat) / (cover.north - cover.south) * height);
    if (i < 0 || j < 0 || i >= width || j >= height) return 0;
    return cover.data[(j * width + i) * channels];
  };
  // A jittered grid: one tree a cell where the cell's point is forest (swamp: every other).
  const SPACING = 9;
  const rand = random(17);
  const out: number[] = [];
  for (let z = -s.treeReach; z < s.treeReach; z += SPACING) {
    for (let x = -s.treeReach; x < s.treeReach; x += SPACING) {
      const tx = x + rand() * SPACING, tz = z + rand() * SPACING, r = rand();
      const kind = s.forest[classAt(tx, tz)];
      if (kind === undefined || (kind === 2 && r < 0.5) || s.treeless(tx, tz)) continue;
      const tall = kind === 2 ? 5 + r * 6 : 11 + r * 9;
      out.push(Math.round(tx * 10), Math.round(tz * 10), Math.round(tall * 10), kind);
    }
  }
  const file = join(PUBLIC, 'maps', map.id, 'trees.bin');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.from(new Int16Array(out).buffer));
  console.log(`${map.id}: ${out.length / 4} trees, ${(out.length * 2 / 1024).toFixed(0)} KB`);
}

const only = process.argv[2];
for (const map of MAPS) {
  const s = SOURCES[map.id];
  if (!s || !map.origin || (only && map.id !== only)) continue;
  await buildings(map, s);
  await trees(map, s);
}
