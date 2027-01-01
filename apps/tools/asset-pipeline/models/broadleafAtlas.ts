/**
 * Draws the broadleaf foliage pictures (`surfaces/leafClumps.png`, `surfaces/oakSpray.png`) from the CC0
 * photo leaves (`textures/LeafSet016_*.jpg`) and builds the neutral furrowed bark (`surfaces/oakBark.jpg`,
 * `256 × 256`) from `textures/Bark012_Color.jpg`. Leaves are kept bright and neutral-tinted so species and
 * autumn colours read cleanly without double-darkening. Clumps and sprays are cleaned and packed by
 * `leafAtlas.ts` (one connected piece, clear border, bled `alpha = 1` margin, palette PNG8).
 *
 *   node models/broadleafAtlas.ts [OUT_DIR]
 *
 * Paste the `crops` printed for `leafClumps.png` and `oakSpray.png` into the foliage parts that use them,
 * then rebuild those models (`pnpm models --files ...`).
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);

interface Picture { data: Buffer; width: number; height: number }
interface Anchor { x: number; y: number; a: number }

const TEX_DIR = join(import.meta.dirname, 'textures');
const SIZE = 512, BORDER = 5, LEAF_A = 32;
const CLUMP_SEEDS = [101, 203, 307, 419];
const LEAF_POOL = [0, 1, 3, 4, 0, 3, 4, 1, 0, 3];

/** Deterministic numbers from 0 to 1 (mulberry32). */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Keeps only the largest connected opaque piece so stray specks don't survive extraction. */
function keepLargest({ data, width, height }: Picture): void {
  const piece = new Int32Array(width * height), sizes = [0];
  for (let start = 0; start < piece.length; start++) {
    if (piece[start] || data[4 * start + 3] < LEAF_A) continue;
    const id = sizes.length, open = [start];
    let size = 0;
    piece[start] = id;
    for (let at = open.pop(); at !== undefined; at = open.pop()) {
      size++;
      const x = at % width, y = (at - x) / width;
      for (let v = Math.max(0, y - 1); v <= Math.min(height - 1, y + 1); v++) {
        for (let u = Math.max(0, x - 1); u <= Math.min(width - 1, x + 1); u++) {
          const next = v * width + u;
          if (piece[next] || data[4 * next + 3] < LEAF_A) continue;
          piece[next] = id;
          open.push(next);
        }
      }
    }
    sizes.push(size);
  }
  const largest = sizes.indexOf(Math.max(...sizes));
  const near = (at: number) => [0, 1, -1, width, -width].some((step) => piece[at + step] === largest);
  for (let at = 0; at < piece.length; at++) if (!near(at)) data[4 * at + 3] = 0;
}

function boxOf({ data, width, height }: Picture, pad = 0) {
  let left = width, top = height, right = 0, bottom = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[4 * (y * width + x) + 3] < LEAF_A) continue;
      if (x < left) left = x;
      if (x + 1 > right) right = x + 1;
      if (y < top) top = y;
      if (y + 1 > bottom) bottom = y + 1;
    }
  }
  return {
    left: Math.max(0, left - pad), top: Math.max(0, top - pad),
    right: Math.min(width, right + pad), bottom: Math.min(height, bottom + pad),
  };
}

