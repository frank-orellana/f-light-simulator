// The trees as they stand: which of the models' kinds each is, how it is turned, tilted and
// sized, and what of it is solid. The renderer (render/field.ts) and the physics (world.ts)
// both ask here, so an aircraft hits the trunk and the leaves that are drawn, and flies
// through the gaps between them. Which kinds there are, which of them each species is drawn as and
// what of each is solid are data (data/trees.json), written with the models: docs/TREES.md.
import { Cells } from './cells.ts';
import type { Touch } from './world.ts';
import type { Tree } from './map.ts';
import { setVec, type Vec3 } from './math.ts';
import data from './data/trees.json' with { type: 'json' };

export type TreeSpecies = 'oak' | 'maple' | 'birch' | 'redMaple' | 'pine' | 'cedar';
const PLANTED = ['oak', 'maple', 'birch', 'redMaple', 'pine', 'cedar', 'scrub'] as const;
/** What a forest is planted with: a species, or the low growth of any. */
export type Planted = (typeof PLANTED)[number];

/**
 * A kind's solid parts, for a tree 1 m wide: wood, tapered limbs (x, y, z, radius at either
 * end); leaves, a ball each (x, y, z, radius); height, how tall the model is.
 */
export interface TreeSolid { height: number; wood: number[][]; leaves: number[][] }
/** For each species, the kinds it is drawn as and how often, one to another: { spruce: 1, pine: 1 } is half and half. */
export type SpeciesKinds = Record<Planted, Record<string, number>>;
/** data/trees.json, and the solids.json of a set of trees (`pnpm tree-set`). */
export interface TreeSolids { kinds: Record<string, TreeSolid>; species: SpeciesKinds }
const MODELS: Record<string, TreeSolid> = data.kinds;

/** The models' kinds, in their order in the pictures. */
export const TREE_KINDS: readonly string[] = Object.keys(MODELS);

/**
 * Columns and rows of kinds in the impostor pictures: compact enough to stay under 4096 px (768 px a kind),
 * while avoiding 3-row grids (2304 px high) that fail packPhoto.ts's 16 px mip alignment.
 */
export function impostorGrid(kinds: number): [cols: number, rows: number] {
  if (kinds <= 2) return [Math.max(1, kinds), 1];
  if (kinds <= 10) return [Math.ceil(kinds / 2), 2];
  if (kinds <= 16) return [4, 4];
  const cols = Math.ceil(Math.sqrt(kinds));
  return [cols, Math.ceil(kinds / cols)];
}

/** A kind's solid parts, to show them (the developers' tree viewer). */
export const treeSolids = (kind: string): Readonly<TreeSolid> => MODELS[kind];

/** The kinds of tree a forest is drawn with: which each planted species is, from a number of the tree's own, 0 to 1. */
export interface Forest { kinds: readonly string[]; heights: readonly number[]; kindOf(planted: Planted, roll: number): number }

/** heights: how tall each kind's model is, for a tree 1 m tall. */
export function forestOf(kinds: readonly string[], heights: readonly number[], species: SpeciesKinds): Forest {
  const shares = Object.fromEntries(PLANTED.map((planted) => {
    const weights = species[planted] ?? {}, all = Object.values(weights).reduce((sum, w) => sum + w, 0);
    if (!(all > 0)) throw new Error(`trees: no kind to draw ${planted} as; the set's species must name one`);
    let share = 0;
    return [planted, Object.entries(weights).map(([kind, weight]) => {
      if (!kinds.includes(kind)) throw new Error(`trees: ${planted} is drawn as ${kind}, which is none of ${kinds.join(', ')}`);
      return { kind: kinds.indexOf(kind), below: (share += weight / all) };
    })];
  }));
  return {
    kinds, heights,
    kindOf(planted, roll) {
      const list = shares[planted];
      let i = 0;
      while (i < list.length - 1 && roll >= list[i].below) i++;
      return list[i].kind;
    },
  };
}
/** The game's own. */
export const FOREST = forestOf(TREE_KINDS, TREE_KINDS.map((kind) => MODELS[kind].height), data.species);

