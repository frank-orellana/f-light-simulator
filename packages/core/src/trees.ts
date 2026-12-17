// The trees as they stand: which of the models' kinds each is, how it is turned, tilted and
// sized, and what of it is solid. The renderer (render/field.ts) and the physics (world.ts)
// both ask here, so an aircraft hits the trunk and the leaves that are drawn, and flies
// through the gaps between them. The models' solid parts (data/trees.json) are written with
// the models by `pnpm trees`: docs/TREES.md.
import type { Touch } from './world.ts';
import type { Tree } from './map.ts';
import { setVec, type Vec3 } from './math.ts';
import models from './data/trees.json' with { type: 'json' };

/** The models' kinds, in their order in the pictures. */
export const TREE_KINDS = ['round', 'tall', 'spread', 'spruce', 'bush'] as const;
export type TreeKind = typeof TREE_KINDS[number];
export type TreeSpecies = 'oak' | 'maple' | 'birch' | 'redMaple' | 'pine' | 'cedar';

/**
 * A kind's solid parts, for a tree 1 m wide: wood, tapered limbs (x, y, z, radius at either
 * end); leaves, a ball each (x, y, z, radius); height, how tall the model is.
 */
interface Model { height: number; wood: number[][]; leaves: number[][] }
const MODELS: Record<TreeKind, Model> = models;

/** A kind's solid parts, to show them (the developers' tree viewer). */
export const treeSolids = (kind: TreeKind): Readonly<Model> => MODELS[kind];

/** Broadleaf trees by place (upland, swamp, scrub), as often as they are listed. */
const BROADLEAF: readonly (readonly TreeSpecies[])[] = [
  ['oak', 'oak', 'oak', 'oak', 'oak', 'maple', 'maple', 'maple', 'birch', 'birch'],
  ['redMaple', 'redMaple', 'redMaple', 'redMaple', 'redMaple', 'redMaple', 'birch'],
  ['oak'],
];
/** A tree that is not from a file: an upland conifer. */
const CONIFER = 1;

/** A tree's own random number k, 0 to 1: the same every time for the same look (treeLook). */
export function treeRandom(index: number, k: number) {
  const v = Math.sin((index + k * 0.137) * 12.9898) * 43758.5453;
  return v - Math.floor(v);
}

export interface TreeShape {
  species: TreeSpecies;
  kind: TreeKind;
  /** Turned about its own up, then tilted (rad): Babylon's RotationYawPitchRoll. */
  yaw: number; pitch: number; roll: number;
  /** The model's scale, across, up and along. */
  size: Vec3;
}

/**
 * What a tree's random choices (treeRandom) are drawn from: a file's tree its own seed, so a
 * tile can be built alone and a rebuild that adds or drops trees leaves the others' looks; a
 * tree without one (the map's own), its place in the list.
 */
export const treeLook = (index: number, tree: Tree & { seed?: number }) => tree.seed ?? index;

/** How the tree at this place in the map's list stands (the map's own trees first, then its file's). */
export function treeShape(index: number, tree: Tree & { kind?: number; seed?: number }): TreeShape {
  const look = treeLook(index, tree), r = (k: number) => treeRandom(look, k), { height, kind: code = CONIFER } = tree;
  const conifer = code % 2 === 1, where = Math.floor(code / 2), broadleaf = BROADLEAF[where];
  const species = conifer ? (where === 1 ? 'cedar' : 'pine') : broadleaf[Math.floor(r(4) * broadleaf.length)];
  // Spruces and cedars cones; pines and birches tall and narrow; scrub bushes; the other
  // broadleaf trees round, some spreading.
  const kind = conifer ? (where === 1 || r(8) < 0.5 ? 'spruce' : 'tall')
    : where === 2 ? 'bush' : species === 'birch' ? 'tall' : r(8) < 0.3 ? 'spread' : 'round';
  const lean = r(2) * 0.08, leanTo = r(3) * Math.PI * 2, wide = height * (0.85 + r(9) * 0.3);
  return {
    species, kind,
    yaw: r(1) * Math.PI * 2, pitch: lean * Math.cos(leanTo), roll: lean * Math.sin(leanTo),
    size: [wide, height / MODELS[kind].height, wide * (0.85 + r(11) * 0.3)],
  };
}

