// Global coarse world tile baker (z3 bundled offline ~1.5-2 MB; z6 server/CDN ~75-115 MB).
// Bakes both terrain (FLTR .bin from AWS Terrarium) and imagery (.jpg from NASA Blue Marble /
// EOX Sentinel-2 cloudless 2016 CC BY 4.0) across the entire globe for requested zoom levels.
//
// Tiles already on disk are skipped unless --force is passed, so large bakes (like z6: 4,096
// tiles) resume cleanly if interrupted.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { elevation } from './elevation.ts';
import { encodeTerrain, flattenToMesh, tileBounds, tileName, type TileKey } from './simCore.ts';
import { mercatorPixel } from './tiles.ts';
import { bakeSingleImageryTile, resolveSourcesById, type WorldImagerySource } from './worldImagery.ts';

const EARTH_CIRCUMFERENCE = 40075017;

/** Largest gap between a grid and the one made of every step-th sample. */
function coarseError(heights: Float32Array, size: number, step: number) {
  let worst = 0;
  for (let j = 0; j < size; j++) {
    const j0 = Math.min(size - 1 - step, Math.floor(j / step) * step), tz = (j - j0) / step;
    for (let i = 0; i < size; i++) {
      const i0 = Math.min(size - 1 - step, Math.floor(i / step) * step), tx = (i - i0) / step;
      const h = (r: number, c: number) => heights[r * size + c];
      const south = h(j0, i0) + (h(j0, i0 + step) - h(j0, i0)) * tx;
      const north = h(j0 + step, i0) + (h(j0 + step, i0 + step) - h(j0 + step, i0)) * tx;
      worst = Math.max(worst, Math.abs(south + (north - south) * tz - h(j, i)));
    }
  }
  return worst;
}

function every(heights: Float32Array, size: number, step: number) {
  const n = (size - 1) / step + 1, out = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) out[j * n + i] = heights[j * step * size + i * step];
  return { size: n, heights: out };
}

export async function bakeCoarseTerrainTile(tile: TileKey) {
  const { west, east, south, north } = tileBounds(tile);
  const k = tile.z <= 4 ? 5 : 6; // 33x33 at z<=4, 65x65 at z5-6
  const size = 2 ** k + 1;
  const heights = new Float32Array(size * size);
  for (let j = 0; j < size; j++) {
    const lat = south + (north - south) * j / (size - 1);
    for (let i = 0; i < size; i++) {
      const lon = west + (east - west) * i / (size - 1);
      const [px, py] = mercatorPixel(lat, lon, tile.z);
      heights[j * size + i] = Math.max(0, await elevation(tile.z, px, py));
    }
  }
  const tolerance = tile.z <= 3 ? 120 : tile.z <= 5 ? 50 : 25;
  let step = size - 1;
  while (step > 1 && coarseError(heights, size, step) > tolerance) step /= 2;
  const chunk = every(heights, size, step);
  flattenToMesh(chunk.heights, chunk.size, tolerance);
  const midLat = ((south + north) / 2) * Math.PI / 180;
  const width = Math.max(1000, (EARTH_CIRCUMFERENCE * Math.cos(midLat)) / 2 ** tile.z);
  return encodeTerrain(1, width, [chunk]);
}

export interface GlobalBakeOptions {
  outDir: string;
  terrain?: boolean;
  imagery?: boolean;
  pixels?: number;
  quality?: number;
  force?: boolean;
  concurrency?: number;
}

/** Runs async work across items with bounded concurrency. */
async function runPool<T>(items: readonly T[], concurrency: number, fn: (item: T, idx: number) => Promise<void>) {
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      await fn(items[i], i);
    }
  });
  await Promise.all(workers);
}

/** Bakes complete global terrain + imagery tile pyramids for each zoom level in `zooms`. */
export async function bakeGlobalZooms(db: DatabaseSync, zooms: readonly number[], options: GlobalBakeOptions) {
  const doTerrain = options.terrain !== false;
  const doImagery = options.imagery !== false;
  const concurrency = options.concurrency ?? 4;
  const terrainDir = join(options.outDir, 'terrain');
  const imageryDir = join(options.outDir, 'imagery');

  for (const z of zooms) {
    const n = 2 ** z;
    const tiles: TileKey[] = [];
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) tiles.push({ z, x, y });
    }
    const sources: WorldImagerySource[] = doImagery
      ? resolveSourcesById(db, z <= 5 ? ['world-nasa-bluemarble', 'world-eox-s2cloudless'] : ['world-eox-s2cloudless', 'world-nasa-bluemarble'])
      : [];
    const px = options.pixels ?? (z <= 3 ? 512 : 512);
    const quality = options.quality ?? (z <= 3 ? 75 : 78);

    console.log(
      `\nGlobal z${z} (${tiles.length} tiles): `
      + `${doTerrain ? 'terrain' : ''}${doTerrain && doImagery ? ' + ' : ''}`
      + `${doImagery ? `imagery (${px}px q${quality}: ${sources.map((s) => s.id).join(' → ')})` : ''}`,
    );

    let done = 0, tWritten = 0, tBytes = 0, iWritten = 0, iBytes = 0, skipped = 0;
    await runPool(tiles, concurrency, async (tile) => {
      const name = tileName(tile);
      let didWork = false;
      if (doTerrain) {
        const tf = join(terrainDir, `${name}.bin`);
        if (options.force || !existsSync(tf)) {
          const data = await bakeCoarseTerrainTile(tile);
          mkdirSync(dirname(tf), { recursive: true });
          writeFileSync(tf, data);
          tWritten++;
          tBytes += data.length;
          didWork = true;
        }
      }
      if (doImagery && sources.length) {
        const imf = join(imageryDir, `${name}.jpg`);
        if (options.force || !existsSync(imf)) {
          const jpeg = await bakeSingleImageryTile(tile, sources, { pixels: px, quality });
          if (jpeg) {
            mkdirSync(dirname(imf), { recursive: true });
            writeFileSync(imf, jpeg);
            iWritten++;
            iBytes += jpeg.length;
            didWork = true;
          }
        }
      }
      if (!didWork) skipped++;
      done++;
      if (done % 8 === 0 || done === tiles.length) {
        process.stdout.write(`\rz${z}: ${done}/${tiles.length} tiles (terrain ${(tBytes / 1e6).toFixed(2)} MB, imagery ${(iBytes / 1e6).toFixed(2)} MB)`);
      }
    });
    console.log(
      `\nz${z} complete: terrain ${tWritten} written (${(tBytes / 1e6).toFixed(2)} MB), `
      + `imagery ${iWritten} written (${(iBytes / 1e6).toFixed(2)} MB), ${skipped} already cached`
      + ` — total ${(tBytes / 1e6 + iBytes / 1e6).toFixed(2)} MB`,
    );
  }
}
