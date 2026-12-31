// Makes the first screen's picture and its moving parts from the game's frames: node apps/landing/hero.ts
// The frames are the ones that apps/web/e2e/landingHero.ts took last (it calls this itself; alone, this makes them again
// with other sizes or qualities). For each width of the picture: the still, one picture with every patch that differs
// from it, and in hero-motion.json where the patches go and when. page.js draws them.
// A patch is cut from a frame shrunk as the still was, so its pixels fall on the still's. It is see-through but for what
// moved and a soft edge round it, so no seam shows. What also moves in a flight without the sticks (trees in the
// breeze) is told by comparing the frames at rest, and stays still.
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

/** What landingHero.ts writes beside its frames, pose-N.png and rest-N.png. */
export interface Take {
  fps: number;
  /** The pose at each moment of the loop; -1 at rest. */
  frames: number[];
  poses: number;
}
export const TAKE = join(import.meta.dirname, '../web/.perf/landing-hero');

/** The part of the frame shown (x, y, width, height, on 2560 x 1440), the widths made, and Webp's quality. */
const STILLS: Record<string, { part: [number, number, number, number]; widths: number[]; quality: number }> = {
  hero: { part: [0, 0, 2560, 1440], widths: [1280, 1920, 2560], quality: 80 },
  'hero-phone': { part: [660, 190, 1240, 1060], widths: [780, 1170], quality: 62 },
};
/** Of 255: less is noise, not a part that moved. */
const CHANGED = 9;
/** Fewer pixels than these are no part of the plane. */
const SPECK = 10;
/** Regions are whole blocks of Webp's, so that a patch does not bleed into its neighbour. */
const BLOCK = 16;
/** Graphics chips of old phones take no wider picture. */
const ATLAS_WIDTH = 4096;

interface Rect { x: number; y: number; width: number; height: number }
interface Pixels { data: Buffer; width: number; height: number }

const sharp = createRequire(join(import.meta.dirname, '../tools/asset-pipeline/package.json'))('sharp');
const out = join(import.meta.dirname, 'pictures');

/** 1 where two pictures differ. */
function changes(a: Buffer, b: Buffer): Uint8Array {
  const mask = new Uint8Array(a.length / 3);
  for (let i = 0, p = 0; i < mask.length; i++, p += 3)
    if (Math.abs(a[p]! - b[p]!) > CHANGED || Math.abs(a[p + 1]! - b[p + 1]!) > CHANGED || Math.abs(a[p + 2]! - b[p + 2]!) > CHANGED) mask[i] = 1;
  return mask;
}

/** The sum of each pixel's neighbours up to `by` away, itself included. */
function around(mask: ArrayLike<number>, width: number, height: number, by: number): Float32Array {
  const pass = (from: ArrayLike<number>, count: number, length: number, next: number, step: number) => {
    const to = new Float32Array(from.length);
    for (let line = 0; line < count; line++) {
      const start = line * next;
      let sum = 0;
      for (let i = -by; i < length; i++) {
        if (i + by < length) sum += from[start + (i + by) * step]!;
        if (i - by - 1 >= 0) sum -= from[start + (i - by - 1) * step]!;
        if (i >= 0) to[start + i * step] = sum;
      }
    }
    return to;
  };
  return pass(pass(mask, height, width, width, 1), width, height, 1, width);
}
const grown = (mask: ArrayLike<number>, width: number, height: number, by: number) => Uint8Array.from(around(mask, width, height, by), (n) => (n > 0 ? 1 : 0));

