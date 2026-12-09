// Aerial photos for the maps' ground (FieldMap.imagery): fetches web-map tiles from each
// map's source, stitches them and resamples them onto the map's own grid (metres east and
// north of its origin, north up), and writes JPEGs into the web app's public folder.
// Tiles are cached in tools/.cache, so running it again downloads nothing.
//   pnpm --filter @f-light/tools ground [map id]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { localToGeo, type FieldMap, type GroundImage } from '../../packages/core/src/map.ts';
import { MAPS } from '../../packages/core/src/maps.ts';

/** Where each map's photos come from: a Web Mercator (EPSG:3857) tile cache, 256 px tiles. */
const SOURCES: Record<string, { tiles: string; maxZoom: number; credit: string }> = {
  marshfield: {
    // MassGIS 2025 aerial imagery, 15 cm. Public domain; MassGIS asks for this credit.
    tiles: 'https://tiles.arcgis.com/tiles/hGdibHYSPO59RG1h/arcgis/rest/services/Massachusetts_Aerial_Imagery_2025/MapServer/tile/{z}/{y}/{x}',
    maxZoom: 20,
    credit: 'MassGIS (Bureau of Geographic Information), Commonwealth of Massachusetts EOTSS',
  },
};

const here = dirname(fileURLToPath(import.meta.url));
const CACHE = join(here, '..', '.cache', 'tiles');
const PUBLIC = join(here, '..', '..', 'apps', 'web', 'public');
const TILE = 256;
const EARTH = 6378137; // Web Mercator's sphere, metres

/** Web Mercator pixel coordinates at zoom z (whole world 256·2^z pixels wide). */
function mercatorPixel(lat: number, lon: number, z: number): [number, number] {
  const size = TILE * 2 ** z;
  const x = (lon + 180) / 360 * size;
  const phi = lat * Math.PI / 180;
  const y = (1 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / Math.PI) / 2 * size;
  return [x, y];
}

