// What is painted on the ground (streets, taxiways, aprons), laid on the ground's own triangles as they are drawn and cut
// along their edges. Between its corners a large flat triangle sinks into the ground or floats over it, and the height
// looked up at a place (core heightAt) is not quite the drawn one: either way the ground shows through what lies just
// above it. No Babylon here: tested by itself (test/onGround.test.ts, test/streetRibbons.test.ts).
import type { Structure } from '@f-light/core/map';
import type { TerrainChunk } from '@f-light/core/terrain';
import type { TileRect } from '@f-light/core/worldTiles';
import { Footing, same, type HeightAt } from './buildQueue.ts';
import { Seams } from './seams.ts';

/**
 * How far what is painted on the ground lies over it, m. Only so that near by, where a step of the depth buffer is far less than
 * the rounding of 32-bit corners (0.06 mm), each covers the one before; from some metres on their depth offsets do that (zOffset). No
 * more: a whoop's rings are 1 cm high and stand on the ground itself, and what is painted over them hides them.
 */
export const LIFTS = { street: 0.0005, apron: 0.001, taxiway: 0.0015, line: 0.002 };

/** A part of the ground's mesh, placed at (x, z), and the rectangle it lies in. count: only so many of its indices, the first. */
export interface GroundPart {
  x: number; z: number; positions: ArrayLike<number>; normals: ArrayLike<number>; indices: ArrayLike<number>; count?: number;
  x0: number; z0: number; x1: number; z1: number;
}

/**
 * The top of a runway, taxiway or apron of the map's own, which is drawn as a slab over the ground. It is ground to lay things on
 * too: laid only on the ground under it, they would be hidden by it. top: as TerrainPart.
 */
export function slabTop({ x, z, width, length, top, heading = 0 }: Pick<Structure, 'x' | 'z' | 'width' | 'length' | 'top' | 'heading'>): GroundPart & { top: number } {
  const sin = Math.sin(heading), cos = Math.cos(heading), positions: number[] = [];
  for (const [across, along] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
    const u = across * width, v = along * length;
    positions.push(u * cos + v * sin, top, v * cos - u * sin);
  }
  const wide = (Math.abs(width * cos) + Math.abs(length * sin)) / 2, deep = (Math.abs(length * cos) + Math.abs(width * sin)) / 2;
  return { x, z, positions, normals: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], indices: [0, 1, 2, 0, 2, 3], x0: x - wide, z0: z - deep, x1: x + wide, z1: z + deep, top };
}

/** What to draw; positions from the place it was laid round, the height as it is. normals: none where not asked for. */
export interface OnGround { positions: Float32Array; normals: Float32Array; indices: Uint32Array }

/** Of each triangle: x, y, z and the normal of its three corners, its area from above twice over, and the box it lies in. */
const CORNER = 6, AREA = 3 * CORNER, BOX = AREA + 1, TRIANGLE = BOX + 4;
/** How far outside the rectangle a part may end that still has a side on its edge, m. */
const BESIDE = 0.5;
/** The most cells a side that the triangles are sorted into. */
const CELLS = 64;

/** a, or one at least twice as long with the same in it where a has no room for needed. */
function roomFor<T extends Float64Array | Float32Array | Uint32Array>(a: T, needed: number): T {
  if (needed <= a.length) return a;
  const more = new (a.constructor as new (length: number) => T)(Math.max(needed, 2 * a.length));
  more.set(a);
  return more;
}

/** The ground's triangles in a rectangle, counter-clockwise from above (x right, z up). begin, add each part, sort: its lists are used again by the next. */
export class GroundTriangles {
  /** TRIANGLE numbers each, one after the other. */
  at = new Float64Array(512 * TRIANGLE);
  count = 0;
  private x0 = 0;
  private z0 = 0;
  private x1 = 0;
  private z1 = 0;
  /** Cells a side, and the triangles that reach into each: those from starts[cell] to starts[cell + 1] of `inCells`. */
  private side = 1;
  private readonly starts = new Uint32Array(CELLS * CELLS + 1);
  private inCells = new Uint32Array(1024);
  /** The last search that came past each triangle, which may be in many cells. */
  private seen = new Uint32Array(512);
  private search = 0;
  private near = new Uint32Array(256);
  private readonly seams: Seams | undefined;

