// The eight-sided outline of what each of the trees' billboards and impostors shows, added to their trees.json as
// `outlines`. Only that is drawn: of a whole quad's pixels two in three were empty, and trees overlap many
// deep. Not the leaf clusters' sprigs: tried, and their triangles cost more than the empty pixels. Run by trees.ts
// and treeSet.ts, or by itself after changing the pictures:
//
//   node apps/tools/asset-pipeline/models/treeOutlines.ts [folder]
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { impostorGrid } from '../../../../packages/core/src/trees.ts';

/** A picture's cover, 0 to 255, its rows from the bottom up. */
export interface Cover { width: number; height: number; at(x: number, y: number): number }

/** A picture's alpha, any PNG sharp reads (Blender's and treeSet.ts's are 8-bit RGBA). */
export async function readCover(png: Buffer): Promise<Cover> {
  const { data, info } = await sharp(png).ensureAlpha().extractChannel('alpha').raw({ depth: 'uchar' }).toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  return { width, height, at: (x, y) => data[(height - 1 - y) * width + x] };
}

/**
 * Left, bottom, right, top, then each corner's x-intercept along bottom/top and y-intercept along left/right
 * (in order: left bottom, right bottom, right top, left top).
 */
export type Outline = [number, number, number, number, number, number, number, number, number, number, number, number];
/** Covered less than this, a pixel is not drawn wherever it falls (half is the least that is). */
const SEEN = 8;

/** Largest triangle [cx, cy] cut from a local (0, 0) corner staying at least padNorm outside pts. */
function bestCornerCut(pts: [number, number][], maxX: number, maxY: number, padNorm: number): [number, number] {
  if (maxX <= 0 || maxY <= 0 || !pts.length) return [0, 0];
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const pareto: [number, number][] = [];
  let minV = Infinity;
  for (const p of pts) {
    if (p[1] < minV) {
      pareto.push(p);
      minV = p[1];
    }
  }
  if (pareto.some(([u, v]) => u <= padNorm && v <= padNorm)) return [0, 0];

  const normals: [number, number][] = [];
  for (let i = 0; i < 60; i++) {
    const a = 0.03 + (i / 59) * (Math.PI / 2 - 0.06);
    normals.push([Math.cos(a), Math.sin(a)]);
  }
  for (let i = 0; i < pareto.length - 1; i++) {
    const [ua, va] = pareto[i], [ub, vb] = pareto[i + 1];
    const du = ub - ua, dv = va - vb;
    if (du > 0 && dv > 0) {
      const len = Math.hypot(du, dv);
      normals.push([dv / len, du / len]);
    }
  }

  let bestCx = 0, bestCy = 0, bestArea = 0;
  for (const [nx, ny] of normals) {
    let d = Infinity;
    for (const [u, v] of pareto) d = Math.min(d, nx * u + ny * v);
    d -= padNorm;
    if (d <= 0) continue;
    const cx = d / nx, cy = d / ny;
    if (cx <= maxX && cy <= maxY && cx * cy > bestArea) {
      bestCx = cx; bestCy = cy; bestArea = cx * cy;
    }
  }

  // Check boundary cuts touching cx = maxX.
  let cy = maxY;
  for (let it = 0; it < 6; it++) {
    const pad = padNorm * Math.hypot(maxX, cy);
    let next = maxY;
    for (const [u, v] of pareto) {
      if (u < maxX - 1e-12) next = Math.min(next, (maxX * v - pad) / (maxX - u));
    }
    cy = Math.max(0, next);
  }
  if (cy > 0) {
    const pad = padNorm * Math.hypot(maxX, cy);
    if (pareto.every(([u, v]) => cy * u + maxX * v - maxX * cy >= pad - 1e-12) && maxX * cy > bestArea) {
      bestCx = maxX; bestCy = cy; bestArea = maxX * cy;
    }
  }

  // Check boundary cuts touching cy = maxY.
  let cx = maxX;
  for (let it = 0; it < 6; it++) {
    const pad = padNorm * Math.hypot(cx, maxY);
    let next = maxX;
    for (const [u, v] of pareto) {
      if (v < maxY - 1e-12) next = Math.min(next, (maxY * u - pad) / (maxY - v));
    }
    cx = Math.max(0, next);
  }
  if (cx > 0) {
    const pad = padNorm * Math.hypot(cx, maxY);
    if (pareto.every(([u, v]) => maxY * u + cx * v - cx * maxY >= pad - 1e-12) && cx * maxY > bestArea) {
      bestCx = cx; bestCy = maxY; bestArea = cx * maxY;
    }
  }
  return [bestCx, bestCy];
}

/**
 * The outline of what the square of size pixels with its corner at x0, y0 shows, in the square's own 0 to 1 and
 * pad pixels wider. box: the rectangle whose corners to cut; none: the smallest there is.
 */