/** A kind's parts are found through BINS x BINS x BINS boxes round it, each listing those that reach into it. */
const BINS = 12;
/** The most a tree is taller for its width than its model (the least size across): its leaves,
 *  as round as the tree is tall, then reach this much farther across the model. */
const SLIM = 1 / 0.85 ** 2;

/**
 * Each kind's solid parts, 8 numbers each (a ball: x, y, z, radius and NaN; a limb as in
 * Model), the boxes' lists of them, and how far they reach from the trunk's foot.
 */
const SOLIDS = TREE_KINDS.map((kind) => {
  const { wood, leaves, height } = MODELS[kind], slim = SLIM / height;
  const parts = [...leaves.map((ball) => [...ball, NaN, NaN, NaN, NaN]), ...wood];
  const boxes = parts.map((q) => {
    const ball = Number.isNaN(q[4]), r = ball ? q[3] : Math.max(q[3], q[7]), end = ball ? 0 : 4;
    return [0, 1, 2].map((k) => {
      const reach = k === 1 ? r * (ball ? 1 : 1.5 * height) : r * (ball ? slim : 1.5);
      return [Math.min(q[k], q[k + end]) - reach, Math.max(q[k], q[k + end]) + reach];
    });
  });
  const low = [0, 1, 2].map((k) => Math.min(...boxes.map((b) => b[k][0])));
  const per = low.map((from, k) => BINS / (Math.max(...boxes.map((b) => b[k][1])) - from + 1e-6));
  const bins: number[][] = Array.from({ length: BINS ** 3 }, () => []);
  boxes.forEach((box, part) => {
    const [[x0, x1], [y0, y1], [z0, z1]] = box.map((range, k) => range.map((v) => Math.floor((v - low[k]) * per[k])));
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) bins[(y * BINS + z) * BINS + x].push(part * 8);
  });
  const starts = new Uint16Array(bins.length + 1);
  bins.forEach((list, i) => { starts[i + 1] = starts[i] + list.length; });
  return {
    parts: Float64Array.from(parts.flat()), low, per, starts, list: Uint16Array.from(bins.flat()),
    across: Math.max(...parts.map((q) => Math.max(Math.hypot(q[0], q[2]), Math.hypot(q[4], q[6]) || 0))),
    round: Math.max(...parts.map((q) => Math.max(q[3], q[7] || 0))),
  };
});

const CELL = 16; // m
/** Numbers per tree in a cell: x, z, ground, top, reach squared, its place in the list. */
const NEAR = 6;
/** Numbers per tree of its shape: kind, size (3), rotation (3 rows of 3). */
const SHAPE = 13;

/**
 * Trees by the ground they stand on, in square cells. A point costs one lookup, none while
 * above every tree's top, and looks at a tree's parts only within its reach.
 */
export function treeGrid(trees: readonly Tree[], ground: (x: number, z: number) => number) {
  const lists = new Map<number, number[]>(), shapes = new Float32Array(trees.length * SHAPE);
  const key = (ix: number, iz: number) => (ix + 32768) * 65536 + (iz + 32768);
  let highest = -Infinity;
  for (const [i, t] of trees.entries()) {
    const { kind, yaw, pitch, roll, size } = treeShape(i, t), k = TREE_KINDS.indexOf(kind);
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
    const o = i * SHAPE;
    shapes[o] = k; shapes[o + 1] = size[0]; shapes[o + 2] = size[1]; shapes[o + 3] = size[2];
    shapes[o + 4] = cy * cr + sy * sp * sr; shapes[o + 5] = sy * sp * cr - cy * sr; shapes[o + 6] = sy * cp;
    shapes[o + 7] = cp * sr; shapes[o + 8] = cp * cr; shapes[o + 9] = -sp;
    shapes[o + 10] = cy * sp * sr - sy * cr; shapes[o + 11] = sy * sr + cy * sp * cr; shapes[o + 12] = cy * cp;
    const lean = Math.abs(pitch) + Math.abs(roll), { across, round } = SOLIDS[k];
    const wide = across * Math.max(size[0], size[2]) + round * size[1], r = wide + lean * t.height;
    const g = ground(t.x, t.z), top = g + t.height + lean * wide;
    highest = Math.max(highest, top);
    for (let iz = Math.floor((t.z - r) / CELL); iz <= Math.floor((t.z + r) / CELL); iz++) {
      for (let ix = Math.floor((t.x - r) / CELL); ix <= Math.floor((t.x + r) / CELL); ix++) {
        const at = key(ix, iz);
        let list = lists.get(at);
        if (!list) lists.set(at, list = []);
        list.push(t.x, t.z, g, top, r * r, i);
      }
    }
  }
  const cells = new Map<number, Float64Array>();
  for (const [k, list] of lists) cells.set(k, Float64Array.from(list));
  /** Fills out when p is inside a tree's wood or leaves; false otherwise. */
  return (p: Vec3, out: Touch): boolean => {
    if (p[1] >= highest) return false;
    const cell = cells.get(key(Math.floor(p[0] / CELL), Math.floor(p[2] / CELL)));
    if (!cell) return false;
    for (let i = 0; i < cell.length; i += NEAR) {
      const dx = p[0] - cell[i], dz = p[2] - cell[i + 1];
      if (dx * dx + dz * dz >= cell[i + 4] || p[1] >= cell[i + 3] || p[1] < cell[i + 2]) continue;
      if (inParts(shapes, cell[i + 5] * SHAPE, dx, p[1] - cell[i + 2], dz, out)) return true;
    }
    return false;
  };
}

