// Draws the ground's close-up detail (apps/web/src/render/groundDetail.ts) from nothing but a
// seed: one picture that repeats, a pattern in each colour channel. Red: grass, short blades;
// green: dirt with pebbles; blue: paving, small stones in tar or cement. Each is how light or
// dark the ground is there, with a mean of one half: the colour comes from the map, and from
// far away, where the pattern averages out, nothing changes. Ours, so no licence to keep.
//   pnpm assets ground      writes apps/web/public/ground/detail.png
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { dirname, resolve } from 'node:path';
import { random } from '../../../../packages/core/src/map.ts';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);

const SIZE = 512;
/** Shades kept of each pattern: fewer make a smaller file, and these are not told apart. */
const SHADES = 24;
const rand = random(20261223);
const at = (x: number, y: number) => (((y % SIZE) + SIZE) % SIZE) * SIZE + (((x % SIZE) + SIZE) % SIZE);

/** Smooth noise that repeats over the picture, `cells` across, -1..1. */
function noise(cells: number): Float32Array {
  const grid = Float32Array.from({ length: cells * cells }, () => rand() * 2 - 1);
  const out = new Float32Array(SIZE * SIZE), ease = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < SIZE; y++) {
    const v = y / SIZE * cells, j = Math.floor(v), fy = ease(v - j);
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE * cells, i = Math.floor(u), fx = ease(u - i);
      const g = (a: number, b: number) => grid[(b % cells) * cells + (a % cells)];
      out[y * SIZE + x] = (g(i, j) * (1 - fx) + g(i + 1, j) * fx) * (1 - fy) + (g(i, j + 1) * (1 - fx) + g(i + 1, j + 1) * fx) * fy;
    }
  }
  return out;
}
/** Several noises, each twice as fine and `keep` as strong as the last. */
function rough(cells: number, octaves: number, keep: number): Float32Array {
  const out = new Float32Array(SIZE * SIZE);
  for (let o = 0, k = 1; o < octaves; o++, k *= keep) noise(cells << o).forEach((n, i) => { out[i] += n * k; });
  return out;
}

/** Round stones, lit from one side, over what is there. */
function stones(out: Float32Array, count: number, least: number, most: number, tone: () => number) {
  for (let n = 0; n < count; n++) {
    const cx = rand() * SIZE, cy = rand() * SIZE, r = least + (most - least) * rand() ** 3, flat = 0.65 + 0.35 * rand(), turn = rand() * Math.PI, t = tone();
    const c = Math.cos(turn), s = Math.sin(turn);
    for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) {
      for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
        const dx = x - cx, dy = y - cy, d = Math.hypot(dx * c + dy * s, (dy * c - dx * s) / flat) / r;
        if (d >= 1) continue;
        out[at(x, y)] = t - 0.5 * (dx + dy) / r * d - (d > 0.8 ? 0.5 * (d - 0.8) / 0.2 : 0);
      }
    }
  }
}

function grass(): Float32Array {
  const clumps = rough(14, 2, 0.6), out = clumps.map((c) => -1.1 + c * 0.12);
  for (let n = 0; n < 15000; n++) {
    let x = rand() * SIZE, y = rand() * SIZE, a = rand() * 2 * Math.PI;
    const clump = clumps[at(Math.floor(x), Math.floor(y))];
    const long = 12 + rand() * 20 + clump * 5, bend = (rand() - 0.5) * 0.05, tone = (rand() - 0.5) * 0.9 + clump * 0.16 + n / 15000 * 0.5;
    for (let k = 0; k < long; k++) {
      const up = k / long; // from the shade at its foot to its tip
      out[at(Math.round(x), Math.round(y))] = tone - 0.7 + up * 1.1;
      if (up < 0.6) out[at(Math.round(x + Math.sin(a)), Math.round(y - Math.cos(a)))] = tone - 1 + up * 1.1; // its shaded side
      x += Math.cos(a); y += Math.sin(a); a += bend;
    }
  }
  return out;
}
function dirt(): Float32Array {
  // No stone wider than 3 cm: beside a model aircraft larger ones were pale discs.
  const out = rough(16, 6, 0.9);
  stones(out, 2600, 0.8, 3, () => (rand() - 0.5) * 2.4);
  return out;
}
function paving(): Float32Array {
  const wear = rough(4, 3, 0.6), out = rough(64, 3, 0.8).map((v, i) => v * 0.6 - 0.6 + wear[i] * 0.1);
  stones(out, 14000, 1.2, 4.2, () => (rand() - 0.5) * 1.6 + 0.2);
  return out;
}

/** To 0..1 with a mean of one half, `spread` standard deviations reaching the ends. */
function level(v: Float32Array, spread: number): Float32Array {
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const dev = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length);
  const out = v.map((x) => Math.min(1, Math.max(0, 0.5 + (x - mean) / dev / (2 * spread))));
  const off = 0.5 - out.reduce((a, b) => a + b, 0) / out.length; // what the clipping moved
  return out.map((x) => Math.min(1, Math.max(0, x + off)));
}

function png(rgb: Uint8Array): Buffer {
  const chunk = (type: string, data: Uint8Array) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(SIZE, 0);
  head.writeUInt32BE(SIZE, 4);
  head.set([8, 2], 8); // 8 bits, RGB
  const lines = Buffer.alloc(SIZE * (SIZE * 3 + 1)); // each line starts with its filter: none
  for (let y = 0; y < SIZE; y++) lines.set(rgb.subarray(y * SIZE * 3, (y + 1) * SIZE * 3), y * (SIZE * 3 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(lines, { level: 9 })), chunk('IEND', new Uint8Array())]);
}

const channels = [level(grass(), 2.4), level(dirt(), 2.6), level(paving(), 2.4)];
const rgb = new Uint8Array(SIZE * SIZE * 3);
channels.forEach((c, k) => c.forEach((v, i) => { rgb[i * 3 + k] = Math.round(Math.round(v * SHADES) / SHADES * 255); }));
const file = resolve(import.meta.dirname, '../../../web/public/ground/detail.png');
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, png(rgb));
console.log(file, channels.map((c) => (c.reduce((a, b) => a + b, 0) / c.length).toFixed(3)).join(' '));