  /** seams: that the parts' sides get the same edge, with no step between them. */
  constructor(seams?: Seams) { this.seams = seams; }

  begin(x0: number, z0: number, x1: number, z1: number) {
    this.x0 = x0;
    this.z0 = z0;
    this.x1 = x1;
    this.z1 = z1;
    this.count = 0;
    this.seams?.clear();
  }

  /** Whether the part reaches in, or to the edge, where it has a seam with one that does: another took no time. */
  add(part: GroundPart): boolean {
    if (part.x0 > this.x1 + BESIDE || part.x1 < this.x0 - BESIDE || part.z0 > this.z1 + BESIDE || part.z1 < this.z0 - BESIDE) return false;
    const { x, z, positions: p, normals: n, indices } = part, count = part.count ?? indices.length;
    const left = this.x0 - x, right = this.x1 - x, low = this.z0 - z, high = this.z1 - z;
    for (let t = 0; t < count; t += 3) {
      const a = 3 * indices[t];
      let b = 3 * indices[t + 1], c = 3 * indices[t + 2];
      const ax = p[a], az = p[a + 2], bx = p[b], bz = p[b + 2], cx = p[c], cz = p[c + 2];
      // A skirt's first triangle: a corner of the ground's edge, its foot, the other corner.
      if (ax === bx && az === bz) {
        if (ax !== cx || az !== cz) this.seams?.add(x + ax, p[a + 1], z + az, x + cx, p[c + 1], z + cz);
        continue;
      }
      if ((ax <= left && bx <= left && cx <= left) || (ax >= right && bx >= right && cx >= right)
        || (az <= low && bz <= low && cz <= low) || (az >= high && bz >= high && cz >= high)) continue;
      // Not its skirts, which stand upright.
      if (Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) < 1e-3) continue;
      const g = this.count++ * TRIANGLE, at = this.at = roomFor(this.at, g + TRIANGLE);
      const area = (x + bx - (x + ax)) * (z + cz - (z + az)) - (z + bz - (z + az)) * (x + cx - (x + ax));
      if (area < 0) [b, c] = [c, b];
      for (let corner = 0, k = a, o = g; corner < 3; corner++, k = corner === 1 ? b : c, o += CORNER) {
        at[o] = x + p[k];
        at[o + 1] = p[k + 1];
        at[o + 2] = z + p[k + 2];
        at[o + 3] = n[k];
        at[o + 4] = n[k + 1];
        at[o + 5] = n[k + 2];
      }
      at[g + AREA] = Math.abs(area);
      at[g + BOX] = x + Math.min(ax, bx, cx);
      at[g + BOX + 1] = x + Math.max(ax, bx, cx);
      at[g + BOX + 2] = z + Math.min(az, bz, cz);
      at[g + BOX + 3] = z + Math.max(az, bz, cz);
    }
    return true;
  }

  private column(x: number) { return Math.min(this.side - 1, Math.max(0, Math.floor((x - this.x0) / (this.x1 - this.x0) * this.side))); }
  private row(z: number) { return Math.min(this.side - 1, Math.max(0, Math.floor((z - this.z0) / (this.z1 - this.z0) * this.side))); }

  /** One more, counter-clockwise from above: 18 numbers, as in `at`. */
  private readonly keep = (...corners: readonly (readonly number[])[]) => {
    const g = this.count++ * TRIANGLE, at = this.at = roomFor(this.at, g + TRIANGLE), [a, b, c] = corners;
    corners.forEach((corner, i) => {
      const o = g + i * CORNER;
      at[o] = corner[0];
      at[o + 1] = corner[6];
      at[o + 2] = corner[1];
      for (let k = 3; k < CORNER; k++) at[o + k] = corner[k];
    });
    at[g + AREA] = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    at[g + BOX] = Math.min(a[0], b[0], c[0]);
    at[g + BOX + 1] = Math.max(a[0], b[0], c[0]);
    at[g + BOX + 2] = Math.min(a[1], b[1], c[1]);
    at[g + BOX + 3] = Math.max(a[1], b[1], c[1]);
  };

  /** Where there are seams: triangles along the parts' sides get the same edge there on both sides. Before sort, in steps: on hills it is most of them. */
  *sew(): Generator<void, void> {
    const { seams } = this, whole = this.count;
    if (!seams) return;
    seams.join();
    yield;
    this.count = 0;
    // In place: what is left of them moves down, and the pieces come after all.
    const touching: number[] = [];
    for (let k = 0; k < whole; k++) {
      const { at } = this, g = k * TRIANGLE;
      if (seams.reaches(at[g + BOX], at[g + BOX + 1], at[g + BOX + 2], at[g + BOX + 3])) for (let i = 0; i < AREA; i++) touching.push(at[g + i]);
      else at.copyWithin(this.count++ * TRIANGLE, g, g + TRIANGLE);
    }
    const corner = (i: number): Parameters<Seams['sew']>[0] => {
      const [x, y, z, nx, ny, nz] = touching.slice(i, i + CORNER);
      return [x, z, y, nx, ny, nz, y, -1, -1];
    };
    yield;
    let until = performance.now() + STEP;
    for (let i = 0; i < touching.length; i += AREA) {
      if (performance.now() > until) {
        yield;
        until = performance.now() + STEP;
      }
      seams.sew(corner(i), corner(i + CORNER), corner(i + 2 * CORNER), this.keep);
    }
  }

  /** Into cells, some two triangles in each, once all are added. */
  sort() {
    const { at, count, starts } = this, side = this.side = Math.min(CELLS, Math.max(1, Math.round(Math.sqrt(count / 2))));
    starts.fill(0);
    // How many are in each cell, then where the cell's end is; filled from there back.
    for (let g = BOX; g < count * TRIANGLE; g += TRIANGLE) {
      const i1 = this.column(at[g + 1]), j1 = this.row(at[g + 3]);
      for (let j = this.row(at[g + 2]); j <= j1; j++) for (let i = this.column(at[g]); i <= i1; i++) starts[j * side + i]++;
    }
    for (let cell = 1; cell <= side * side; cell++) starts[cell] += starts[cell - 1];
    const inCells = this.inCells = roomFor(this.inCells, starts[side * side]);
    for (let k = count - 1; k >= 0; k--) {
      const g = k * TRIANGLE + BOX, i1 = this.column(at[g + 1]), j1 = this.row(at[g + 3]);
      for (let j = this.row(at[g + 2]); j <= j1; j++) for (let i = this.column(at[g]); i <= i1; i++) inCells[--starts[j * side + i]] = k;
    }
    this.seen = roomFor(this.seen, count);
    this.near = roomFor(this.near, count);
  }

  /** How many triangles reach into the box: where each starts in `at` is in the list, good until the next search. */
  within(x0: number, z0: number, x1: number, z1: number): { list: Uint32Array; found: number } {
    const { at, side, starts, inCells, seen, near } = this, search = ++this.search;
    const i1 = this.column(x1), j1 = this.row(z1), i0 = this.column(x0);
    let found = 0;
    for (let j = this.row(z0); j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const cell = j * side + i;
      for (let k = starts[cell]; k < starts[cell + 1]; k++) {
        const triangle = inCells[k];
        if (seen[triangle] === search) continue;
        seen[triangle] = search;
        const g = triangle * TRIANGLE;
        if (at[g + BOX + 1] <= x0 || at[g + BOX] >= x1 || at[g + BOX + 3] <= z0 || at[g + BOX + 2] >= z1) continue;
        near[found++] = g;
      }
    }
    return { list: near, found };
  }
}