/**
 * Whether a point, dx, dy, dz from a tree's foot, is in one of its parts; the way out is
 * straight away from the part's middle. The parts' places are scaled with the model, their
 * roundness is not (a leaf cluster is drawn as high as wide).
 */
function inParts(m: Float32Array, o: number, dx: number, dy: number, dz: number, out: Touch): boolean {
  // Into the tree's own axes: the rotation undone.
  const x = dx * m[o + 4] + dy * m[o + 7] + dz * m[o + 10];
  const y = dx * m[o + 5] + dy * m[o + 8] + dz * m[o + 11];
  const z = dx * m[o + 6] + dy * m[o + 9] + dz * m[o + 12];
  const { parts, low, per, starts, list } = SOLIDS[m[o]], wide = m[o + 1], tall = m[o + 2], deep = m[o + 3];
  const bx = Math.floor((x / wide - low[0]) * per[0]), by = Math.floor((y / tall - low[1]) * per[1]), bz = Math.floor((z / deep - low[2]) * per[2]);
  if (!(bx >= 0 && bx < BINS && by >= 0 && by < BINS && bz >= 0 && bz < BINS)) return false;
  const bin = (by * BINS + bz) * BINS + bx;
  let ax = 0, ay = 0, az = 0, depth = 0;
  for (let n = starts[bin], end = starts[bin + 1]; n < end && depth <= 0; n++) {
    const i = list[n], px = parts[i] * wide, py = parts[i + 1] * tall, pz = parts[i + 2] * deep;
    ax = x - px; ay = y - py; az = z - pz;
    let r = parts[i + 3] * tall;
    if (parts[i + 4] === parts[i + 4]) { // not NaN: a limb
      const lx = parts[i + 4] * wide - px, ly = parts[i + 5] * tall - py, lz = parts[i + 6] * deep - pz;
      const t = Math.max(0, Math.min(1, (ax * lx + ay * ly + az * lz) / (lx * lx + ly * ly + lz * lz)));
      ax -= lx * t; ay -= ly * t; az -= lz * t;
      r = (parts[i + 3] + (parts[i + 7] - parts[i + 3]) * t) * wide;
    }
    const d2 = ax * ax + ay * ay + az * az;
    if (d2 < r * r) depth = r - Math.sqrt(d2);
  }
  if (depth <= 0) return false;
  out.depth = depth;
  out.surface = 'tree';
  const d = Math.sqrt(ax * ax + ay * ay + az * az);
  if (d < 1e-6) setVec(out.normal, 0, 1, 0);
  else {
    setVec(out.normal,
      (ax * m[o + 4] + ay * m[o + 5] + az * m[o + 6]) / d,
      (ax * m[o + 7] + ay * m[o + 8] + az * m[o + 9]) / d,
      (ax * m[o + 10] + ay * m[o + 11] + az * m[o + 12]) / d);
  }
  return true;
}
