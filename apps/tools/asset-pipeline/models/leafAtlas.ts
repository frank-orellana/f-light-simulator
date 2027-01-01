/**
 * Cleans one leaf picture, or packs four into a 2 × 2 atlas, for models with `foliage` (docs/MODELS.md,
 * "Polishing a forest tree"): one connected piece per part with no loose specks, a clear border so the parts
 * don't mix in the small copies, and the leaves' colour carried into the clear pixels so edges don't go dark.
 *
 *   node models/leafAtlas.ts OUT.png IN.png            one picture, kept at its own place and size
 *   node models/leafAtlas.ts OUT.png A.png B.png C.png D.png   four, each filling its quarter (in rows)
 *
 * It prints the `crops` for the foliage part and how much of each is leaf.
 */
import sharp, { type Sharp } from 'sharp';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);

const SIZE = 512, BORDER = 5, BLEED = 8, PAD = 2;
/** At least this much alpha counts as leaf; less than CLEAR counts as nothing. */
const LEAF = 32, CLEAR = 8;

interface Picture { data: Buffer; width: number; height: number }
interface Box { left: number; top: number; right: number; bottom: number }

const raw = async (image: Sharp): Promise<Picture> => {
  const { data, info } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
};

/** Makes everything clear that isn't joined to the largest piece. */
function keepLargest({ data, width, height }: Picture): void {
  const piece = new Int32Array(width * height), sizes = [0];
  for (let start = 0; start < piece.length; start++) {
    if (piece[start] || data[4 * start + 3] < LEAF) continue;
    const id = sizes.length, open = [start];
    let size = 0;
    piece[start] = id;
    for (let at = open.pop(); at !== undefined; at = open.pop()) {
      size++;
      const x = at % width, y = (at - x) / width;
      for (let v = Math.max(0, y - 1); v <= Math.min(height - 1, y + 1); v++) {
        for (let u = Math.max(0, x - 1); u <= Math.min(width - 1, x + 1); u++) {
          const next = v * width + u;
          if (piece[next] || data[4 * next + 3] < LEAF) continue;
          piece[next] = id;
          open.push(next);
        }
      }
    }
    sizes.push(size);
  }
  const largest = sizes.indexOf(Math.max(...sizes));
  // the soft edge round the piece stays: a faint pixel counts by its neighbours
  const near = (at: number) => [0, 1, -1, width, -width].some((step) => piece[at + step] === largest);
  for (let at = 0; at < piece.length; at++) if (!near(at)) data[4 * at + 3] = 0;
}

/** Leaves that ran to the picture's edge end at the border. */
function clearBorder({ data, width, height }: Picture): void {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) if (Math.min(x, y, width - 1 - x, height - 1 - y) < BORDER) data[4 * (y * width + x) + 3] = 0;
  }
}

function boxOf({ data, width, height }: Picture, within: Box, pad = 0): Box {
  const box = { left: width, top: height, right: 0, bottom: 0 };
  for (let y = within.top; y < within.bottom; y++) {
    for (let x = within.left; x < within.right; x++) {
      if (data[4 * (y * width + x) + 3] < LEAF) continue;
      box.left = Math.min(box.left, x); box.right = Math.max(box.right, x + 1);
      box.top = Math.min(box.top, y); box.bottom = Math.max(box.bottom, y + 1);
    }
  }
  return {
    left: Math.max(within.left, box.left - pad), top: Math.max(within.top, box.top - pad),
    right: Math.min(within.right, box.right + pad), bottom: Math.min(within.bottom, box.bottom + pad),
  };
}

/** Carries the leaves' colour outwards inside the box, and gives the rest their mean colour. */
function bleed({ data, width }: Picture, box: Box): void {
  const known = new Set<number>(), mean = [0, 0, 0];
  for (let y = box.top; y < box.bottom; y++) {
    for (let x = box.left; x < box.right; x++) {
      const at = y * width + x;
      if (data[4 * at + 3] < CLEAR) continue;
      known.add(at);
      for (let k = 0; k < 3; k++) mean[k] += data[4 * at + k];
    }
  }
  for (let k = 0; k < 3; k++) mean[k] = Math.round(mean[k] / known.size);
  for (let step = 0; step <= BLEED; step++) {
    const found: [number, number[]][] = [];
    for (let y = box.top; y < box.bottom; y++) {
      for (let x = box.left; x < box.right; x++) {
        const at = y * width + x;
        if (known.has(at)) continue;
        const sum = [0, 0, 0];
        let count = 0;
        for (let v = Math.max(box.top, y - 1); v <= Math.min(box.bottom - 1, y + 1); v++) {
          for (let u = Math.max(box.left, x - 1); u <= Math.min(box.right - 1, x + 1); u++) {
            const from = v * width + u;
            if (!known.has(from)) continue;
            for (let k = 0; k < 3; k++) sum[k] += data[4 * from + k];
            count++;
          }
        }
        if (step === BLEED) found.push([at, mean]);
        else if (count) found.push([at, sum.map((v) => Math.round(v / count))]);
      }
    }
    for (const [at, colour] of found) {
      known.add(at);
      for (let k = 0; k < 3; k++) data[4 * at + k] = colour[k];
      data[4 * at + 3] = 1;
    }
  }
}

const [out, ...files] = process.argv.slice(2);
if (!out || (files.length !== 1 && files.length !== 4)) throw new Error('Give OUT.png and one or four pictures');
const across = files.length === 4 ? 2 : 1, part = SIZE / across;
const atlas: Picture = { data: Buffer.alloc(SIZE * SIZE * 4), width: SIZE, height: SIZE }, crops: number[][] = [];
for (const [index, file] of files.entries()) {
  let picture = await raw(across === 1 ? sharp(file).resize(SIZE, SIZE) : sharp(file));
  if (across === 1) clearBorder(picture);
  keepLargest(picture);
  if (across > 1) {
    const { left, top, right, bottom } = boxOf(picture, { left: 0, top: 0, right: picture.width, bottom: picture.height });
    const room = part - 2 * BORDER;
    picture = await raw(sharp(picture.data, { raw: { width: picture.width, height: picture.height, channels: 4 } })
      .extract({ left, top, width: right - left, height: bottom - top })
      .resize(room, room, { fit: 'contain', background: '#0000' }));
    keepLargest(picture);
  }
  const left = (index % across) * part, top = Math.floor(index / across) * part;
  const quarter = { left, top, right: left + part, bottom: top + part }, shift = across > 1 ? BORDER : 0;
  for (let y = 0; y < picture.height; y++) {
    for (let x = 0; x < picture.width; x++) {
      const from = 4 * (y * picture.width + x), to = 4 * ((top + y + shift) * SIZE + left + x + shift);
      picture.data.copy(atlas.data, to, from, from + 4);
    }
  }
  bleed(atlas, quarter);
  const box = boxOf(atlas, quarter, PAD);
  let leaf = 0;
  for (let y = box.top; y < box.bottom; y++) for (let x = box.left; x < box.right; x++) if (atlas.data[4 * (y * SIZE + x) + 3] >= 102) leaf++;
  crops.push([box.left, box.top, box.right, box.bottom].map((v) => +(v / SIZE).toFixed(4)));
  console.log(`${file}: ${Math.round((100 * leaf) / ((box.right - box.left) * (box.bottom - box.top)))}% leaf`);
}
await sharp(atlas.data, { raw: { width: SIZE, height: SIZE, channels: 4 } })
  .png({ palette: true, quality: 90, dither: 0, compressionLevel: 9, effort: 10 }).toFile(out);
console.log(`"crops": ${JSON.stringify(crops)}`);
