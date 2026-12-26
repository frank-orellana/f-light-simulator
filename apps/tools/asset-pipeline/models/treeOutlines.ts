// The eight-sided outline of what each of the trees' billboards and impostors shows, added to their trees.json as
// `outlines`. Only that is drawn: of a whole quad's pixels two in three were empty, and trees overlap many
// deep. Not the leaf clusters' sprigs: tried, and their triangles cost more than the empty pixels. Run by trees.ts and tree-review/bakeSet.mjs, or by itself after changing the pictures:
//
//   node apps/tools/asset-pipeline/models/treeOutlines.ts [folder]
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { inflateSync } from 'node:zlib';

/** A picture's cover, 0 to 255, its rows from the bottom up. */
export interface Cover { width: number; height: number; at(x: number, y: number): number }

/** The alpha of a PNG with 8 bits a channel and alpha, not interlaced: what Blender and bakeSet.mjs write. */
export function readCover(png: Buffer): Cover {
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20), parts: Buffer[] = [];
  if (png[24] !== 8 || png[25] !== 6 || png[28] !== 0) throw new Error('Not an 8-bit RGBA picture');
  for (let at = 8; at < png.length;) {
    const size = png.readUInt32BE(at);
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + size));
    at += size + 12;
  }
  const data = inflateSync(Buffer.concat(parts)), row = 4 * width, out = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) {
    const filter = data[y * (row + 1)], from = y * (row + 1) + 1, to = y * row;
    for (let x = 0; x < row; x++) {
      const left = x < 4 ? 0 : out[to + x - 4], up = y ? out[to + x - row] : 0, corner = x < 4 || !y ? 0 : out[to + x - row - 4];
      const near = left + up - corner, a = Math.abs(near - left), b = Math.abs(near - up), c = Math.abs(near - corner);
      const guess = [0, left, up, (left + up) >> 1, a <= b && a <= c ? left : b <= c ? up : corner][filter];
      out[to + x] = data[from + x] + guess;
    }
  }
  return { width, height, at: (x, y) => out[(height - 1 - y) * row + 4 * x + 3] };
}

/** Left, bottom, right, top, then how much of each corner is cut off along both its sides: left bottom, right bottom, right top, left top. */
export type Outline = [number, number, number, number, number, number, number, number];
/** Covered less than this, a pixel is not drawn wherever it falls (half is the least that is). */
const SEEN = 8;

/**
 * The outline of what the square of size pixels with its corner at x0, y0 shows, in the square's own 0 to 1 and
 * pad pixels wider. box: the rectangle whose corners to cut; none: the smallest there is.
 */
export function outline(cover: Cover, x0: number, y0: number, size: number, pad: number, box?: readonly number[]): Outline {
  let left = Infinity, right = -Infinity, low = Infinity, high = -Infinity, lowSum = Infinity, highSum = -Infinity, lowDiff = Infinity, highDiff = -Infinity;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (cover.at(x0 + x, y0 + y) < SEEN) continue;
      left = Math.min(left, x); right = Math.max(right, x + 1);
      low = Math.min(low, y); high = Math.max(high, y + 1);
      lowSum = Math.min(lowSum, x + y); highSum = Math.max(highSum, x + y + 2);
      lowDiff = Math.min(lowDiff, x - y - 1); highDiff = Math.max(highDiff, x - y + 1);
    }
  }
  if (left > right) return [0.5, 0.5, 0.5, 0.5, 0, 0, 0, 0];
  const edge = (v: number) => Math.min(1, Math.max(0, v / size)), slant = pad * Math.SQRT2;
  const [l, b, r, t] = box ?? [edge(left - pad), edge(low - pad), edge(right + pad), edge(high + pad)];
  const most = Math.min(r - l, t - b) / 2; // two on one side never meet
  const cut = (v: number) => Math.min(most, Math.max(0, v));
  return [l, b, r, t,
    cut((lowSum - slant) / size - l - b), cut(r - b - (highDiff + slant) / size),
    cut(r + t - (highSum + slant) / size), cut((lowDiff - slant) / size - l + t)];
}

/** In 255ths, never less than there is: how the impostors' are kept, eight bytes a view. */
export function inBytes([l, b, r, t, ...cuts]: Outline): number[] {
  const box = [Math.floor(l * 255), Math.floor(b * 255), Math.ceil(r * 255), Math.ceil(t * 255)], [L, B, R, T] = box.map((v) => v / 255);
  // The corner moved out: as much more is cut, so that the line stays where it is.
  const moved = [l - L + b - B, R - r + b - B, R - r + T - t, l - L + T - t];
  return [...box, ...cuts.map((c, i) => c > 0 ? Math.floor((c + moved[i]) * 255) : 0)];
}

type Crop = [number, number, number, number];
interface Info { kinds: string[]; sides: number; grid: number; tops?: unknown; crops: { billboards: Crop[][]; impostor: Crop[]; sprigs: Crop[] }; outlines?: unknown }

/** Works out the outlines of a folder's pictures and writes them in its trees.json. */
export function addOutlines(folder: string) {
  const file = join(folder, 'trees.json'), info = JSON.parse(readFileSync(file, 'utf8')) as Info, { kinds, sides, grid, crops } = info;
  const picture = (name: string) => readCover(readFileSync(join(folder, `${name}.png`)));
  const short = (cuts: number[]) => cuts.map((c) => Math.floor(c * 1e4) / 1e4);
  const views = (name: string, rows: number) => {
    const cover = picture(name), size = cover.width / (sides + (info.tops ? 1 : 0));
    return kinds.map((_, k) => crops.billboards[k].map((box, v) => short(outline(cover, v * size, rows * k * size, size, 3, box).slice(4))));
  };
  const near = crops.sprigs.length > 0, impostor = picture('impostor'), cell = impostor.height / grid;
  info.outlines = {
    billboards: views('billboards', 2),
    ...near && { crowns: views('crowns', 1) },
    impostor: kinds.map((_, k) => Array.from({ length: grid * grid }, (_, i) =>
      inBytes(outline(impostor, (k * grid + i % grid) * cell, Math.floor(i / grid) * cell, cell, 2)))),
  };
  // A short list on one line: the impostors' alone are 320.
  writeFileSync(file, `${JSON.stringify(info, null, 2).replace(/\[[^[\]{}]*\]/g, (list) => list.replace(/\s+/g, ' ').replace('[ ', '[').replace(' ]', ']'))}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  addOutlines(resolve(process.argv[2] ?? join(import.meta.dirname, '../../../web/public/trees')));
}
