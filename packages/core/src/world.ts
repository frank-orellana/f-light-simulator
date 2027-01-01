// What every flight model reads about its surroundings: the ground and the air. One World per
// session, so every model (ours, a future JSBSim) flies over the same hills in the same wind.
// Solid things are the terrain and the map's structures: boxes such as a runway's pavement, a
// hangar or a building, which can be landed on and flown into.
import { isBuildingKind } from './buildings.ts';
import { Cells } from './cells.ts';
import { heightAt, heightUnder, under as heightFound, waterDepth, type FieldMap, type Structure, type SurfaceKind, type Tree } from './map.ts';
import { magnitude, setVec, vec3, type Vec3 } from './math.ts';
import { boxStructure, objectBoxes, type MapObjects } from './props.ts';
import { over, roofOver } from './roofs.ts';
import { lineThrough, range, SEAM, shapeWayOut, way, type SolidShape } from './solidShape.ts';
import { treeGrid } from './trees.ts';
import { terrainReach } from './terrain.ts';
import { hollow, hollowAt } from './tunnels.ts';
import type { WorldGround } from './worldTiles.ts';

export interface Air { density: number; wind: Vec3 }

/** A point inside something solid: how deep, the shortest way out, and what it is made of (only depth and normal are told of a point outside). */
export interface Touch {
  /** Metres inside, along the normal; 0 or less: not touching. */
  depth: number;
  /** Way out (unit length): up on the ground or a roof, sideways against a wall. */
  normal: Vec3;
  surface: SurfaceKind;
  /** Estimated depth (m) to the seabed when surface is 'water'; 0 on dry surfaces. */
  waterDepth: number;
}
export const touch = (): Touch => ({ depth: 0, normal: [0, 1, 0], surface: 'grass', waterDepth: 0 });

export interface World {
  /**
   * Height in metres of the highest solid top at x, z: terrain or a structure's roof. below: only
   * the tops no higher than this, as under a bridge (the terrain always counts).
   */
  heightAt(x: number, z: number, below?: number): number;
  /**
   * Fills `out` for the point p (world axes) and returns it. from: where the point last was
   * outside everything, if known: a box it came into is left the way it came in, not by the
   * nearest face (which, past a thin box's middle, is the far one).
   */
  touchAt(p: Vec3, out: Touch, from?: Vec3): Touch;
  /** Air at a point, at the simulation's time (s). Still here; windyWorld (wind.ts) adds wind. */
  air(position: Vec3, time: number): Air;
}

/** How a surface treats wheels: rolling and sideways friction coefficients. */
export const SURFACES: Record<SurfaceKind, { rolling: number; grip: number }> = {
  grass: { rolling: 0.04, grip: 0.8 },
  asphalt: { rolling: 0.02, grip: 0.9 },
  concrete: { rolling: 0.025, grip: 0.85 },
  water: { rolling: 1, grip: 1 }, // never rolled on: touching it is a crash
  tree: { rolling: 1, grip: 1 }, // the same
};

/**
 * A wheel rides up an edge no higher than this (m), like a kerb; deeper below a top, the
 * point has hit the side. Also how far a point may sink into a top before it counts as a side.
 */
export const KERB = 0.08;
/** How far past a way out (m) to look for another solid hiding it. */
const COVER = 0.01;

const STILL: Air = { density: 1.225, wind: [0, 0, 0] };

/** Air density in the standard atmosphere at a (density) altitude, kg/m³: the troposphere's. */
export const isaDensity = (altitude: number) => 1.225 * Math.max(0, 1 - 2.25577e-5 * altitude) ** 4.2559;
/** Feet to metres, for the published altitudes. */
export const FEET = 0.3048;

/** Endless flat grass at height 0: for tests. */
export const FLAT_WORLD: World = {
  heightAt: () => 0,
  touchAt: (p, out) => {
    out.depth = -p[1];
    setVec(out.normal, 0, 1, 0);
    out.surface = 'grass';
    return out;
  },
  air: () => STILL,
};

// Where the last point looked at lies in a structure's own axes: lx across, lz along.
let lx = 0, lz = 0;
// The face insideStructure last chose as the way out (TOP, BOTTOM...).
let lastFace = 0;