/** The rectangles, of whole blocks, round everything that changed; none overlap. */
function regionsOf(mask: Uint8Array, width: number, height: number): Rect[] {
  const across = Math.ceil(width / BLOCK), down = Math.ceil(height / BLOCK), blocks = new Uint8Array(across * down);
  const count = new Uint16Array(blocks.length);
  for (let i = 0; i < mask.length; i++) if (mask[i]) count[Math.floor(Math.floor(i / width) / BLOCK) * across + Math.floor(i % width / BLOCK)]!++;
  for (let i = 0; i < blocks.length; i++) blocks[i] = count[i]! >= 3 ? 1 : 0;
  const near = grown(blocks, across, down, 1), found: Rect[] = [];
  for (let first = 0; first < near.length; first++) {
    if (!near[first]) continue;
    let left = across, right = 0, top = down, bottom = 0;
    const waiting = [first];
    near[first] = 0;
    for (let at = waiting.pop(); at !== undefined; at = waiting.pop()) {
      const x = at % across, y = Math.floor(at / across);
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
        if (nx < 0 || ny < 0 || nx >= across || ny >= down || !near[ny * across + nx]) continue;
        near[ny * across + nx] = 0;
        waiting.push(ny * across + nx);
      }
    }
    found.push({ x: left, y: top, width: right + 1 - left, height: bottom + 1 - top });
  }
  // Those that overlap become one, until none do.
  const touch = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  for (let i = 0; i < found.length; i++) {
    const j = found.findIndex((other, k) => k > i && touch(found[i]!, other));
    if (j < 0) continue;
    const a = found[i]!, [b] = found.splice(j, 1) as [Rect], x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    found[i] = { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
    i = -1;
  }
  return found.map(({ x, y, width: w, height: h }) => ({ x: x * BLOCK, y: y * BLOCK, width: w * BLOCK, height: h * BLOCK }));
}

/** A rectangle of a picture; past its edges, the edge again. */
function cut({ data, width, height }: Pixels, rect: Rect): Buffer {
  const part = Buffer.alloc(rect.width * rect.height * 3);
  for (let y = 0; y < rect.height; y++)
    for (let x = 0; x < rect.width; x++) {
      const from = (Math.min(height - 1, rect.y + y) * width + Math.min(width - 1, rect.x + x)) * 3;
      data.copy(part, (y * rect.width + x) * 3, from, from + 3);
    }
  return part;
}

/** The part of a mask in a rectangle; 0 past the picture's edges. */
function within(mask: Uint8Array, width: number, height: number, rect: Rect): Uint8Array {
  const inside = new Uint8Array(rect.width * rect.height);
  for (let i = 0; i < inside.length; i++) {
    const x = rect.x + i % rect.width, y = rect.y + Math.floor(i / rect.width);
    if (x < width && y < height) inside[i] = mask[y * width + x]!;
  }
  return inside;
}