/** Broadleaf trees by place (upland, swamp, scrub), as often as they are listed. */
const BROADLEAF: readonly (readonly TreeSpecies[])[] = [
  ['oak', 'oak', 'oak', 'oak', 'oak', 'maple', 'maple', 'maple', 'birch', 'birch'],
  ['redMaple', 'redMaple', 'redMaple', 'redMaple', 'redMaple', 'redMaple', 'birch'],
  ['oak'],
];
/** A tree that is not from a file: an upland conifer. */
const CONIFER = 1;

const placeOf = (code: number) => Math.min(BROADLEAF.length - 1, Math.floor(code / 2)), isConifer = (code: number) => code % 2 === 1;
/** The species of a tree by its file's code, from a number of its own, 0 to 1. */
export function speciesOf(code: number, roll: number): TreeSpecies {
  const broadleaf = BROADLEAF[placeOf(code)];
  return isConifer(code) ? (placeOf(code) === 1 ? 'cedar' : 'pine') : broadleaf[Math.floor(roll * broadleaf.length)];
}
/** What such a tree is planted as: scrub's oaks have an oak's colours, not its size. */
export const plantedAs = (code: number, species: TreeSpecies): Planted => (!isConifer(code) && placeOf(code) === 2 ? 'scrub' : species);

/** Past this V8's Math.sin takes seven times as long: it then brings an angle into the first turn by a method for any size of angle. */
const LONG = 800_000;
/** A turn, 2π, in three parts: up to eight million turns times the first two are exact in a double. */
const TURN = 6.283185310661793, TURN_REST = -3.4822062802697396e-09, TURN_LAST = 2.068073192717642e-18;

/** A tree's own random number k, 0 to 1: the same every time for the same look (treeLook). */
export function treeRandom(index: number, k: number) {
  let angle = (index + k * 0.137) * 12.9898;
  // The streamed forests' looks are numbered in the millions, ten of these a tree.
  if (angle > LONG && angle < 5e7) {
    const turns = Math.round(angle / (2 * Math.PI));
    angle = angle - turns * TURN - turns * TURN_REST - turns * TURN_LAST;
  }
  const v = Math.sin(angle) * 43758.5453;
  return v - Math.floor(v);
}