/**
 * A box tilted by pitch or roll: its middle, its own axes in world axes, and the same box level
 * and centred at the origin, which a point is checked against once moved into the box's axes
 * (RACING.md, "Turned boxes"). One with a shape of its own (solidShape.ts) goes the same way, turned or not.
 */
interface Turned { c: Vec3; ex: Vec3; ey: Vec3; ez: Vec3; half: Vec3; level: Structure }
const turnedBoxes = new WeakMap<Structure, Turned>();
const isTurned = (s: Structure) => !!(s.pitch || s.roll || s.shape);

/** v turned by roll about z, then pitch about x, then heading about y (in place). */
function turnVec(v: Vec3, heading: number, pitch: number, roll: number): Vec3 {
  let [x, y, z] = v;
  const cr = Math.cos(roll), sr = Math.sin(roll); // top towards +x: a turn of -roll about z
  [x, y] = [x * cr + y * sr, -x * sr + y * cr];
  const cp = Math.cos(pitch), sp = Math.sin(pitch); // raising +z: a turn of -pitch about x
  [y, z] = [y * cp + z * sp, -y * sp + z * cp];
  const ch = Math.cos(heading), sh = Math.sin(heading);
  [x, z] = [x * ch + z * sh, -x * sh + z * ch];
  return setVec(v, x, y, z);
}

function turnedBox(s: Structure): Turned {
  let t = turnedBoxes.get(s);
  if (!t) {
    const { heading = 0, pitch = 0, roll = 0, bottom = -1 } = s;
    const half = (s.top - bottom) / 2;
    const { ridge: _ridge, roof: _roof, ...rest } = s;
    t = {
      c: [s.x, (s.top + bottom) / 2, s.z],
      ex: turnVec([1, 0, 0], heading, pitch, roll),
      ey: turnVec([0, 1, 0], heading, pitch, roll),
      ez: turnVec([0, 0, 1], heading, pitch, roll),
      half: [s.width / 2, half, s.length / 2],
      level: { ...rest, x: 0, z: 0, heading: 0, pitch: 0, roll: 0, top: half, bottom: -half },
    };
    turnedBoxes.set(s, t);
  }
  return t;
}

/** p (world) in a turned box's own axes, into out. */
function intoBox(t: Turned, p: Vec3, out: Vec3): Vec3 {
  const dx = p[0] - t.c[0], dy = p[1] - t.c[1], dz = p[2] - t.c[2];
  return setVec(out,
    dx * t.ex[0] + dy * t.ex[1] + dz * t.ex[2],
    dx * t.ey[0] + dy * t.ey[1] + dz * t.ey[2],
    dx * t.ez[0] + dy * t.ez[1] + dz * t.ez[2]);
}
const boxP = vec3(), boxFrom = vec3();
const bounds = vec3(), origin = vec3(), up = vec3();

/** The highest point of a turned box above x, z: where a vertical line leaves it; NaN if it misses. */
function turnedTopAt(s: Structure, x: number, z: number, underside = false, below = Infinity): number {
  const t = turnedBox(s), { level } = t;
  const dx = x - t.c[0], dz = z - t.c[2];
  // The line (x, c.y + k, z) in the box's axes: origin + k * up.
  origin[0] = dx * t.ex[0] + dz * t.ex[2]; origin[1] = dx * t.ey[0] + dz * t.ey[2]; origin[2] = dx * t.ez[0] + dz * t.ez[2];
  up[0] = t.ex[1]; up[1] = t.ey[1]; up[2] = t.ez[1];
  if (s.shape) {
    if (!lineThrough(s.shape, t.half, origin, up)) return NaN;
    // In a pipe, its floor.
    return t.c[1] + (underside ? range.lo : t.c[1] + range.hi > below && range.openLo > range.lo ? range.openLo : range.hi);
  }
  bounds[0] = level.width / 2; bounds[1] = level.top; bounds[2] = level.length / 2;
  let lo = -Infinity, hi = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(up[i]) < 1e-12) {
      if (Math.abs(origin[i]) >= bounds[i]) return NaN;
      continue;
    }
    const a = (-bounds[i] - origin[i]) / up[i], b = (bounds[i] - origin[i]) / up[i];
    lo = Math.max(lo, Math.min(a, b));
    hi = Math.min(hi, Math.max(a, b));
  }
  return hi > lo ? t.c[1] + (underside ? lo : hi) : NaN;
}