/** The zoom whose ground resolution is at least as sharp as wanted (metres a pixel). */
function zoomFor(lat: number, wanted: number, maxZoom: number) {
  for (let z = 0; z <= maxZoom; z++) {
    const metres = 2 * Math.PI * EARTH * Math.cos(lat * Math.PI / 180) / (TILE * 2 ** z);
    if (metres <= wanted) return z;
  }
  return maxZoom;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One tile as raw RGB, from the cache or the source (politely: one at a time). */
async function tile(source: string, url: string, z: number, x: number, y: number) {
  const file = join(CACHE, source, String(z), String(y), `${x}`);
  if (!existsSync(file)) {
    const address = url.replace('{z}', String(z)).replace('{y}', String(y)).replace('{x}', String(x));
    let response: Response | undefined;
    for (let attempt = 0; attempt < 4; attempt++) {
      response = await fetch(address, { headers: { 'User-Agent': 'f-light-simulator map tools' } });
      if (response.ok || response.status === 404) break;
      await sleep(2000 * (attempt + 1));
    }
    if (!response?.ok) throw new Error(`${response?.status} for ${address}`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(await response.arrayBuffer()));
    await sleep(50);
  }
  const { data } = await sharp(readFileSync(file)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return data;
}

/**
 * Where the source has no photo (open sea, past a state's survey) its tiles are black. Large
 * black areas (not shadows or dark roofs), with a fringe where JPEG smears their edge, take
 * the average colour of the real pixels just beyond: the sea beside them, so the gap blends in.
 */
function fillNoData(rgb: Buffer, n: number) {
  const MIN_AREA = 5000, FRINGE = 3, RING = 12; // px
  const dark = (i: number) => rgb[i * 3] + rgb[i * 3 + 1] + rgb[i * 3 + 2] < 30;
  const mark = new Uint8Array(n * n); // 1: to fill, 2: sampled
  const seen = new Uint8Array(n * n);
  const neighbours = (i: number) => {
    const x = i % n, out: number[] = [];
    if (x > 0) out.push(i - 1);
    if (x < n - 1) out.push(i + 1);
    if (i >= n) out.push(i - n);
    if (i < n * n - n) out.push(i + n);
    return out;
  };
  // The large black areas, by flood fill.
  for (let start = 0; start < n * n; start++) {
    if (seen[start] || !dark(start)) continue;
    const area = [start];
    seen[start] = 1;
    for (let k = 0; k < area.length; k++) {
      for (const j of neighbours(area[k])) if (!seen[j] && dark(j)) { seen[j] = 1; area.push(j); }
    }
    if (area.length >= MIN_AREA) for (const i of area) mark[i] = 1;
  }
  // Grow them over the fringe, then mark a ring beyond to sample.
  let edge: number[] = [];
  for (let i = 0; i < n * n; i++) if (mark[i]) edge.push(i);
  for (let step = 0; step < FRINGE + RING; step++) {
    const next: number[] = [];
    for (const i of edge) {
      for (const j of neighbours(i)) if (!mark[j]) { mark[j] = step < FRINGE ? 1 : 2; next.push(j); }
    }
    edge = next;
  }
  const sum = [0, 0, 0];
  let count = 0, filled = 0;
  for (let i = 0; i < n * n; i++) {
    if (mark[i] !== 2) continue;
    for (let c = 0; c < 3; c++) sum[c] += rgb[i * 3 + c];
    count++;
  }
  if (!count) return;
  const fill = sum.map((v) => Math.round(v / count));
  // A little speckle, the same each build, like the waves in the photo around it.
  let seed = 1;
  const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  for (let i = 0; i < n * n; i++) {
    if (mark[i] !== 1) continue;
    const shade = noise() * 14;
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = Math.max(0, Math.min(255, Math.round(fill[c] + shade)));
    filled++;
  }
  console.log(`  filled ${filled} pixels without a photo with rgb(${fill.join(", ")})`);
}

/** The photo for one GroundImage of a map: resampled pixel by pixel from the tiles. */
async function build(map: FieldMap, image: GroundImage) {
  const origin = map.origin!;
  const [cx, cz] = image.centre ?? [0, 0];
  const source = SOURCES[map.id];
  const metres = 2 * image.half / image.pixels;
  const z = zoomFor(origin.lat, metres, source.maxZoom);
  // The tiles under the square, from its corners.
  const corners = [[-1, -1], [1, 1], [-1, 1], [1, -1]]
    .map(([sx, sz]) => mercatorPixel(...localToGeo(origin, cx + sx * image.half, cz + sz * image.half), z));
  const x0 = Math.floor(Math.min(...corners.map((c) => c[0])) / TILE);
  const x1 = Math.floor(Math.max(...corners.map((c) => c[0])) / TILE);
  const y0 = Math.floor(Math.min(...corners.map((c) => c[1])) / TILE);
  const y1 = Math.floor(Math.max(...corners.map((c) => c[1])) / TILE);
  const across = x1 - x0 + 1, down = y1 - y0 + 1;
  console.log(`${map.id} ${image.file}: zoom ${z}, ${across * down} tiles, ${metres.toFixed(2)} m a pixel`);
  const mosaic = Buffer.alloc(across * TILE * down * TILE * 3);
  const width = across * TILE;
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      const data = await tile(map.id, source.tiles, z, tx, ty);
      for (let row = 0; row < TILE; row++) {
        data.copy(mosaic, (((ty - y0) * TILE + row) * width + (tx - x0) * TILE) * 3, row * TILE * 3, (row + 1) * TILE * 3);
      }
    }
  }
  // Each output pixel: its point on the ground, where that falls in the mosaic, bilinear.
  const n = image.pixels;
  const out = Buffer.alloc(n * n * 3);
  for (let j = 0; j < n; j++) {
    const north = cz + image.half - (j + 0.5) * metres; // top row is north
    for (let i = 0; i < n; i++) {
      const east = cx - image.half + (i + 0.5) * metres;
      const [px, py] = mercatorPixel(...localToGeo(origin, east, north), z);
      const fx = px - x0 * TILE - 0.5, fy = py - y0 * TILE - 0.5;
      const ix = Math.max(0, Math.min(width - 2, Math.floor(fx)));
      const iy = Math.max(0, Math.min(down * TILE - 2, Math.floor(fy)));
      const ax = fx - ix, ay = fy - iy;
      for (let c = 0; c < 3; c++) {
        const at = (x: number, y: number) => mosaic[(y * width + x) * 3 + c];
        const top = at(ix, iy) * (1 - ax) + at(ix + 1, iy) * ax;
        const bottom = at(ix, iy + 1) * (1 - ax) + at(ix + 1, iy + 1) * ax;
        out[(j * n + i) * 3 + c] = Math.round(top * (1 - ay) + bottom * ay);
      }
    }
  }
  fillNoData(out, n);
  const file = join(PUBLIC, image.file);
  mkdirSync(dirname(file), { recursive: true });
  const jpeg = await sharp(out, { raw: { width: n, height: n, channels: 3 } }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  writeFileSync(file, jpeg);
  console.log(`  wrote ${image.file}, ${(jpeg.length / 1024).toFixed(0)} KB`);
}

const only = process.argv[2];
for (const map of MAPS) {
  if (!map.imagery || !map.origin || (only && map.id !== only)) continue;
  if (!SOURCES[map.id]) throw new Error(`No imagery source for ${map.id}`);
  for (const image of map.imagery) await build(map, image);
  console.log(`Credit: ${SOURCES[map.id].credit}`);
}