/** A triangle cut by the three sides of another has six corners at most, x and z each: before a cut, and after it. */
let shape = new Float64Array(16), cut = new Float64Array(16);

/** Cuts the first n corners of shape down to what is on the left of the line from a to b; how many are left, none where fewer than three. */
function keepLeftOf(n: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  let kept = 0, px = shape[2 * n - 2], pz = shape[2 * n - 1], sp = dx * (pz - az) - dz * (px - ax);
  for (let i = 0; i < 2 * n; i += 2) {
    const qx = shape[i], qz = shape[i + 1], sq = dx * (qz - az) - dz * (qx - ax);
    if ((sp < 0) !== (sq < 0)) {
      const t = sp / (sp - sq);
      cut[kept++] = px + (qx - px) * t;
      cut[kept++] = pz + (qz - pz) * t;
    }
    if (sq >= 0) { cut[kept++] = qx; cut[kept++] = qz; }
    px = qx;
    pz = qz;
    sp = sq;
  }
  [shape, cut] = [cut, shape];
  return kept < 6 ? 0 : kept / 2;
}

/** Triangles laid on the ground: begin, then each, then take. Its lists are used again by the next. */
export class Laid {
  private readonly shaded: boolean;
  private positions = new Float32Array(3 * 4096);
  private normals = new Float32Array(0);
  private indices = new Uint32Array(3 * 4096);
  private corners = 0;
  private used = 0;
  private x0 = 0;
  private z0 = 0;
  private lift = 0;