export interface TreeShape {
  species: TreeSpecies;
  /** Its place among the forest's kinds. */
  kind: number;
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

/** How the tree at this place in the map's list stands (the map's own trees first, then its file's). forest: what it is drawn with. */
export function treeShape(index: number, tree: Tree & { kind?: number; seed?: number }, forest = FOREST): TreeShape {
  const look = treeLook(index, tree), r = (k: number) => treeRandom(look, k), { height, kind: code = CONIFER } = tree;
  const species = speciesOf(code, r(4)), kind = forest.kindOf(plantedAs(code, species), r(8));
  const lean = r(2) * 0.08, leanTo = r(3) * Math.PI * 2, wide = height * (0.85 + r(9) * 0.3);
  return {
    species, kind,
    yaw: r(1) * Math.PI * 2, pitch: lean * Math.cos(leanTo), roll: lean * Math.sin(leanTo),
    size: [wide, height / forest.heights[kind], wide * (0.85 + r(11) * 0.3)],
  };
}

/** A kind's parts are found through BINS x BINS x BINS boxes round it, each listing those that reach into it. */
const BINS = 12;
/** The most a tree is taller for its width than its model (the least size across): its leaves,
 *  as round as the tree is tall, then reach this much farther across the model. */
const SLIM = 1 / 0.85 ** 2;

/**
 * Each kind's solid parts, 8 numbers each (a ball: x, y, z, radius and NaN; a limb as in
 * TreeSolid), the boxes' lists of them, and how far they reach from the trunk's foot.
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
/** Side of the squares the trees' feet are sorted into, m. */
const PLOT = 64;
/** No tree stands this far out (m): there, and at an infinite place, adding 1 to a square's number stops changing it, and counting squares never ends. */
const NOWHERE = 1e9;
/** Numbers per tree in a cell: x, z, ground, top, reach squared, its place in the list. */
const NEAR = 6;
/** How far a tree reaches from its foot at most, per metre of its height: treeShape's widest and most leaning. */
const REACH = Math.max(...SOLIDS.map(({ across, round }, k) => across * 1.15 ** 2 + round / MODELS[TREE_KINDS[k]].height)) + 0.08 * Math.SQRT2;

/**
 * Trees by the ground they stand on, in square cells. A point costs one lookup, and looks at a
 * tree's parts only within its reach. A cell is made when a point is first in it: a map has tens
 * of thousands of trees, a quarter of a second of a phone's work, and a flight comes near few.
 */
export function treeGrid(trees: readonly Tree[], ground: (x: number, z: number) => number) {
  const plots = new Cells<number[]>(), shapes = new Map<number, Float64Array>(), cells = new Cells<Float64Array>();
  let tallest = 0;
  for (let i = 0; i < trees.length; i++) {
    const { x, z, height } = trees[i], px = Math.floor(x / PLOT), pz = Math.floor(z / PLOT), plot = plots.get(px, pz);
    if (plot) plot.push(i); else plots.set(px, pz, [i]);
    if (height > tallest) tallest = height;
  }
  /** A tree as a cell lists it, then its shape: kind, size (3), rotation (3 rows of 3). */
  function shapeOf(i: number) {
    const made = shapes.get(i);
    if (made) return made;
    const t = trees[i], { kind: k, yaw, pitch, roll, size } = treeShape(i, t);
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
    const lean = Math.abs(pitch) + Math.abs(roll), { across, round } = SOLIDS[k];
    const wide = across * Math.max(size[0], size[2]) + round * size[1], r = wide + lean * t.height, g = ground(t.x, t.z);
    const shape = Float64Array.of(
      t.x, t.z, g, g + t.height + lean * wide, r * r, i,
      k, ...size, cy * cr + sy * sp * sr, sy * sp * cr - cy * sr, sy * cp, cp * sr, cp * cr, -sp, cy * sp * sr - sy * cr, sy * sr + cy * sp * cr, cy * cp,
    );
    shapes.set(i, shape);
    return shape;
  }
  /** The trees whose reach comes into cell ix, iz, in the list's order. */
  function cellAt(ix: number, iz: number) {
    const x0 = ix * CELL, z0 = iz * CELL, far = tallest * REACH, near: number[] = [], list: number[] = [];
    if (Math.abs(x0) > NOWHERE || Math.abs(z0) > NOWHERE) return new Float64Array(0);
    for (let pz = Math.floor((z0 - far) / PLOT); pz <= Math.floor((z0 + CELL + far) / PLOT); pz++) {
      for (let px = Math.floor((x0 - far) / PLOT); px <= Math.floor((x0 + CELL + far) / PLOT); px++) {
        for (const i of plots.get(px, pz) ?? []) {
          const { x, z, height } = trees[i], r = height * REACH;
          if (x + r >= x0 && x - r <= x0 + CELL && z + r >= z0 && z - r <= z0 + CELL) near.push(i);
        }
      }
    }
    for (const i of near.sort((a, b) => a - b)) {
      const shape = shapeOf(i), [x, z, , , r2] = shape, r = Math.sqrt(r2);
      if (x + r >= x0 && x - r <= x0 + CELL && z + r >= z0 && z - r <= z0 + CELL) for (let n = 0; n < NEAR; n++) list.push(shape[n]);
    }
    return Float64Array.from(list);
  }
  /** Fills out when p is inside a tree's wood or leaves; false otherwise. */
  return (p: Vec3, out: Touch): boolean => {
    const ix = Math.floor(p[0] / CELL), iz = Math.floor(p[2] / CELL);
    let cell = cells.get(ix, iz);
    if (!cell) cells.set(ix, iz, cell = cellAt(ix, iz));
    for (let i = 0; i < cell.length; i += NEAR) {
      const dx = p[0] - cell[i], dz = p[2] - cell[i + 1];
      if (dx * dx + dz * dz >= cell[i + 4] || p[1] >= cell[i + 3] || p[1] < cell[i + 2]) continue;
      if (inParts(shapes.get(cell[i + 5])!, NEAR, dx, p[1] - cell[i + 2], dz, out)) return true;
    }
    return false;
  };
}

/**
 * Whether a point, dx, dy, dz from a tree's foot, is in one of its parts; the way out is
 * straight away from the part's middle. The parts' places are scaled with the model, their
 * roundness is not (a leaf cluster is drawn as high as wide).
 */
function inParts(m: Float64Array, o: number, dx: number, dy: number, dz: number, out: Touch): boolean {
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