/** Extracts the 6 individual photo leaves from `LeafSet016`, neutralized with crisp vein contrast. */
async function extractLeaves(): Promise<Picture[]> {
  const col = await sharp(join(TEX_DIR, 'LeafSet016_Color.jpg')).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const opa = await sharp(join(TEX_DIR, 'LeafSet016_Opacity.jpg')).greyscale().raw().toBuffer({ resolveWithObject: true });
  const w = col.info.width, h = col.info.height;
  const rgba = Buffer.alloc(w * h * 4);
  let lumSum = 0, lumN = 0;
  for (let i = 0; i < w * h; i++) {
    const a = opa.data[i];
    const r = col.data[i * 3], g = col.data[i * 3 + 1], b = col.data[i * 3 + 2];
    rgba[i * 4] = r; rgba[i * 4 + 1] = g; rgba[i * 4 + 2] = b;
    rgba[i * 4 + 3] = a > 24 ? a : 0;
    if (a > 180) {
      lumSum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
      lumN++;
    }
  }
  const meanLum = lumSum / Math.max(1, lumN), keep = 0.08;
  for (let i = 0; i < w * h; i++) {
    if (rgba[i * 4 + 3] < 8) continue;
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
    const lum = Math.max(1, 0.2126 * r + 0.7152 * g + 0.0722 * b);
    const contrast = Math.max(0, Math.min(255, 204 + (lum - meanLum) * 2.15));
    rgba[i * 4] = Math.round(Math.max(0, Math.min(255, contrast * (1 - keep) + (r / lum) * contrast * keep)));
    rgba[i * 4 + 1] = Math.round(Math.max(0, Math.min(255, contrast * (1 - keep) + (g / lum) * contrast * keep)));
    rgba[i * 4 + 2] = Math.round(Math.max(0, Math.min(255, contrast * (1 - keep) + (b / lum) * contrast * keep)));
  }

  const leaves: Picture[] = [], cw = Math.floor(w / 3), ch = Math.floor(h / 2);
  for (let gy = 0; gy < 2; gy++) {
    for (let gx = 0; gx < 3; gx++) {
      const buf = await sharp(rgba, { raw: { width: w, height: h, channels: 4 } })
        .extract({ left: gx * cw, top: gy * ch, width: cw, height: ch })
        .raw().toBuffer({ resolveWithObject: true });
      const cell: Picture = { data: buf.data, width: buf.info.width, height: buf.info.height };
      keepLargest(cell);
      const b = boxOf(cell, 2);
      const leaf = await sharp(cell.data, { raw: { width: cell.width, height: cell.height, channels: 4 } })
        .extract({ left: b.left, top: b.top, width: b.right - b.left, height: b.bottom - b.top })
        .raw().toBuffer({ resolveWithObject: true });
      leaves.push({ data: leaf.data, width: leaf.info.width, height: leaf.info.height });
    }
  }
  return leaves;
}

/** Alpha-blends a transformed leaf onto an RGBA canvas, darkening gently toward its base. */
function stampLeaf(
  dst: Buffer, dstW: number, dstH: number, leaf: Picture,
  cx: number, cy: number, scale: number, angleRad: number, tintRGB: readonly [number, number, number], darkenBack = 0,
): void {
  const ca = Math.cos(angleRad), sa = Math.sin(angleRad);
  const hw = (leaf.width * scale) / 2, hh = (leaf.height * scale) / 2;
  const extX = Math.ceil(Math.abs(hw * ca) + Math.abs(hh * sa)) + 2;
  const extY = Math.ceil(Math.abs(hw * sa) + Math.abs(hh * ca)) + 2;
  const x0 = Math.max(0, Math.floor(cx - extX)), x1 = Math.min(dstW - 1, Math.ceil(cx + extX));
  const y0 = Math.max(0, Math.floor(cy - extY)), y1 = Math.min(dstH - 1, Math.ceil(cy + extY));
  const invS = 1 / scale;

  for (let y = y0; y <= y1; y++) {
    const dy = y - cy;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const lx = (dx * ca + dy * sa) * invS + leaf.width / 2;
      const ly = (-dx * sa + dy * ca) * invS + leaf.height / 2;
      if (lx < 0 || ly < 0 || lx >= leaf.width - 1 || ly >= leaf.height - 1) continue;
      const ix = Math.floor(lx), iy = Math.floor(ly), fx = lx - ix, fy = ly - iy;
      const i00 = (iy * leaf.width + ix) * 4, i10 = i00 + 4, i01 = i00 + leaf.width * 4, i11 = i01 + 4;
      const srcA = (
        leaf.data[i00 + 3] * (1 - fx) * (1 - fy) + leaf.data[i10 + 3] * fx * (1 - fy)
        + leaf.data[i01 + 3] * (1 - fx) * fy + leaf.data[i11 + 3] * fx * fy
      ) / 255;
      if (srcA < 0.04) continue;

      const di = (y * dstW + x) * 4, dstA = dst[di + 3] / 255, outA = srcA + dstA * (1 - srcA);
      const tipGrad = 1 - darkenBack * (ly / leaf.height);
      for (let k = 0; k < 3; k++) {
        const sVal = leaf.data[i00 + k] * (1 - fx) * (1 - fy) + leaf.data[i10 + k] * fx * (1 - fy)
          + leaf.data[i01 + k] * (1 - fx) * fy + leaf.data[i11 + k] * fx * fy;
        const tinted = Math.min(255, Math.max(0, sVal * tintRGB[k] * tipGrad));
        dst[di + k] = Math.round((tinted * srcA + dst[di + k] * dstA * (1 - srcA)) / outA);
      }
      dst[di + 3] = Math.round(outA * 255);
    }
  }
}