/** The height of the structure's top above x, z (its roof, sloping if pitched); NaN outside. below: where that is higher, the floor inside it, if it is a pipe. */
export function topAt(s: Structure, x: number, z: number, below = Infinity): number {
  if (isTurned(s)) return turnedTopAt(s, x, z, false, below);
  const heading = s.heading ?? 0;
  const dx = x - s.x, dz = z - s.z;
  const cos = Math.cos(heading), sin = Math.sin(heading);
  lx = dx * cos - dz * sin;
  lz = dx * sin + dz * cos;
  if (Math.abs(lx) >= s.width / 2 || Math.abs(lz) >= s.length / 2) return NaN;
  if (s.ridge === undefined) return s.top;
  roofOver(s.roof, s.width, s.ridge - s.top, lx);
  return s.top + over.up;
}

/** The height of the structure's underside above x, z; NaN outside. */
export function bottomAt(s: Structure, x: number, z: number): number {
  if (isTurned(s)) return turnedTopAt(s, x, z, true);
  return Number.isNaN(topAt(s, x, z)) ? NaN : s.bottom ?? -1;
}

/** A structure's faces, as ways out: its top, underside, and sides towards -x, +x, -z, +z
 *  in its own axes. A set of them is a bit mask, 1 << face. */
const TOP = 0, BOTTOM = 1, LEFT = 2, RIGHT = 3, BACK = 4, FRONT = 5;

/**
 * The face a move from `from` to the point at local lx, lz, height y came into the structure
 * by: the last of its faces the move crossed; -1 when from is inside too.
 */
function entryFace(s: Structure, from: Vec3, y: number, roof: number, bottom: number): number {
  const heading = s.heading ?? 0, cos = Math.cos(heading), sin = Math.sin(heading);
  const dx = from[0] - s.x, dz = from[2] - s.z;
  const fx = dx * cos - dz * sin, fz = dx * sin + dz * cos, fy = from[1];
  const hx = s.width / 2, hz = s.length / 2;
  let face = -1, last = -Infinity;
  // How far along the move each face was crossed, 0..1; the latest is the way in.
  const cross = (f: number, t: number) => { if (t > last) { last = t; face = f; } };
  if (fx <= -hx) cross(LEFT, (-hx - fx) / (lx - fx));
  if (fx >= hx) cross(RIGHT, (fx - hx) / (fx - lx));
  if (fz <= -hz) cross(BACK, (-hz - fz) / (lz - fz));
  if (fz >= hz) cross(FRONT, (fz - hz) / (fz - lz));
  if (fy >= roof) cross(TOP, (fy - roof) / (fy - y));
  if (fy <= bottom) cross(BOTTOM, (bottom - fy) / (y - fy));
  return face;
}

/** How deep a point at local lx, lz is from a face, given its depth under the top and above the bottom. */
function faceDepth(face: number, top: number, under: number, hx: number, hz: number): number {
  return face === TOP ? top : face === BOTTOM ? under
    : face === LEFT ? hx + lx : face === RIGHT ? hx - lx : face === BACK ? hz + lz : hz - lz;
}

/**
 * Whether p is inside the structure: if so fills `out` with the way out. That is the face it
 * came in by when `from` (where it last was outside) is given, else the nearest; never one in
 * `covered` (a bit mask of faces), which another solid hides.
 */
