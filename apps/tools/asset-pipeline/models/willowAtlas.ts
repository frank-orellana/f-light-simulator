/**
 * Draws the weeping willow's vertical curtain atlas, `surfaces/willowCurtains.png`: four tall narrow
 * strips (`4 × 1` in `512 × 512`), each showing cascading drooping willow whips lined with slender
 * silver-sage lance-shaped leaves. Same deterministic strips come out each time.
 *
 *   node models/willowAtlas.ts [OUT.png]
 *
 * Paste the `crops` it prints into `weepingWillow.json`'s foliage part, then rebuild it (`pnpm models --files weepingWillow`).
 */
import { join } from 'node:path';
import sharp from 'sharp';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);

interface Picture { data: Buffer; width: number; height: number }
interface Box { left: number; top: number; right: number; bottom: number }

const SIZE = 512, COLS = 4, COL_W = SIZE / COLS, BORDER = 5, BLEED = 8, PAD = 2;
const LEAF = 32, CLEAR = 8;
const SVG_W = 256, SVG_H = 1024;
const SEEDS = [17, 43, 89, 131];

/** Deterministic numbers from 0 to 1 (LCG). */
function rng(seed: number): () => number {
  let at = seed * 7919 + 13;
  return () => (at = (Math.imul(at, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}

/** Keeps only the largest connected piece inside a column box so stray flecks never survive. */
function keepLargestInBox({ data, width }: Picture, box: Box): void {
  const bw = box.right - box.left, bh = box.bottom - box.top;
  const piece = new Int32Array(bw * bh), sizes = [0];
  for (let start = 0; start < piece.length; start++) {
    const lx = start % bw, ly = (start - lx) / bw, at = (box.top + ly) * width + (box.left + lx);
    if (piece[start] || data[4 * at + 3] < LEAF) continue;
    const id = sizes.length, open = [start];
    let size = 0;
    piece[start] = id;
    for (let cur = open.pop(); cur !== undefined; cur = open.pop()) {
      size++;
      const x = cur % bw, y = (cur - x) / bw;
      for (let v = Math.max(0, y - 1); v <= Math.min(bh - 1, y + 1); v++) {
        for (let u = Math.max(0, x - 1); u <= Math.min(bw - 1, x + 1); u++) {
          const next = v * bw + u, nat = (box.top + v) * width + (box.left + u);
          if (piece[next] || data[4 * nat + 3] < LEAF) continue;
          piece[next] = id;
          open.push(next);
        }
      }
    }
    sizes.push(size);
  }
  const largest = sizes.indexOf(Math.max(...sizes));
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const idx = y * bw + x;
      const keep = piece[idx] === largest
        || (x > 0 && piece[idx - 1] === largest) || (x + 1 < bw && piece[idx + 1] === largest)
        || (y > 0 && piece[idx - bw] === largest) || (y + 1 < bh && piece[idx + bw] === largest);
      if (!keep) data[4 * ((box.top + y) * width + (box.left + x)) + 3] = 0;
    }
  }
}

function boxOf({ data, width }: Picture, within: Box, pad = 0): Box {
  const box = { left: within.right, top: within.bottom, right: within.left, bottom: within.top };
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

/** Bleeds leaf RGB outwards inside the column and sets clear pixels to `alpha = 1` to stop mipmap fringing. */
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
  for (let k = 0; k < 3; k++) mean[k] = Math.round(mean[k] / Math.max(1, known.size));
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

/** One tall weeping willow curtain strand cluster as SVG (narrow drooping whips + silver-sage lance leaves). */
function drawCurtain(seed: number): string {
  const r = rng(seed);
  const back: string[] = [], stems: string[] = [], mid: string[] = [], front: string[] = [];
  const f = (v: number) => v.toFixed(1);

  const leafSvg = (x: number, y: number, len: number, wid: number, ang: number, rgb: readonly [number, number, number]) => {
    const dx = Math.sin(ang), dy = Math.cos(ang), nx = Math.cos(ang), ny = -Math.sin(ang);
    const tipX = x + dx * len, tipY = y + dy * len;
    const mx1 = x + dx * len * 0.34 + nx * wid, my1 = y + dy * len * 0.34 + ny * wid;
    const mx2 = x + dx * len * 0.34 - nx * wid, my2 = y + dy * len * 0.34 - ny * wid;
    return `<path d="M${f(x)} ${f(y)}Q${f(mx1)} ${f(my1)} ${f(tipX)} ${f(tipY)}Q${f(mx2)} ${f(my2)} ${f(x)} ${f(y)}Z" fill="rgb(${rgb.join()})"/>`;
  };

  // Arching crown stem (covered by top leaf tuft below) ties all whips into one connected piece.
  stems.push(`<path d="M${f(44)} ${f(82)}Q${f(128)} ${f(22)} ${f(212)} ${f(82)}" stroke="rgb(112,126,98)" stroke-width="5" fill="none" stroke-linecap="round"/>`);

  const strands = 9 + (seed % 2); // 9 to 10 lush hanging whips per strip
  for (let s = 0; s < strands; s++) {
    const t = strands === 1 ? 0.5 : s / (strands - 1);
    const edge = Math.abs(t - 0.5) * 2; // 0 middle, 1 outer
    const x0 = 42 + t * 172 + (r() - 0.5) * 14;
    const y0 = 26 + edge * 62 + r() * 24;
    const bottom = 770 + (1 - edge * 0.55) * 195 + (r() - 0.5) * 75;
    const length = Math.min(992, bottom) - y0;
    const sway1 = (t - 0.5) * (28 + r() * 18) + (r() - 0.5) * 18;
    const sway2 = sway1 * 0.55 + (r() - 0.5) * 22;

    const pt = (u: number): [number, number] => {
      const a = (1 - u) * (1 - u), b = 2 * (1 - u) * u, c = u * u;
      return [a * x0 + b * (x0 + sway1) + c * (x0 + sway2), y0 + u * length];
    };

    const layer = s % 3 === 0 ? 0 : s % 3 === 1 ? 1 : 2;
    const pathD = Array.from({ length: 18 }, (_, k) => {
      const [px, py] = pt(k / 17);
      return `${k ? 'L' : 'M'}${f(px)} ${f(py)}`;
    }).join('');
    const stemRGB = layer === 0 ? '96,98,74' : layer === 1 ? '118,120,90' : '138,142,108';
    stems.push(`<path d="${pathD}" stroke="rgb(${stemRGB})" stroke-width="${f(layer === 0 ? 3.2 : 2.5)}" fill="none" stroke-linecap="round"/>`);

    // Dense alternating narrow willow leaves hanging down both sides of every whip.
    const steps = Math.round(length / 18);
    for (let k = 0; k <= steps; k++) {
      const u = k / steps;
      const [px, py] = pt(u);
      const count = u < 0.25 ? 2 : u > 0.85 ? 1 : 2;
      for (let sideIdx = 0; sideIdx < count; sideIdx++) {
        const side = (k + sideIdx) % 2 === 0 ? -1 : 1;
        const spread = (0.12 + r() * 0.26) * (1 - 0.35 * u) * side;
        const len = (38 + r() * 22) * (1 - 0.26 * u) * (u < 0.1 ? 0.9 : 1);
        const wid = 4.6 + r() * 2.2;
        // Cool slate-sage in lower/inner folds, bright silver-sage on outer backlit wisps.
        const sun = 0.62 + 0.38 * (1 - u * 0.55) + (layer === 2 ? 0.14 : layer === 0 ? -0.10 : 0.02);
        const v = Math.max(0.48, Math.min(1.12, sun * (0.90 + r() * 0.22)));
        const rgb: [number, number, number] = [
          Math.min(255, Math.round(166 * v)),
          Math.min(255, Math.round(192 * v)),
          Math.min(255, Math.round(156 * v)),
        ];
        const target = layer === 0 ? back : layer === 1 ? mid : front;
        target.push(leafSvg(px + side * 1.1, py, len, wid, spread, rgb));
      }
    }
  }

  // Lush crown tuft hides the connecting arch stem so the top of every curtain merges organically into the dome.
  for (let i = 0; i < 64; i++) {
    const t = i / 63, x = 34 + t * 188 + (r() - 0.5) * 14, edge = Math.abs(t - 0.5) * 2;
    const y = 14 + edge * edge * 64 + r() * 52;
    const v = 0.78 + r() * 0.30;
    const rgb: [number, number, number] = [
      Math.min(255, Math.round(166 * v)),
      Math.min(255, Math.round(192 * v)),
      Math.min(255, Math.round(156 * v)),
    ];
    (i % 2 ? front : mid).push(leafSvg(x, y, 32 + r() * 22, 5.2 + r() * 2.4, (t - 0.5) * 0.58 + (r() - 0.5) * 0.32, rgb));
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SVG_W}" height="${SVG_H}">${[...back, ...stems, ...mid, ...front].join('')}</svg>`;
}

const out = process.argv[2] ?? join(import.meta.dirname, 'surfaces/willowCurtains.png');
const atlas: Picture = { data: Buffer.alloc(SIZE * SIZE * 4), width: SIZE, height: SIZE };
const crops: number[][] = [];
const innerW = COL_W - 2 * BORDER, innerH = SIZE - 2 * BORDER;

for (const [col, seed] of SEEDS.entries()) {
  const rendered = await sharp(Buffer.from(drawCurtain(seed)), { unlimited: true })
    .resize(innerW, innerH, { fit: 'contain', background: '#0000' })
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const left = col * COL_W, cell: Box = { left, top: 0, right: left + COL_W, bottom: SIZE };
  const ox = left + BORDER, oy = BORDER;
  for (let y = 0; y < rendered.info.height; y++) {
    for (let x = 0; x < rendered.info.width; x++) {
      rendered.data.copy(atlas.data, 4 * ((oy + y) * SIZE + (ox + x)), 4 * (y * rendered.info.width + x), 4 * (y * rendered.info.width + x + 1));
    }
  }
  keepLargestInBox(atlas, cell);
  bleed(atlas, cell);
  const box = boxOf(atlas, cell, PAD);
  let leaf = 0;
  for (let y = box.top; y < box.bottom; y++) {
    for (let x = box.left; x < box.right; x++) if (atlas.data[4 * (y * SIZE + x) + 3] >= 102) leaf++;
  }
  crops.push([box.left, box.top, box.right, box.bottom].map((v) => +(v / SIZE).toFixed(4)));
  console.log(`strip ${col + 1}: ${Math.round((100 * leaf) / ((box.right - box.left) * (box.bottom - box.top)))}% leaf`);
}

await sharp(atlas.data, { raw: { width: SIZE, height: SIZE, channels: 4 } })
  .png({ palette: true, colours: 64, quality: 80, dither: 0, compressionLevel: 9, effort: 10 }).toFile(out);
console.log(`"crops": ${JSON.stringify(crops)}`);