  /** shaded: with the ground's normals. */
  constructor(shaded: boolean) { this.shaded = shaded; }

  /** Positions from (x0, z0), lifted lift metres above the ground. */
  begin(x0: number, z0: number, lift: number) {
    this.x0 = x0;
    this.z0 = z0;
    this.lift = lift;
    this.corners = this.used = 0;
  }

  /** Lays p, q, r on the ground, either way round. */
  triangle(ground: GroundTriangles, px: number, pz: number, qx: number, qz: number, rx: number, rz: number) {
    const { x0, z0, lift } = this, { at } = ground, { list, found } = ground.within(Math.min(px, qx, rx), Math.min(pz, qz, rz), Math.max(px, qx, rx), Math.max(pz, qz, rz));
    // A sharp bend folds some over.
    const up = (qx - px) * (rz - pz) - (qz - pz) * (rx - px) > 0;
    for (let f = 0; f < found; f++) {
      const g = list[f], b = g + CORNER, c = b + CORNER, area = at[g + AREA];
      const ax = at[g], az = at[g + 2], bx = at[b], bz = at[b + 2], cx = at[c], cz = at[c + 2];
      shape[0] = px; shape[1] = pz;
      shape[2] = qx; shape[3] = qz;
      shape[4] = rx; shape[5] = rz;
      let n = keepLeftOf(3, ax, az, bx, bz);
      if (n) n = keepLeftOf(n, bx, bz, cx, cz);
      if (n) n = keepLeftOf(n, cx, cz, ax, az);
      if (!n) continue;
      const { corners } = this;
      const positions = this.positions = roomFor(this.positions, 3 * (corners + n));
      const normals = this.normals = this.shaded ? roomFor(this.normals, 3 * (corners + n)) : this.normals;
      const indices = this.indices = roomFor(this.indices, this.used + 3 * (n - 2));
      for (let i = 0, o = 3 * corners; i < n; i++, o += 3) {
        const x = shape[2 * i], z = shape[2 * i + 1];
        const wb = ((x - ax) * (cz - az) - (z - az) * (cx - ax)) / area, wc = ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / area, wa = 1 - wb - wc;
        positions[o] = x - x0;
        positions[o + 1] = at[g + 1] * wa + at[b + 1] * wb + at[c + 1] * wc + lift;
        positions[o + 2] = z - z0;
        if (this.shaded) for (let k = 0; k < 3; k++) normals[o + k] = at[g + 3 + k] * wa + at[b + 3 + k] * wb + at[c + 3 + k] * wc;
      }
      // Counter-clockwise from above (x right, z up), Babylon's front.
      for (let i = 2; i < n; i++) {
        indices[this.used++] = corners;
        indices[this.used++] = corners + (up ? i - 1 : i);
        indices[this.used++] = corners + (up ? i : i - 1);
      }
      this.corners += n;
    }
  }

  /** All of them, in lists of their own. */
  take(): OnGround {
    const { corners, used } = this;
    return { positions: this.positions.slice(0, 3 * corners), normals: this.normals.slice(0, this.shaded ? 3 * corners : 0), indices: this.indices.slice(0, used) };
  }
}