export async function makeHero(take = TAKE): Promise<void> {
  const { fps, frames, poses }: Take = JSON.parse(readFileSync(join(take, 'take.json'), 'utf8'));
  const rests = readdirSync(take).filter((file) => /^rest-\d+\.png$/.test(file)).map((file) => join(take, file)).sort();
  const pose = (n: number) => join(take, `pose-${n}.png`);
  const { width: wide } = await sharp(rests[0]).metadata();
  mkdirSync(out, { recursive: true });
  const kilobytes = (file: string) => Math.round(statSync(file).size / 1024);
  const pictures: Record<string, unknown> = {};

  for (const [name, { part, widths, quality }] of Object.entries(STILLS)) {
    const [left, top, w, h] = part.map((n) => Math.round(n * wide / 2560)) as typeof part;
    for (const width of widths) {
      const read = async (file: string): Promise<Pixels> => {
        const { data, info } = await sharp(file).extract({ left, top, width: w, height: h }).resize(width).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        return { data, width: info.width, height: info.height };
      };
      const still = await read(rests[0]!), { height } = still, raw = { width, height, channels: 3 };
      const stillFile = `${name}-${width}.webp`, atlasFile = `${name}-${width}-motion.webp`;
      await sharp(still.data, { raw }).webp({ quality, effort: 6 }).toFile(join(out, stillFile));

      // What moves by itself, and what the sticks move.
      let restless = new Uint8Array(width * height);
      for (const file of rests.slice(1)) changes(still.data, (await read(file)).data).forEach((yes, i) => { if (yes) restless[i] = 1; });
      const alone = restless.reduce((sum, n) => sum + n, 0) / restless.length;
      restless = grown(restless, width, height, 2);
      const moved = new Uint8Array(width * height);
      const changed = (picture: Pixels) => changes(still.data, picture.data).map((yes, i) => (restless[i] ? 0 : yes));
      const masks: Uint8Array[] = [];
      for (let n = 0; n < poses; n++) {
        const mask = changed(await read(pose(n)));
        masks.push(mask);
        mask.forEach((yes, i) => { if (yes) moved[i] = 1; });
      }
      // A tree may also stand in a pose as it did in no frame at rest: such places are all trees, so they stay out.
      const pixels = (mask: Uint8Array, rect: Rect) => within(mask, width, height, rect).reduce((sum, yes) => sum + yes, 0);
      const regions = regionsOf(moved, width, height).filter((rect) => pixels(moved, rect) > Math.max(SPECK, pixels(restless, rect)));
      if (!regions.length) throw new Error(`Nothing moves in ${stillFile}: did the game get the controller?`);

      // Each region's patches, one for poses that look the same there (the ailerons, while the rudder moves).
      const patches: { colours: Buffer; alpha: Uint8Array }[][] = regions.map(() => []), looks: number[][] = [];
      for (let n = 0; n < poses; n++) {
        const picture = await read(pose(n)), mask = masks[n]!;
        looks.push(regions.map((rect, r) => {
          const inside = within(mask, width, height, rect);
          if (inside.reduce((sum, yes) => sum + yes, 0) < 3) return -1;
          const colours = cut(picture, rect);
          const same = patches[r]!.findIndex((other) => changes(other.colours, colours).every((yes, i) => !yes || (!inside[i] && !other.alpha[i])));
          if (same >= 0) return same;
          // Whole where it changed and 2 px round it, then fading out over 4.
          const alpha = Uint8Array.from(around(grown(inside, rect.width, rect.height, 4), rect.width, rect.height, 2), (sum) => Math.round(sum * 255 / 25));
          return patches[r]!.push({ colours, alpha }) - 1;
        }));
      }

      // All of them in one picture, region by region.
      let tall = 0;
      const placed = regions.map(({ x, y, width: rw, height: rh }, r) => {
        const across = Math.floor(ATLAS_WIDTH / rw), at = tall;
        tall += Math.ceil(patches[r]!.length / across) * rh;
        return { at: [x, y, rw, rh], top: at, across };
      });
      const broad = Math.max(...regions.map(({ width: rw }, r) => Math.min(placed[r]!.across, patches[r]!.length) * rw));
      const atlas = Buffer.alloc(broad * tall * 4);
      regions.forEach((rect, r) => patches[r]!.forEach(({ colours, alpha }, n) => {
        const { across, top: from } = placed[r]!;
        alpha.forEach((a, i) => {
          const x = n % across * rect.width + i % rect.width, y = from + Math.floor(n / across) * rect.height + Math.floor(i / rect.width), to = (y * broad + x) * 4;
          colours.copy(atlas, to, i * 3, i * 3 + 3);
          atlas[to + 3] = a;
        });
      }));
      await sharp(atlas, { raw: { width: broad, height: tall, channels: 4 } }).webp({ quality, alphaQuality: 60, effort: 6 }).toFile(join(out, atlasFile));

      pictures[`{{file:${stillFile}}}`] = {
        atlas: `{{file:${atlasFile}}}`, size: [width, height], regions: placed,
        frames: frames.map((n) => (n < 0 ? regions.map(() => -1) : looks[n]!)),
      };
      console.log(`${stillFile}  ${kilobytes(join(out, stillFile))} KB, moving parts ${kilobytes(join(out, atlasFile))} KB (${broad} x ${tall}): `
        + `${regions.map(({ x, y, width: rw, height: rh }, r) => `${patches[r]!.length} of ${rw}x${rh} at ${x},${y}`).join('; ')}; by itself moves ${(alone * 100).toFixed(2)} %`);
    }
  }
  writeFileSync(join(out, 'hero-motion.json'), `${JSON.stringify({ fps, pictures })}\n`);
  console.log(`hero-motion.json  ${kilobytes(join(out, 'hero-motion.json'))} KB`);
}

if (import.meta.main) await makeHero();