export function insideStructure(s: Structure, p: Vec3, out: Touch, from?: Vec3, covered = 0): boolean {
  if (isTurned(s)) {
    // Into the box's own axes, check it there as a level box, and turn the way out back.
    const t = turnedBox(s);
    intoBox(t, p, boxP);
    if (from) intoBox(t, from, boxFrom);
    if (s.shape) {
      if (Math.abs(boxP[0]) > t.half[0] + SEAM || Math.abs(boxP[1]) > t.half[1] + SEAM || Math.abs(boxP[2]) > t.half[2] + SEAM) return false;
      const face = shapeWayOut(s.shape, t.half, boxP, from && boxFrom, covered, t.ey[1] > 0.7 ? KERB : 0); // the end of one lying down is no top
      if (face < 0) return false;
      lastFace = face;
      out.depth = way.depth;
      out.surface = s.surface;
      setVec(out.normal, way.normal[0], way.normal[1], way.normal[2]);
    } else if (!insideStructure(t.level, boxP, out, from && boxFrom, covered)) return false;
    const [nx, ny, nz] = out.normal;
    setVec(out.normal,
      nx * t.ex[0] + ny * t.ey[0] + nz * t.ez[0],
      nx * t.ex[1] + ny * t.ey[1] + nz * t.ez[1],
      nx * t.ex[2] + ny * t.ey[2] + nz * t.ez[2]);
    return true;
  }
  const { bottom = -1, heading = 0 } = s;
  const y = p[1];
  if (y >= (s.ridge ?? s.top) || y <= bottom) return false;
  const roof = topAt(s, p[0], p[2]);
  if (!(y < roof)) return false; // outside the footprint (NaN) or above the roof
  const hx = s.width / 2, hz = s.length / 2;
  const cos = Math.cos(heading), sin = Math.sin(heading);
  out.surface = s.surface;
  // How deep under the roof, along its normal: the slope k (topAt's) tilts it away from the ridge.
  const k = s.ridge === undefined ? 0 : over.slope;
  const tilt = Math.sqrt(1 + k * k);
  const top = (roof - y) / tilt;
  const under = y - bottom;
  // The way it came in, else the nearest; a kerb or a top just touched is the top, unless it
  // came in from below.
  let face = from ? entryFace(s, from, y, roof, bottom) : -1;
  if (top <= KERB && face !== BOTTOM && !(covered & (1 << TOP))) face = TOP;
  if (face >= 0 && covered & (1 << face)) face = -1;
  if (face < 0) {
    for (let f = TOP, least = Infinity; f <= FRONT; f++) {
      const d = faceDepth(f, top, under, hx, hz);
      if (!(covered & (1 << f)) && d < least) { least = d; face = f; }
    }
  }
  lastFace = face;
  out.depth = faceDepth(face, top, under, hx, hz);
  // Local x in world axes is (cos, 0, -sin), local z (sin, 0, cos).
  if (face === TOP) {
    const across = -k / tilt;
    if (k === 0) setVec(out.normal, 0, 1, 0);
    else setVec(out.normal, across * cos, 1 / tilt, -across * sin);
  } else if (face === BOTTOM) setVec(out.normal, 0, -1, 0);
  else if (face === LEFT) setVec(out.normal, -cos, 0, sin);
  else if (face === RIGHT) setVec(out.normal, cos, 0, -sin);
  else if (face === BACK) setVec(out.normal, -sin, 0, -cos);
  else setVec(out.normal, sin, 0, cos);
  return true;
}

/** Structures over one cell, and the space each fills, 6 numbers: from and to along x, z and y. */
interface Cell { list: Structure[]; space: number[] }
const NO_CELL: Cell = { list: [], space: [] };

/** The space round a structure: from and to along x, z and y. */
function spaceOf(s: Structure): number[] {
  let x: number, z: number, low = s.bottom ?? -1, high = Math.max(s.top, s.ridge ?? s.top);
  if (isTurned(s)) {
    const { ex, ey, ez, half, c } = turnedBox(s);
    const reach = (k: number) => Math.abs(ex[k]) * half[0] + Math.abs(ey[k]) * half[1] + Math.abs(ez[k]) * half[2];
    x = reach(0);
    z = reach(2);
    low = c[1] - reach(1);
    high = c[1] + reach(1);
  } else {
    const cos = Math.abs(Math.cos(s.heading ?? 0)), sin = Math.abs(Math.sin(s.heading ?? 0));
    x = (s.width * cos + s.length * sin) / 2;
    z = (s.width * sin + s.length * cos) / 2;
  }
  return [s.x - x, s.x + x, s.z - z, s.z + z, low, high];
}

/** Whether a point is in the space round the nth structure of a cell: most are ruled out here, by a comparison or two. */
const inSpace = ({ space }: Cell, n: number, p: Vec3) => {
  const i = n * 6;
  return p[0] >= space[i] && p[0] <= space[i + 1] && p[2] >= space[i + 2] && p[2] <= space[i + 3] && p[1] >= space[i + 4] && p[1] <= space[i + 5];
};