export function outline(cover: Cover, x0: number, y0: number, size: number, pad: number, box?: readonly number[]): Outline {
  let left = Infinity, right = -Infinity, low = Infinity, high = -Infinity;
  const minY = new Int32Array(size).fill(size);
  const maxY = new Int32Array(size).fill(-1);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (cover.at(x0 + x, y0 + y) < SEEN) continue;
      left = Math.min(left, x); right = Math.max(right, x + 1);
      low = Math.min(low, y); high = Math.max(high, y + 1);
      if (y < minY[x]) minY[x] = y;
      if (y > maxY[x]) maxY[x] = y;
    }
  }
  if (left > right) return [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
  const edge = (v: number) => Math.min(1, Math.max(0, v / size));
  const [l, b, r, t] = box ?? [edge(left - pad), edge(low - pad), edge(right + pad), edge(high + pad)];
  const W = r - l, H = t - b, padNorm = pad / size;
  const c0: [number, number][] = [], c1: [number, number][] = [], c2: [number, number][] = [], c3: [number, number][] = [];
  for (let x = left; x < right; x++) {
    if (maxY[x] < 0) continue;
    const uxL = x / size - l, uxR = r - (x + 1) / size;
    const vyB = minY[x] / size - b, vyT = t - (maxY[x] + 1) / size;
    c0.push([uxL, vyB]);
    c1.push([uxR, vyB]);
    c2.push([uxR, vyT]);
    c3.push([uxL, vyT]);
  }
  let [cx0, cy0] = bestCornerCut(c0, W, H, padNorm);
  let [cx1, cy1] = bestCornerCut(c1, W, H, padNorm);
  let [cx2, cy2] = bestCornerCut(c2, W, H, padNorm);
  let [cx3, cy3] = bestCornerCut(c3, W, H, padNorm);
  if (cx0 + cx1 > W) { const s = W / (cx0 + cx1); cx0 *= s; cx1 *= s; }
  if (cx3 + cx2 > W) { const s = W / (cx3 + cx2); cx3 *= s; cx2 *= s; }
  if (cy0 + cy3 > H) { const s = H / (cy0 + cy3); cy0 *= s; cy3 *= s; }
  if (cy1 + cy2 > H) { const s = H / (cy1 + cy2); cy1 *= s; cy2 *= s; }
  return [l, b, r, t, l + cx0, r - cx1, r - cx2, l + cx3, b + cy0, b + cy1, t - cy2, t - cy3];
}

/** In 255ths, strictly outward so nothing shown is clipped: how the impostors' are kept, twelve bytes a view. */
export function inBytes([l, b, r, t, x0, x1, x2, x3, y0, y1, y2, y3]: Outline): number[] {
  const down = (v: number) => Math.floor(v * 255), up = (v: number) => Math.ceil(v * 255);
  return [down(l), down(b), up(r), up(t), down(x0), up(x1), up(x2), down(x3), down(y0), down(y1), up(y2), up(y3)];
}

type Crop = [number, number, number, number];
interface Info { kinds: string[]; sides: number; grid: number; tops?: unknown; crops: { billboards: Crop[][]; impostor: Crop[]; sprigs: Crop[] }; outlines?: unknown }

/** Works out the outlines of a folder's pictures and writes them in its trees.json. */
export async function addOutlines(folder: string) {
  const file = join(folder, 'trees.json'), info = JSON.parse(readFileSync(file, 'utf8')) as Info, { kinds, sides, grid, crops } = info;
  const picture = (name: string) => readCover(readFileSync(join(folder, `${name}.png`)));
  const [billboards, impostor, crowns] = await Promise.all([picture('billboards'), picture('impostor'), crops.sprigs.length > 0 ? picture('crowns') : undefined]);
  const short = ([x0, x1, x2, x3, y0, y1, y2, y3]: number[], [l, b, r, t]: Crop) => {
    const down = (v: number, lo: number) => Math.max(lo, Math.floor(v * 1e4) / 1e4);
    const up = (v: number, hi: number) => Math.min(hi, Math.ceil(v * 1e4) / 1e4);
    return [down(x0, l), up(x1, r), up(x2, r), down(x3, l), down(y0, b), down(y1, b), up(y2, t), up(y3, t)];
  };
  const views = (cover: Cover, rows: number) => {
    const size = cover.width / (sides + (info.tops ? 1 : 0));
    return kinds.map((_, k) => crops.billboards[k].map((box, v) => short(outline(cover, v * size, rows * k * size, size, 3, box).slice(4), box)));
  };
  const [cols, rows] = impostorGrid(kinds.length);
  const cell = impostor.height / (rows * grid);
  info.outlines = {
    billboards: views(billboards, 2),
    ...crowns && { crowns: views(crowns, 1) },
    impostor: kinds.map((_, k) => {
      const kc = k % cols, kr = Math.floor(k / cols);
      return Array.from({ length: grid * grid }, (_, i) =>
        inBytes(outline(impostor, (kc * grid + i % grid) * cell, (kr * grid + Math.floor(i / grid)) * cell, cell, 2)));
    }),
  };
  // A short list on one line: the impostors' alone are 320.
  writeFileSync(file, `${JSON.stringify(info, null, 2).replace(/\[[^[\]{}]*\]/g, (list) => list.replace(/\s+/g, ' ').replace('[ ', '[').replace(' ]', ']'))}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  await addOutlines(resolve(process.argv[2] ?? join(import.meta.dirname, '../../../web/public/trees')));
}
