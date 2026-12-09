// The test field: a flat 1 km square around the runway with trees for reference, and hills
// beyond it as a backdrop. Plain data and pure functions, so the renderer and later the
// physics read the same map, and maps can later come from files (see TODO "Maps as data").
import type { Vec3 } from './math.ts';

export interface Tree { x: number; z: number; height: number }

/** What wheels roll on: see SURFACES in world.ts. */
export type SurfaceKind = 'grass' | 'asphalt' | 'concrete';

/**
 * A solid box standing on the field: a runway's pavement, an apron, a hangar, a building.
 * Aircraft land on its top and crash into its sides. Metres, in world axes.
 */
export interface Structure {
  /** What it is, for the renderer: how it looks. */
  kind: 'runway' | 'apron' | 'hangar' | 'building';
  /** Centre of its footprint. */
  x: number;
  z: number;
  /** Across (local x) and along (local z), before turning by heading. */
  width: number;
  length: number;
  /** Height of its top. */
  top: number;
  /** Height of its underside; default -1, buried in the ground. Above the ground: a bridge. */
  bottom?: number;
  /** Turned about the vertical axis, rad: positive turns its length from +z towards +x. */
  heading?: number;
  /** What its top is made of. */
  surface: SurfaceKind;
}

export interface FieldMap {
  /** Half the side of the flying field in metres: a square centred on the origin. */
  half: number;
  /** Where aircraft start: x and z, on the highest surface there (y is ignored). */
  start: Vec3;
  /** Hills begin this far from the centre (in the square's own measure), rise over ramp. */
  hills: { from: number; ramp: number; height: number };
  trees: Tree[];
  structures: Structure[];
}

/** Repeatable random numbers in 0..1 (mulberry32): the same seed gives the same map. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Distance from the centre as the square measures it: equal along each side. */
const squareDistance = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z));

/** Ground height in metres. Flat (0) inside the field: the flight model assumes it. */
export function heightAt(map: FieldMap, x: number, z: number) {
  const { from, ramp, height } = map.hills;
  const t = Math.min(1, Math.max(0, (squareDistance(x, z) - from) / ramp));
  if (t === 0) return 0;
  const rise = t * t * (3 - 2 * t); // smoothstep
  // Rolling hills from a few long waves, 0..1.
  const waves = (Math.sin(x * 0.011 + 1.3) * Math.cos(z * 0.009) + Math.sin((x + z) * 0.006) * 0.6 + 1.6) / 3.2;
  return height * rise * waves;
}

export const insideField = (map: FieldMap, x: number, z: number) => squareDistance(x, z) <= map.half;

/** Horizontal distance from the start, in metres. */
export const distanceFromStart = (map: FieldMap, position: Vec3) =>
  Math.hypot(position[0] - map.start[0], position[2] - map.start[2]);

/** Places to keep free of trees: the runway with its approaches, and the pilot's spot. */
const CLEAR = [
  { x: 0, z: 0, halfX: 30, halfZ: 160 },
  { x: -12, z: -30, halfX: 25, halfZ: 25 },
];
const isClear = (x: number, z: number) =>
  CLEAR.some((c) => Math.abs(x - c.x) < c.halfX && Math.abs(z - c.z) < c.halfZ);

/** Trees in clumps and alone, inside the field and a little beyond, never near the runway. */
function scatterTrees(seed: number, half: number): Tree[] {
  const rand = random(seed);
  const trees: Tree[] = [];
  const reach = half * 1.4;
  const add = (x: number, z: number) => {
    if (squareDistance(x, z) > reach || isClear(x, z)) return;
    trees.push({ x, z, height: 5 + rand() * 7 });
  };
  for (let c = 0; c < 14; c++) {
    const cx = (rand() * 2 - 1) * reach;
    const cz = (rand() * 2 - 1) * reach;
    for (let i = 0; i < 18; i++) {
      const angle = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * 45;
      add(cx + Math.cos(angle) * r, cz + Math.sin(angle) * r);
    }
  }
  for (let i = 0; i < 80; i++) add((rand() * 2 - 1) * reach, (rand() * 2 - 1) * reach);
  return trees;
}

const HALF = 500;
export const TEST_FIELD: FieldMap = {
  half: HALF,
  start: [0, 0, -40],
  hills: { from: HALF + 150, ramp: 400, height: 90 },
  trees: scatterTrees(7, HALF),
  structures: [],
};