/** Draws a softly curved woody twig onto an RGBA canvas. */
function drawTwig(
  dst: Buffer, w: number, h: number,
  x0: number, y0: number, x1: number, y1: number,
  r0: number, r1: number, rgb: readonly [number, number, number], bend = 0,
): void {
  const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len, steps = Math.max(6, Math.ceil(len * 1.5));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps, arch = Math.sin(t * Math.PI) * bend;
    const x = x0 + dx * t + nx * arch, y = y0 + dy * t + ny * arch, rad = r0 + (r1 - r0) * t;
    const ix0 = Math.max(0, Math.floor(x - rad - 1)), ix1 = Math.min(w - 1, Math.ceil(x + rad + 1));
    const iy0 = Math.max(0, Math.floor(y - rad - 1)), iy1 = Math.min(h - 1, Math.ceil(y + rad + 1));
    for (let py = iy0; py <= iy1; py++) {
      for (let px = ix0; px <= ix1; px++) {
        const d = Math.hypot(px - x, py - y);
        if (d > rad + 0.5) continue;
        const alpha = Math.max(0, Math.min(1, rad + 0.5 - d));
        const di = (py * w + px) * 4, da = dst[di + 3] / 255, outA = alpha + da * (1 - alpha);
        const shade = 0.85 + 0.25 * t;
        for (let k = 0; k < 3; k++) dst[di + k] = Math.round((rgb[k] * shade * alpha + dst[di + k] * da * (1 - alpha)) / outA);
        dst[di + 3] = Math.round(outA * 255);
      }
    }
  }
}

/** Builds one layered broadleaf clump on a 512 × 512 canvas. */
function makeClump(leaves: readonly Picture[], seed: number): Picture {
  const r = rng(seed), dst = Buffer.alloc(SIZE * SIZE * 4), cx = SIZE * 0.5, cy = SIZE * 0.5;
  const pick = () => leaves[LEAF_POOL[Math.floor(r() * LEAF_POOL.length)]];
  const clusters: Anchor[] = [], armCount = 5, baseA = r() * Math.PI * 2;
  const angles: number[] = [];

  for (let i = 0; i < armCount; i++) {
    const a = baseA + (i / armCount) * Math.PI * 2 + (r() - 0.5) * 0.32;
    angles.push(a);
    const len = 88 + r() * 26, bend = (r() - 0.5) * 20;
    const mx = cx + Math.cos(a) * len * 0.55, my = cy + Math.sin(a) * len * 0.55;
    const tx = cx + Math.cos(a) * len, ty = cy + Math.sin(a) * len;
    drawTwig(dst, SIZE, SIZE, cx, cy, tx, ty, 4.4, 1.5, [86, 76, 62], bend);
    clusters.push({ x: mx, y: my, a }, { x: tx, y: ty, a });
  }
  for (let i = 0; i < armCount; i++) {
    const a0 = angles[i], a1 = angles[(i + 1) % armCount] + (i === armCount - 1 ? Math.PI * 2 : 0);
    const mid = (a0 + a1) * 0.5, d = 66 + r() * 20;
    clusters.push({ x: cx + Math.cos(mid) * d, y: cy + Math.sin(mid) * d, a: mid });
  }
  clusters.push({ x: cx, y: cy, a: r() * Math.PI * 2 });

  const layers: [number, number, number, number, (a: number) => number, (s: number) => [number, number, number]][] = [
    [34, 0.45, 0.11, 0.72, () => r() * Math.PI * 2, (s) => [s * 0.95, s * 0.99, s * 1.04]],
    [24, 0.39, 0.10, 0.86, (a) => a + (r() - 0.5) * 1.7, (s) => [s * 0.99, s, s * 0.97]],
    [18, 0.33, 0.09, 0.98, (a) => a + (r() - 0.5) * 1.0, (s) => [s * 1.03, s * 1.01, s * 0.95]],
  ];
  layers.forEach(([count, baseScale, scaleSpan, baseShade, angleOf, tintOf], li) => {
    for (let i = 0; i < count; i++) {
      const an = clusters[(li === 0 ? i : li === 1 ? i + 2 : i * 2) % clusters.length], lf = pick();
      const sc = (baseScale + r() * scaleSpan) * (240 / Math.max(lf.width, lf.height));
      const ja = angleOf(an.a);
      const rad = li === 0 ? (i < 12 ? r() * 38 : 8 + r() * 28) : li === 1 ? 6 + r() * 28 : 10 + r() * 26;
      const shade = baseShade + r() * (li === 2 ? 0.12 : 0.10);
      stampLeaf(dst, SIZE, SIZE, lf, an.x + Math.cos(ja) * rad, an.y + Math.sin(ja) * rad, sc, ja + Math.PI / 2 + (r() - 0.5) * (li === 0 ? 1.1 : li === 1 ? 0.6 : 0.5), tintOf(shade), 0.12);
    }
  });
  return { data: dst, width: SIZE, height: SIZE };
}