/**
 * Structures by the ground they stand on, in square cells: a point only looks at those in
 * its cell, so a town of thousands of buildings costs a few checks a contact. A place is looked up
 * as a whole point, not as x and z: V8 boxes a fraction passed to a call it does not inline.
 */
function structureGrid(structures: readonly Structure[], cell = 32) {
  const cells = new Cells<Cell>();
  addTo(cells, structures, cell);
  return (p: Vec3): Cell => cells.get(Math.floor(p[0] / cell), Math.floor(p[2] / cell)) ?? NO_CELL;
}

function addTo(cells: Cells<Cell>, structures: readonly Structure[], cell: number) {
  for (const s of structures) {
    const space = spaceOf(s);
    for (let iz = Math.floor(space[2] / cell); iz <= Math.floor(space[3] / cell); iz++) {
      for (let ix = Math.floor(space[0] / cell); ix <= Math.floor(space[1] / cell); ix++) {
        let at = cells.get(ix, iz);
        if (!at) cells.set(ix, iz, at = { list: [], space: [] });
        at.list.push(s);
        at.space.push(...space);
      }
    }
  }
}

/** What stands on the streamed world's tiles, near a place. Only what came or went since the last look is laid out: there are thousands of buildings. */
function streamedGrid(cell = 32) {
  const cells = new Cells<Cell>(), laid = new Map<string, readonly Structure[]>();
  let seen = -1;
  const drop = (gone: ReadonlySet<Structure>, from: Iterable<Structure>) => {
    const touched = new Cells<true>(), order: [number, number][] = [];
    for (const s of from) {
      const space = spaceOf(s);
      for (let iz = Math.floor(space[2] / cell); iz <= Math.floor(space[3] / cell); iz++) for (let ix = Math.floor(space[0] / cell); ix <= Math.floor(space[1] / cell); ix++) {
        if (!touched.get(ix, iz)) { touched.set(ix, iz, true); order.push([ix, iz]); }
      }
    }
    for (const [ix, iz] of order) {
      const at = cells.get(ix, iz)!, list = at.list.filter((s) => !gone.has(s));
      if (list.length) cells.set(ix, iz, { list, space: list.flatMap(spaceOf) });
      else cells.delete(ix, iz);
    }
  };
  return (world: WorldGround | undefined, p: Vec3): Cell => {
    if (!world) return NO_CELL;
    if (world.solidsVersion !== seen) {
      seen = world.solidsVersion;
      for (const [name, list] of laid) if (world.solids.get(name) !== list) { drop(new Set(list), list); laid.delete(name); }
      for (const [name, list] of world.solids) if (!laid.has(name)) { addTo(cells, list, cell); laid.set(name, list); }
    }
    return cells.get(Math.floor(p[0] / cell), Math.floor(p[2] / cell)) ?? NO_CELL;
  };
}

/**
 * A gap no higher than this (m) between the ground and a solid's underside is filled: a drone's arm
 * got in under a tyre wall that stood 8 cm over the grass, and it stayed wedged there, pressed down
 * by the underside and held by the side.
 */
const SLOT = 0.12;

const straight = (s: SolidShape) => !s.ball && s.along === 1 && [0, 1].every((i) => s.ends[0].at[i] === s.ends[1].at[i] && s.ends[0].half[i] === s.ends[1].half[i]);

/** The structure, down to the ground where only a slot is open under all of it. Only boxes and straight posts that stand upright. */
function grounded(s: Structure, height: (x: number, z: number) => number): Structure {
  const { bottom = -1, heading = 0 } = s;
  if (s.pitch || s.roll || (s.shape && !straight(s.shape))) return s;
  const cos = Math.cos(heading), sin = Math.sin(heading);
  let low = Infinity;
  for (let i = 0; i < 5; i++) {
    const x = i < 4 ? s.width / 2 * (i & 1 ? 1 : -1) : 0, z = i < 4 ? s.length / 2 * (i & 2 ? 1 : -1) : 0;
    low = Math.min(low, height(s.x + x * cos + z * sin, s.z - x * sin + z * cos));
  }
  return bottom > low - 1 && bottom - low <= SLOT ? { ...s, bottom: low - 1 } : s;
}

const authoredStructures = new WeakMap<MapObjects, readonly Structure[]>();