/** Two laid round the same place as one. */
export function joined(a: OnGround, b: OnGround): OnGround {
  const both = <T extends Float32Array | Uint32Array>(p: T, q: T): T => {
    const all = new (p.constructor as new (length: number) => T)(p.length + q.length);
    all.set(p);
    all.set(q, p.length);
    return all;
  };
  const from = a.positions.length / 3;
  return { positions: both(a.positions, b.positions), normals: both(a.normals, b.normals), indices: both(a.indices, b.indices.map((i) => i + from)) };
}

/** Flat shapes seen from above, not yet on the ground: x and z of each corner, and three corners a triangle. */
export interface Shapes { corners: number[]; indices: number[] }
export const createShapes = (): Shapes => ({ corners: [], indices: [] });

/** The box round shapes. */
function boxOf(all: readonly Shapes[]): TileRect {
  const box = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
  for (const { corners } of all) for (let i = 0; i < corners.length; i += 2) {
    box.x0 = Math.min(box.x0, corners[i]);
    box.x1 = Math.max(box.x1, corners[i]);
    box.z0 = Math.min(box.z0, corners[i + 1]);
    box.z1 = Math.max(box.z1, corners[i + 1]);
  }
  return box;
}

/** ms of laying, or of sewing, in one step. */
const STEP = 1;

/** Lays the shapes' triangles from the t-th index on, for a ms or so: the index to go on from. */
function layFrom(t: number, { corners: c, indices }: Shapes, ground: GroundTriangles, laid: Laid): number {
  const until = performance.now() + STEP;
  do {
    const p = 2 * indices[t], q = 2 * indices[t + 1], r = 2 * indices[t + 2];
    laid.triangle(ground, c[p], c[p + 1], c[q], c[q + 1], c[r], c[r + 1]);
    t += 3;
  } while (t < indices.length && performance.now() < until);
  return t;
}

/** The ground now, which other tiles may stream into: its tiles there, the parts drawn in a box, and its height. */
export interface GroundNow { tiles(): readonly TerrainChunk[]; partsIn(box: TileRect): readonly GroundPart[]; heightAt: HeightAt }

/** One in so many of the laid corners is looked at again when the ground's tiles change. */
const FOOT = 16;

/**
 * Lays each layer of shapes so many metres above the ground, positions from (x0, z0), in steps of a job (BuildQueue): what to
 * draw of each, and the footing to ask when to do it again. Nothing where the ground's tiles changed meanwhile: do it again.
 * triangles and laid may be those of a job that ended half way: each is begun anew here.
 */
export function* layShapes(
  layers: readonly { shapes: Shapes; lift: number }[], x0: number, z0: number, ground: GroundNow, triangles: GroundTriangles, laid: Laid,
): Generator<void, { parts: OnGround[]; footing: Footing } | undefined> {
  const tiles = ground.tiles(), box = boxOf(layers.map(({ shapes }) => shapes));
  if (box.x0 < box.x1) {
    triangles.begin(box.x0, box.z0, box.x1, box.z1);
    const wide = { x0: box.x0 - BESIDE, z0: box.z0 - BESIDE, x1: box.x1 + BESIDE, z1: box.z1 + BESIDE };
    for (const part of ground.partsIn(wide)) if (triangles.add(part)) yield;
    yield* triangles.sew();
    triangles.sort();
    yield;
  }
  const parts: OnGround[] = [];
  for (const { shapes, lift } of layers) {
    laid.begin(x0, z0, lift);
    for (let t = 0; t < shapes.indices.length;) {
      t = layFrom(t, shapes, triangles, laid);
      yield;
    }
    parts.push(laid.take());
  }
  if (!same(tiles, ground.tiles())) return undefined;
  // The height looked up, not the drawn one laid on, as it is compared with the one looked up then.
  const footing = new Footing(tiles, ground.heightAt, Math.ceil(parts.reduce((sum, { positions }) => sum + positions.length / 3, 0) / FOOT) + 64);
  for (const { positions: p } of parts) for (let i = 0; i < p.length; i += 3 * FOOT) footing.heightAt(x0 + p[i], z0 + p[i + 2]);
  return { parts, footing };
}