/** Builds a full-frame upright oak branch spray on a 512 × 512 canvas. */
function makeOakSpray(leaves: readonly Picture[]): Picture {
  const r = rng(777), dst = Buffer.alloc(SIZE * SIZE * 4);
  const pick = () => leaves[LEAF_POOL[Math.floor(r() * LEAF_POOL.length)]];

  drawTwig(dst, SIZE, SIZE, 256, 492, 254, 96, 4.0, 1.3, [120, 112, 96], 14);
  const branches: [[number, number], [number, number], number][] = [
    [[256, 420], [92, 326], -8], [[256, 405], [422, 308], 8],
    [[256, 322], [80, 184], -8], [[256, 308], [430, 168], 8],
    [[256, 214], [148, 74], -6], [[256, 200], [368, 66], 6],
  ];
  const anchors: Anchor[] = [];
  for (const [a, b, bend] of branches) {
    drawTwig(dst, SIZE, SIZE, a[0], a[1], b[0], b[1], 2.5, 0.9, [120, 112, 96], bend);
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    for (const t of [0.28, 0.56, 0.80, 0.98]) anchors.push({ x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, a: ang });
  }
  for (const y of [96, 158, 235, 315, 380]) anchors.push({ x: y === 96 ? 254 : 256, y, a: -Math.PI / 2 });

  const layers: [number, number, number, number, number, number, number, number, (s: number) => [number, number, number]][] = [
    [48, 0.27, 0.09, 0.72, 1, 0, 62, 1.3, (s) => [s * 0.95, s * 0.99, s * 1.04]],
    [42, 0.25, 0.08, 0.86, 1, 5, 40, 0.9, (s) => [s * 0.99, s, s * 0.97]],
    [32, 0.21, 0.08, 0.98, 1, 0, 26, 0.7, (s) => [s * 1.03, s * 1.01, s * 0.95]],
  ];
  layers.forEach(([count, baseScale, scaleSpan, baseShade, step, offset, spread, rotSpan, tintOf], li) => {
    for (let i = 0; i < count; i++) {
      const an = anchors[(i * step + offset) % anchors.length], lf = pick();
      const sc = (baseScale + r() * scaleSpan) * (240 / Math.max(lf.width, lf.height));
      const push = li === 0 ? 0 : (li === 1 ? 6 + r() * 20 : 8 + r() * 26);
      const px = an.x + Math.cos(an.a) * push + (r() - 0.5) * spread;
      const py = an.y + Math.sin(an.a) * push + (r() - 0.5) * (spread * 0.8);
      const shade = baseShade + r() * 0.12;
      stampLeaf(dst, SIZE, SIZE, lf, px, py, sc, an.a + Math.PI / 2 + (r() - 0.5) * rotSpan, tintOf(shade), 0.12);
    }
  });
  return { data: dst, width: SIZE, height: SIZE };
}