/** Base scenery and authored objects, using the same collision boxes across flights on a map. */
export function mapStructures(map: FieldMap): readonly Structure[] {
  const own = map.structures.some((s) => s.removed) ? map.structures.filter((s) => !s.removed) : map.structures;
  if (!map.objects) return own;
  let structures = authoredStructures.get(map.objects);
  if (!structures) {
    structures = objectBoxes(map.objects).map(boxStructure);
    authoredStructures.set(map.objects, structures);
  }
  return [...own, ...structures];
}

/** What finds a map's structures and trees round a point. */
interface Grids {
  map: FieldMap;
  near: ReturnType<typeof structureGrid>;
  streamed: ReturnType<typeof streamedGrid>;
  trees: readonly Tree[];
  inTree: ReturnType<typeof treeGrid>;
}
/** The last map's, while the ground under it all is the map's own: the streamed world's gets finer as its tiles come. */
let kept: Grids | undefined;

/** Whether all of these stand on ground that never changes. */
function onOwnGround(map: FieldMap, places: readonly { x: number; z: number; width?: number; length?: number }[]) {
  if (!map.world) return true;
  const reach = map.terrain ? terrainReach(map.terrain) : 0;
  return places.every(({ x, z, width = 0, length = 0 }) => Math.max(Math.abs(x), Math.abs(z)) + (width + length) / 2 < reach);
}

/**
 * Another flight, race or wind on a map makes another world (fieldWorld). Thousands of buildings and up to 200,000 trees sorted
 * again held a frame each time: what is of the same map, and of the same list of trees, is used again.
 */
function gridsOf(map: FieldMap, trees: readonly Tree[]): Grids {
  const same = kept?.map === map ? kept : undefined, height = (x: number, z: number) => heightAt(map, x, z);
  if (same?.trees === trees) return same;
  const structures = same ? [] : mapStructures(map);
  const made: Grids = {
    map, near: same?.near ?? structureGrid(structures.map((s) => grounded(s, height))), streamed: same?.streamed ?? streamedGrid(), trees, inTree: treeGrid(trees, height),
  };
  kept = onOwnGround(map, structures) && onOwnGround(map, trees) ? made : undefined; // never the map before it
  return made;
}

/**
 * A field map's terrain, structures and trees, in still air. trees: the ones that are solid,
 * by default the map's list (the renderer's file trees are given by the app once loaded).
 * solids: more boxes to hit, not drawn by the map and never stood on by heightAt (a race's
 * gates: under a gate's top beam is not a roof).
 */
