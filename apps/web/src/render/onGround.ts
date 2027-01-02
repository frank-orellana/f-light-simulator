// What is painted on the ground (streets, taxiways, aprons), laid on the ground's own triangles as they are drawn and cut
// along their edges. Between its corners a large flat triangle sinks into the ground or floats over it, and the height
// looked up at a place (core heightAt) is not quite the drawn one: either way the ground shows through what lies just
// above it. No Babylon here: tested by itself (test/onGround.test.ts, test/streetRibbons.test.ts).
import type { Structure } from '@f-light/core/map';
import type { TerrainChunk } from '@f-light/core/terrain';
import type { TileRect } from '@f-light/core/worldTiles';
import { Footing, same, type HeightAt } from './buildQueue.ts';
import { ribbonOf, type Place } from './ribbon.ts';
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

/** What to draw; positions from the place it was laid round, the height as it is. normals: none where not asked for. sides: of a painted line (Shapes), else none. */
export interface OnGround { positions: Float32Array; normals: Float32Array; indices: Uint32Array; sides: Float32Array }

/** Of each triangle: x, y, z and the normal of its three corners, its area from above twice over, the box it lies in, and whether it is on a seam: 1, 0, or -1 until asked. */
const CORNER = 6, AREA = 3 * CORNER, BOX = AREA + 1, SEAM = BOX + 4, TRIANGLE = SEAM + 1;
/** How far outside the rectangle a part may end that still has a side on its edge, m. */
const BESIDE = 0.5;
const AXES = [0, 1] as const;
/** How near a seam what is on it is, m: in 64 bits, but worked out from two parts' 32-bit corners. */
const ON = 0.02;
/** How far the upright edge at a seam goes over the higher side and under the lower, so that no pixel is between them; and how far beside a seam that side's height is asked, m. */
const OVER = 0.0002, UNDER = 0.001, ASIDE = 0.05;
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
  readonly seams: Seams | undefined;

  /** seams: that what is laid closes the steps between the parts. */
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
      at[g + SEAM] = -1;
    }
    return true;
  }

  private column(x: number) { return Math.min(this.side - 1, Math.max(0, Math.floor((x - this.x0) / (this.x1 - this.x0) * this.side))); }
  private row(z: number) { return Math.min(this.side - 1, Math.max(0, Math.floor((z - this.z0) / (this.z1 - this.z0) * this.side))); }

  /** Into cells, some two triangles in each, once all are added. */
  sort() {
    this.seams?.sort();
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
  /** x and z of a place on the lower side of each step it closed, one after the other. */
  private beside: number[] = [];
  private sides = new Float32Array(0);
  /** What `sides` is at a place: for each of its three numbers, how much more a metre along x and along z, and at the place (sx, sz). */
  private readonly slope = new Float64Array(9);
  private sided = false;
  private sx = 0;
  private sz = 0;

  /** shaded: with the ground's normals. */
  constructor(shaded: boolean) { this.shaded = shaded; }

  /** Positions from (x0, z0), lifted lift metres above the ground. */
  begin(x0: number, z0: number, lift: number) {
    this.x0 = x0;
    this.z0 = z0;
    this.lift = lift;
    this.corners = this.used = 0;
    this.beside = [];
    this.sided = false;
  }

  /** The sides (Shapes) of the next triangle's corners, from p, q and r on in the list: what is cut from it gets its own share of them. */
  side(sides: ArrayLike<number>, p: number, q: number, r: number, px: number, pz: number, qx: number, qz: number, rx: number, rz: number) {
    const { slope } = this, ux = qx - px, uz = qz - pz, vx = rx - px, vz = rz - pz, area = ux * vz - uz * vx || Infinity;
    this.sided = true;
    this.sx = px;
    this.sz = pz;
    for (let k = 0; k < 3; k++) {
      const at = sides[p + k], u = sides[q + k] - at, v = sides[r + k] - at;
      slope[3 * k] = (u * vz - v * uz) / area;
      slope[3 * k + 1] = (v * ux - u * vx) / area;
      slope[3 * k + 2] = at;
    }
  }

  private sideAt(corner: number, x: number, z: number) {
    const { sides, slope } = this;
    for (let k = 0; k < 3; k++) sides[3 * corner + k] = slope[3 * k] * (x - this.sx) + slope[3 * k + 1] * (z - this.sz) + slope[3 * k + 2];
  }

  /** Lays p, q, r on the ground, either way round. on: whether it may lie on a triangle, by that one's height at a place where it would. */
  triangle(ground: GroundTriangles, px: number, pz: number, qx: number, qz: number, rx: number, rz: number, on?: (y: number, x: number, z: number) => boolean) {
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
      if (on) {
        let x = 0, z = 0;
        for (let i = 0; i < n; i++) { x += shape[2 * i] / n; z += shape[2 * i + 1] / n; }
        const wb = ((x - ax) * (cz - az) - (z - az) * (cx - ax)) / area, wc = ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / area;
        if (!on(at[g + 1] * (1 - wb - wc) + at[b + 1] * wb + at[c + 1] * wc, x, z)) continue;
      }
      const { corners } = this;
      const positions = this.positions = roomFor(this.positions, 3 * (corners + n));
      const normals = this.normals = this.shaded ? roomFor(this.normals, 3 * (corners + n)) : this.normals;
      const indices = this.indices = roomFor(this.indices, this.used + 3 * (n - 2));
      if (this.sided) {
        this.sides = roomFor(this.sides, 3 * (corners + n));
        for (let i = 0; i < n; i++) this.sideAt(corners + i, shape[2 * i], shape[2 * i + 1]);
      }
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
      if (ground.seams && at[g + SEAM]) this.close(ground.seams, at, g, corners, n, up);
    }
  }

  /** Where the n corners from `first`, laid on the triangle at g, have a side on a seam: an upright edge from there down to the ground beside it. */
  private close(seams: Seams, at: Float64Array, g: number, first: number, n: number, up: boolean) {
    let on = 0;
    for (const axis of AXES) for (const side of AXES) {
      // Of its box: what is beyond its greater side is after the line.
      const line = seams.lineAt(axis, at[g + BOX + 2 * axis + side]);
      if (!line) continue;
      on = 1;
      for (let i = 0; i < n; i++) {
        // Counter-clockwise from above: what is beside it is on the right.
        const j = (i + 1) % n, [p, q] = up ? [i, j] : [j, i], along = 1 - axis;
        if (Math.abs(shape[2 * p + axis] - line.at) > ON || Math.abs(shape[2 * q + axis] - line.at) > ON) continue;
        const s0 = shape[2 * p + along], s1 = shape[2 * q + along], { lift } = this, y0 = this.positions[3 * (first + p) + 1] - lift, y1 = this.positions[3 * (first + q) + 1] - lift;
        if (Math.abs(s1 - s0) < ON || !seams.below(line, side, s0, y0, s1, y1)) continue;
        const { found } = seams, count = found.length / 3, from = this.corners, back = s1 < s0;
        const positions = this.positions = roomFor(this.positions, 3 * (from + 2 * count)), indices = this.indices = roomFor(this.indices, this.used + 6 * count);
        if (this.sided) this.sides = roomFor(this.sides, 3 * (from + 2 * count));
        const normals = this.normals = this.shaded ? roomFor(this.normals, 3 * (from + 2 * count)) : this.normals;
        for (let k = 0; k < count; k++) for (const low of AXES) {
          const o = 3 * (from + 2 * k + low), s = found[3 * k];
          if (this.sided) this.sideAt(from + 2 * k + low, axis ? s : line.at, axis ? line.at : s);
          positions[o] = (axis ? s : line.at) - this.x0;
          positions[o + 1] = found[3 * k + 1 + low] + lift + (low ? -UNDER : OVER);
          positions[o + 2] = (axis ? line.at : s) - this.z0;
          // Lit as the side it goes on from, or it would show as a line of its own.
          if (this.shaded) for (let n = 0, t = (s - s0) / (s1 - s0); n < 3; n++) normals[o + n] = normals[3 * (first + p) + n] * (1 - t) + normals[3 * (first + q) + n] * t;
        }
        // From k to k + 1, the top first; seen from the lower side.
        for (let k = 0, o = from; k + 1 < count; k++, o += 2) {
          if (found[3 * k + 1] <= found[3 * k + 2] && found[3 * k + 4] <= found[3 * k + 5]) continue;
          for (const corner of back ? [o, o + 2, o + 1, o + 1, o + 2, o + 3] : [o, o + 1, o + 2, o + 2, o + 1, o + 3]) indices[this.used++] = corner;
        }
        this.corners += 2 * count;
        const s = (s0 + s1) / 2, off = line.at + (side ? ASIDE : -ASIDE);
        this.beside.push(axis ? s : off, axis ? off : s);
      }
    }
    at[g + SEAM] = on;
  }

  /** A flat piece in the air, lit as level ground: x, y and z of its corners, counter-clockwise as seen. */
  piece(...corners: readonly (readonly [number, number, number])[]) {
    const from = this.corners, n = corners.length, positions = this.positions = roomFor(this.positions, 3 * (from + n));
    const normals = this.normals = roomFor(this.normals, 3 * (from + n)), indices = this.indices = roomFor(this.indices, this.used + 3 * (n - 2));
    corners.forEach(([x, y, z], i) => {
      positions.set([x - this.x0, y + this.lift, z - this.z0], 3 * (from + i));
      normals.set([0, 1, 0], 3 * (from + i));
    });
    for (let i = 2; i < n; i++) { indices.set([from, from + i - 1, from + i], this.used); this.used += 3; }
    this.corners += n;
  }
  /** How many corners there are so far. */
  get size() { return this.corners; }

  /** Gives the normals of the corners from `first` on the length that `of` says for their place (x, z). */
  lengthen(first: number, of: (x: number, z: number) => number) {
    const { normals: n, positions: p } = this;
    for (let i = 3 * first; i < 3 * this.corners; i += 3) {
      const by = of(p[i] + this.x0, p[i + 2] + this.z0) / (Math.hypot(n[i], n[i + 1], n[i + 2]) || 1);
      for (let k = 0; k < 3; k++) n[i + k] *= by;
    }
  }

  /** All of them, in lists of their own. beside: where else the ground's height matters to them, x and z of each place. */
  take(): OnGround & { beside: number[] } {
    const { corners, used, beside } = this;
    return { beside, positions: this.positions.slice(0, 3 * corners), normals: this.normals.slice(0, this.shaded ? 3 * corners : 0), indices: this.indices.slice(0, used), sides: this.sides.slice(0, this.sided ? 3 * corners : 0) };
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
  return { positions: both(a.positions, b.positions), normals: both(a.normals, b.normals), sides: both(a.sides, b.sides), indices: both(a.indices, b.indices.map((i) => i + from)) };
}

