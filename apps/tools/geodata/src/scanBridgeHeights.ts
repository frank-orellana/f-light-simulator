// How far the bridges of Boston's own model that nobody surveyed are off the laser scan's decks:
//   pnpm --filter geodata scan-bridge-heights
// writes scans/boston-bridges.heights.json, which place/bridgeHeights.ts puts them right with.
import { writeFileSync } from 'node:fs';
import { bostonBridgeModels } from './place/bostonModels.ts';
import type { BridgeHeights, Measured } from './place/bridgeHeights.ts';
import { readScan } from './place/lidar.ts';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);

const SCAN = 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/MA_CentralEastern_1_2021/';
/** A measurement is of a square of this side, m, that has at least LEAST cells of deck, whose offsets differ by at most SPREAD, m (its middle 60%). */
const SQUARE = 30, LEAST = 60, SPREAD = 1.6;
/** Two of one deck this near, m, that differ by more than APART, m, are of roads over each other that the model has at one height: neither counts. */
const NEAR = 45, APART = 3;
/** A bridge with less of itself measured than this, and in fewer squares than MANY, is left as it is: built since, or drawn elsewhere. */
const ENOUGH = 0.25, MANY = 50;
/** Under the scan's 1 m cells at a big bridge, fewer points a cell are enough. */
const BIG = 400_000;

const at = (sorted: number[], share: number) => sorted[Math.floor(share * (sorted.length - 1))];
const out: Record<string, BridgeHeights> = {};
for await (const { id, name, surveyed, lat, lon, points, triangles } of bostonBridgeModels()) {
  if (surveyed) continue;
  const half = (k: 0 | 2) => Math.ceil(points.reduce((m, p) => Math.max(m, Math.abs(p[k])), 0) + 25);
  const W = half(0), H = half(2);
  const grid = await readScan({
    name, scan: SCAN, credit: '', origin: { lat, lon }, area: { west: -W, south: -H, east: W, north: H }, depth: W * H > BIG ? 9 : 10, bridges: {}, rest: { name: '' }, zones: [],
  });
  const top = highest(points.map(([x, y, z]) => [x + W, y, z + H] as const), triangles, grid.width, grid.height);
  const squares = new Map<string, { off: number[]; deck: number[] }>();
  let cells = 0, good = 0;
  top.forEach((y, i) => {
    const deck = grid.top[i];
    if (Number.isNaN(y)) return;
    cells++;
    if (Number.isNaN(deck)) return;
    const key = `${Math.floor((i % grid.width - W) / SQUARE)},${Math.floor((Math.floor(i / grid.width) - H) / SQUARE)}`;
    let s = squares.get(key);
    if (!s) squares.set(key, s = { off: [], deck: [] });
    s.off.push(deck - y);
    s.deck.push(y);
  });
  const all: [number, number, number, number][] = [];
  for (const [key, s] of squares) {
    const off = s.off.sort((a, b) => a - b), deck = s.deck.sort((a, b) => a - b);
    if (off.length < LEAST || at(off, 0.8) - at(off, 0.2) > SPREAD) continue;
    const [i, j] = key.split(',').map(Number);
    good += off.length;
    all.push([(i + 0.5) * SQUARE, (j + 0.5) * SQUARE, +at(off, 0.5).toFixed(2), +at(deck, 0.5).toFixed(2)]);
  }
  const measured = all.filter(([x, z, off, deck]) => !all.some((o) => Math.hypot(o[0] - x, o[1] - z) < NEAR && Math.abs(o[3] - deck) < 2 && Math.abs(o[2] - off) > APART));
  const offs = measured.map((m) => m[2]), used = cells > 0 && (good / cells >= ENOUGH || measured.length >= MANY);
  console.log(`${name}: ${measured.length} of ${all.length} measured, ${Math.round(100 * good / (cells || 1))}% of ${cells} m², ${Math.min(...offs)} to ${Math.max(...offs)} m${used ? '' : ': left as it is'}`);
  if (used) out[id] = { name, lat, lon, at: measured satisfies Measured };
}
const rows = Object.entries(out).sort(([a], [b]) => a.localeCompare(b)).map(([id, b]) => ` ${JSON.stringify(id)}: ${JSON.stringify(b)}`);
writeFileSync(new URL('../scans/boston-bridges.heights.json', import.meta.url), `{\n${rows.join(',\n')}\n}\n`);

/** The highest of some triangles over each cell of a grid, 1 a side; NaN where there is none. */
function highest(points: readonly (readonly [number, number, number])[], triangles: readonly (readonly [number, number, number])[], width: number, height: number) {
  const top = new Float32Array(width * height).fill(NaN);
  for (const t of triangles) {
    const [a, b, c] = t.map((i) => points[i]), det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(det) < 1e-6) continue;
    const from = (k: 0 | 2) => Math.max(0, Math.floor(Math.min(a[k], b[k], c[k]))), to = (k: 0 | 2, most: number) => Math.min(most - 1, Math.max(a[k], b[k], c[k]));
    for (let j = from(2); j <= to(2, height); j++) for (let i = from(0); i <= to(0, width); i++) {
      const x = i + 0.5 - c[0], z = j + 0.5 - c[2];
      const u = ((b[2] - c[2]) * x + (c[0] - b[0]) * z) / det, v = ((c[2] - a[2]) * x + (a[0] - c[0]) * z) / det;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const y = u * a[1] + v * b[1] + (1 - u - v) * c[1], at = j * width + i;
      if (!(top[at] >= y)) top[at] = y;
    }
  }
  return top;
}