export function fieldWorld(map: FieldMap, trees: readonly Tree[] = map.trees, solids: readonly Structure[] = []): World {
  const height = (x: number, z: number) => heightAt(map, x, z);
  const open = hollow();
  /** Whether a point is in a tunnel through the world's ground, `ground` high there: `open` tells what it is over instead. */
  const inTunnel = (x: number, y: number, z: number, ground: number) => !!map.world?.bores.length && hollowAt(map.world.bores, x, y, z, ground, open);
  const e = 0.5; // metres either side, for the slope
  const inside = touch();
  const { near, streamed, inTree } = gridsOf(map, trees);
  const nearSolid = structureGrid(solids.map((s) => grounded(s, height)), 16);
  // What the streamed world has standing on its tiles.
  const streamedNear = (p: Vec3) => streamed(map.world, p);
  const exit = vec3(), spot = vec3();
  // A city's own model, once its tiles are loaded: solid as drawn, and the map's boxes there are not.
  const cityAt = () => (map.world?.city?.empty ? undefined : map.world?.city);
  const sea = -(map.origin?.elevation ?? 0);
  /** Whether p is inside a structure or solid other than `not`. */
  const solidAt = (p: Vec3, not: Structure) => {
    const hit = (cell: Cell) => {
      for (let n = 0; n < cell.list.length; n++) if (cell.list[n] !== not && inSpace(cell, n, p) && insideStructure(cell.list[n], p, inside)) return true;
      return false;
    };
    return hit(near(p)) || (solids.length > 0 && hit(nearSolid(p))) || hit(streamedNear(p));
  };
  /** Whether the way up out of a solid ends under the ground, as where a bridge's slab runs into it: the ground is what it touches then. */
  const buried = (p: Vec3, out: Touch) => {
    if (out.normal[1] < 0.7) return false;
    heightUnder(map, p);
    const h = heightFound[0];
    return h > p[1] + out.depth / out.normal[1] && !inTunnel(p[0], p[1], p[2], h);
  };
  return {
    heightAt: (x, z, below = Infinity) => {
      let h = height(x, z);
      if (inTunnel(x, below, z, h)) h = open.road;
      const city = cityAt();
      setVec(spot, x, 0, z);
      for (let k = 0; k < 2; k++) {
        const own = k === 0, { list, space } = own ? near(spot) : streamedNear(spot);
        for (let n = 0; n < list.length; n++) {
          const s = list[n], i = n * 6;
          if (x < space[i] || x > space[i + 1] || z < space[i + 2] || z > space[i + 3]) continue;
          const top = topAt(s, x, z, below);
          if (top > h && top <= below && !(own && city && isBuildingKind(s.kind) && city.replaces(s))) h = top;
        }
      }
      return city ? Math.max(h, city.topAt(x, z, height, sea, below)) : h;
    },
    touchAt: (p, out, from) => {
      // Inside a structure: the way out of the shallowest one. Structures stand on the
      // terrain, so they come first.
      let best: Structure | undefined, least = Infinity;
      const city = cityAt();
      if (city?.wayOut(p, out, height, sea, from) && !buried(p, out)) {
        out.surface = 'concrete';
        out.waterDepth = 0;
        return out;
      }
      for (let k = 0; k < 3; k++) {
        const cell = k === 0 ? near(p) : k === 1 ? (solids.length ? nearSolid(p) : NO_CELL) : streamedNear(p);
        for (let n = 0; n < cell.list.length; n++) {
          if (!inSpace(cell, n, p)) continue;
          const s = cell.list[n];
          if (insideStructure(s, p, inside, from) && inside.depth < least && !(k === 0 && city && isBuildingKind(s.kind) && city.replaces(s))) { least = inside.depth; best = s; }
        }
      }
      if (best) {
        // A way out into another solid (boxes side by side, a gate's post under its beam) is
        // no way out: the next face then, or two of them would push a point to and fro.
        let covered = 0;
        for (let tries = 0; tries < 5; tries++) {
          insideStructure(best, p, out, from, covered);
          const face = lastFace, d = out.depth + COVER;
          setVec(exit, p[0] + out.normal[0] * d, p[1] + out.normal[1] * d, p[2] + out.normal[2] * d);
          if (!solidAt(exit, best)) break;
          covered |= 1 << face;
        }
        out.waterDepth = 0;
        return out;
      }
      if (inTree(p, out)) { out.waterDepth = 0; return out; }
      const x = p[0], z = p[2];
      heightUnder(map, p);
      const h = heightFound[0];
      if (inTunnel(x, p[1], z, h)) {
        const wall = open.depth > 0;
        out.depth = wall ? open.depth : open.road - p[1];
        if (wall) setVec(out.normal, ...open.normal); else setVec(out.normal, 0, 1, 0);
        out.surface = wall ? 'concrete' : 'asphalt';
        out.waterDepth = 0;
        return out;
      }
      if (h < p[1]) { // clear of it: what it is made of matters only to what touches it
        out.depth = h - p[1];
        setVec(out.normal, 0, 1, 0);
        return out;
      }
      const paved = map.world?.surfaceAt(x, z);
      out.waterDepth = paved ? 0 : waterDepth(map, x, z, h);
      out.surface = paved ?? (out.waterDepth > 0 ? 'water' : 'grass');
      if (h <= p[1]) {
        out.depth = h - p[1];
        setVec(out.normal, 0, 1, 0);
        return out;
      }
      const dx = (height(x + e, z) - height(x - e, z)) / (2 * e);
      const dz = (height(x, z + e) - height(x, z - e)) / (2 * e);
      if (dx === 0 && dz === 0) setVec(out.normal, 0, 1, 0);
      else {
        const len = magnitude(dx, 1, dz);
        setVec(out.normal, -dx / len, 1 / len, -dz / len);
      }
      out.depth = (h - p[1]) * out.normal[1]; // vertical depth, measured along the normal
      return out;
    },
    air: () => STILL,
  };
}