/** Crops and centers a single spray inside `SIZE - 2 * BORDER` so `leafAtlas.ts` preserves tight framing. */
async function frameSingle(pic: Picture, file: string): Promise<void> {
  keepLargest(pic);
  const b = boxOf(pic), inner = SIZE - 2 * BORDER;
  const resized = await sharp(pic.data, { raw: { width: pic.width, height: pic.height, channels: 4 } })
    .extract({ left: b.left, top: b.top, width: b.right - b.left, height: b.bottom - b.top })
    .resize(inner, inner, { fit: 'inside' })
    .raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(SIZE * SIZE * 4);
  const ox = Math.floor((SIZE - resized.info.width) / 2), oy = Math.floor((SIZE - resized.info.height) / 2);
  for (let y = 0; y < resized.info.height; y++) {
    for (let x = 0; x < resized.info.width; x++) {
      resized.data.copy(out, 4 * ((oy + y) * SIZE + (ox + x)), 4 * (y * resized.info.width + x), 4 * (y * resized.info.width + x + 1));
    }
  }
  await sharp(out, { raw: { width: SIZE, height: SIZE, channels: 4 } }).png().toFile(file);
}

/** Builds neutral, high-contrast furrowed `256 × 256` `oakBark.jpg` from CC0 `Bark012_Color.jpg`. */
async function buildBark(outFile: string): Promise<void> {
  const src = await sharp(join(TEX_DIR, 'Bark012_Color.jpg')).resize(256, 256).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = src.info.width, h = src.info.height, out = Buffer.alloc(w * h * 3);
  let sum = 0;
  for (let i = 0; i < w * h; i++) sum += 0.2126 * src.data[i * 3] + 0.7152 * src.data[i * 3 + 1] + 0.0722 * src.data[i * 3 + 2];
  const mean = sum / (w * h), keep = 0.14;
  for (let i = 0; i < w * h; i++) {
    const r = src.data[i * 3], g = src.data[i * 3 + 1], b = src.data[i * 3 + 2];
    const lum = Math.max(1, 0.2126 * r + 0.7152 * g + 0.0722 * b);
    const val = Math.max(0, Math.min(255, 184 + Math.tanh(((lum - mean) / 62) * 1.15) * 84));
    out[i * 3] = Math.round(Math.max(0, Math.min(255, val * (1 - keep) + (r / lum) * val * keep)));
    out[i * 3 + 1] = Math.round(Math.max(0, Math.min(255, val * (1 - keep) + (g / lum) * val * keep)));
    out[i * 3 + 2] = Math.round(Math.max(0, Math.min(255, val * (1 - keep) + (b / lum) * val * keep)));
  }
  await sharp(out, { raw: { width: w, height: h, channels: 3 } }).sharpen({ sigma: 0.9 }).jpeg({ quality: 76, mozjpeg: true }).toFile(outFile);
}

const outDir = process.argv[2] ?? join(import.meta.dirname, 'surfaces');
const folder = mkdtempSync(join(tmpdir(), 'broadleaf-'));
try {
  const leaves = await extractLeaves();
  const clumpFiles = CLUMP_SEEDS.map((_, i) => join(folder, `clump${i + 1}.png`));
  for (const [i, seed] of CLUMP_SEEDS.entries()) {
    const clump = makeClump(leaves, seed);
    await sharp(clump.data, { raw: { width: clump.width, height: clump.height, channels: 4 } }).png().toFile(clumpFiles[i]);
  }
  console.log('leafClumps.png:');
  execFileSync(process.execPath, [join(import.meta.dirname, 'leafAtlas.ts'), join(outDir, 'leafClumps.png'), ...clumpFiles], { stdio: 'inherit' });

  const sprayFile = join(folder, 'spray.png');
  await frameSingle(makeOakSpray(leaves), sprayFile);
  console.log('oakSpray.png:');
  execFileSync(process.execPath, [join(import.meta.dirname, 'leafAtlas.ts'), join(outDir, 'oakSpray.png'), sprayFile], { stdio: 'inherit' });

  const barkOut = join(outDir, 'oakBark.jpg');
  await buildBark(barkOut);
  console.log(`oakBark.jpg: 256x256, ${(statSync(barkOut).size / 1024).toFixed(1)} KB`);
} finally {
  rmSync(folder, { recursive: true });
}