/**
 * Flat shapes seen from above, not yet on the ground: x and z of each corner, and three corners a triangle. sides, of painted lines
 * only: of each corner x and z from the line's middle to its right edge there, and how far out it is itself, -1 to 1 (thinLines.ts).
 */
export interface Shapes { corners: number[]; indices: number[]; sides?: number[] }
export const createShapes = (): Shapes => ({ corners: [], indices: [] });
export const createLines = () => ({ ...createShapes(), sides: [] as number[] });

/** Its number. */
export function addCorner({ corners }: Shapes, x: number, z: number): number {
  corners.push(x, z);
  return corners.length / 2 - 1;
}

/** A line as a ribbon halfWidth to each side, each end endExtend longer. */
export function appendRibbon(shapes: Shapes, points: readonly Place[], halfWidth: number, endExtend: number): void {
  if (points.length < 2) return;
  const line = [...points], last = line.length - 1;
  const longer = ([ax, az]: Place, [bx, bz]: Place): Place => { const by = endExtend / Math.hypot(ax - bx, az - bz); return [ax + (ax - bx) * by, az + (az - bz) * by]; };
  if (endExtend > 0) [line[0], line[last]] = [longer(line[0], line[1]), longer(line[last], line[last - 1])];
  for (const { from, to } of ribbonOf(line, halfWidth)) {
    const base = addCorner(shapes, ...from.left);
    for (const [x, z] of [from.right, to.right, to.left]) addCorner(shapes, x, z);
    shapes.indices.push(base, base + 1, base + 3, base + 1, base + 2, base + 3);
    if (shapes.sides) for (const [{ left, right }, first] of [[from, -1], [to, 1]] as const) {
      const x = (right[0] - left[0]) / 2, z = (right[1] - left[1]) / 2;
      shapes.sides.push(x, z, first, x, z, -first);
    }
  }
}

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

/** ms of laying in one step. */
const STEP = 1;

/** Lays the shapes' triangles from the t-th index on, for a ms or so: the index to go on from. */
function layFrom(t: number, { corners: c, indices, sides }: Shapes, ground: GroundTriangles, laid: Laid): number {
  const until = performance.now() + STEP;
  do {
    const p = 2 * indices[t], q = 2 * indices[t + 1], r = 2 * indices[t + 2];
    if (sides) laid.side(sides, 3 * indices[t], 3 * indices[t + 1], 3 * indices[t + 2], c[p], c[p + 1], c[q], c[q + 1], c[r], c[r + 1]);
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
    triangles.sort();
    yield;
  }
  const parts: ReturnType<Laid['take']>[] = [];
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
  for (const { beside } of parts) for (let i = 0; i < beside.length; i += 2) footing.heightAt(beside[i], beside[i + 1]);
  return { parts, footing };
}
