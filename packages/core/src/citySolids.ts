// A city's own buildings (cityModels.ts) as solid things: what is flown into is what is drawn.
// Their models have no floors where they stand on the ground, so a point is inside a building
// when the first of its faces above the point is a roof; under a bridge or an overhang it is an
// underside.
import { covered, type CityBuilding, type CityTile } from './cityModels.ts';
import type { Structure } from './map.ts';
import type { Vec3 } from './math.ts';

/** Side of the cells that faces are looked up in, m. */
const CELL = 16;
/** A cell has the faces this far round it too, m: more than an aircraft moves in a step, so the wall it came through is there. */
const ROUND = 2;
/** Faces nearer to upright than this are walls. */
const LEVEL = 0.05;
/** A point no deeper than this under a roof is on it: world.ts, KERB. */
const KERB = 0.08;
/** How far past a way out to look for another building there, m. */
const PAST = 0.01;
/** A wall's triangles are out of one plane by up to this, m: a point inside may be this far outside the one it is at. */
const BENT = 0.1;
/** Numbers a face takes: its corners in the map's frame (heights from the building's foot), then its way out. */
const SIZE = 12;

interface Rect { x0: number; z0: number; x1: number; z1: number }
interface Placed { b: CityBuilding; x: number; z: number; tile: string }
/** A building's faces over one cell. */
interface Near { at: Placed; faces: Float64Array; /** A bridge's: the faces of every bridge there. */ bridge?: Float64Array }
interface Cell { all: Placed[]; near?: Near[] }
/** The way out of a building: how far, and which way. */
export interface WayOut { depth: number; normal: Vec3 }

const key = (ix: number, iz: number) => (ix + 32768) * 65536 + (iz + 32768);
const cellOf = (v: number) => Math.floor(v / CELL);

export class CitySolids {
  private readonly tiles = new Map<string, Rect & { cover: Uint8Array; cells: ReadonlySet<number> }>();
  private readonly cells = new Map<number, Cell>();
  private readonly stood = new Map<Structure, boolean>();

  get empty() { return this.tiles.size === 0; }

  add(name: string, city: CityTile, r: Rect) {
    for (const _ of this.adding(name, city, r)); // to the end
  }

  /** The same some buildings at a time; stops when the tile is removed meanwhile. */
  *adding(name: string, { cover, buildings }: CityTile, r: Rect): Generator<void, void> {
    this.remove(name);
    const own = new Set<number>(), tile = { ...r, cover, cells: own };
    this.tiles.set(name, tile);
    let work = 0; // cells since the last pause: a long bridge is over thousands
    const place = (b: CityBuilding) => {
      const at: Placed = { b, x: r.x0 + b.u * (r.x1 - r.x0), z: r.z0 + b.v * (r.z1 - r.z0), tile: name };
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < b.points.length; i += 3) {
        x0 = Math.min(x0, b.points[i]);
        x1 = Math.max(x1, b.points[i]);
        z0 = Math.min(z0, b.points[i + 2]);
        z1 = Math.max(z1, b.points[i + 2]);
      }
      for (let iz = cellOf(at.z + z0); iz <= cellOf(at.z + z1); iz++) {
        for (let ix = cellOf(at.x + x0); ix <= cellOf(at.x + x1); ix++) {
          const k = key(ix, iz), cell = this.cells.get(k);
          if (!cell) this.cells.set(k, { all: [at] });
          else {
            cell.all.push(at);
            cell.near = undefined;
          }
          own.add(k);
          work++;
        }
      }
    };
    for (let n = 0; n < buildings.length; n++) {
      place(buildings[n]);
      if (n % 32 < 31 && work < 500) continue;
      work = 0;
      yield;
      if (this.tiles.get(name) !== tile) return;
    }
    this.stood.clear();
  }

  remove(name: string) {
    const tile = this.tiles.get(name);
    if (!tile) return;
    for (const k of tile.cells) {
      const all = this.cells.get(k)!.all.filter((at) => at.tile !== name);
      if (all.length) this.cells.set(k, { all });
      else this.cells.delete(k);
    }
    this.tiles.delete(name);
    this.stood.clear();
  }

  /** Whether the city's own model stands where one of the map's boxes is. */
  replaces(s: Structure): boolean {
    let is = this.stood.get(s);
    if (is === undefined) {
      const tile = [...this.tiles.values()].find((r) => s.x >= r.x0 && s.x < r.x1 && s.z >= r.z0 && s.z < r.z1);
      is = !!tile && standsAt(tile.cover, (s.x - tile.x0) / (tile.x1 - tile.x0), (s.z - tile.z0) / (tile.z1 - tile.z0),
        s.width, s.length, s.heading ?? 0, tile.x1 - tile.x0, tile.z1 - tile.z0);
      this.stood.set(s, is);
    }
    return is;
  }

  /**
   * The highest roof at x, z, of those no higher than `below`; -Infinity: none. ground: the land's
   * height; sea: the sea's, in the map's frame.
   */
  topAt(x: number, z: number, ground: Ground, sea: number, below = Infinity): number {
    let top = -Infinity;
    for (const { at, faces } of this.near(x, z)) {
      const foot = footOf(at, ground, sea);
      for (let f = 0; f < faces.length; f += SIZE) if (faces[f + 10] > LEVEL) {
        const y = heightOn(faces, f, x, z) + foot;
        if (y > top && y <= below) top = y;
      }
    }
    return top;
  }

  /**
   * The way out of the building that p is in; undefined: it is in none. from: where it last was
   * outside: it leaves by the face it came in by.
   */
  wayOut(p: Vec3, out: WayOut, ground: Ground, sea: number, from?: Vec3): boolean {
    let found = false;
    out.depth = Infinity;
    for (const near of this.near(p[0], p[2])) {
      const foot = footOf(near.at, ground, sea);
      const faces = p[1] < foot + near.at.b.tall + KERB ? solidBy(near, p[0], p[1] - foot, p[2]) : undefined;
      if (faces && this.leave(faces, foot, p, out, ground, sea, from)) found = true;
    }
    return found;
  }

  private near(x: number, z: number): readonly Near[] {
    const ix = cellOf(x), iz = cellOf(z), cell = this.cells.get(key(ix, iz));
    if (!cell) return NONE;
    return cell.near ??= joinBridges(cell.all.map((at) => ({ at, faces: facesIn(at, ix * CELL, iz * CELL) })).filter(({ faces }) => faces.length > 0));
  }

  /** The least way out of one building, into out if it is less than what is there. False: at a wall of it, and out already. */
  private leave(faces: Float64Array, foot: number, p: Vec3, out: WayOut, ground: Ground, sea: number, from?: Vec3): boolean {
    const y = p[1] - foot;
    let best = -1, depth = Infinity, last = -1, atWall = false;
    for (let f = 0; f < faces.length; f += SIZE) {
      const nx = faces[f + 9], ny = faces[f + 10], nz = faces[f + 11];
      const deep = nx * (faces[f] - p[0]) + ny * (faces[f + 1] - y) + nz * (faces[f + 2] - p[2]);
      if (deep < 0) {
        atWall ||= deep > -BENT && Math.abs(ny) <= LEVEL && within(faces, f, p[0] + nx * deep, y + ny * deep, p[2] + nz * deep);
        continue;
      }
      // Just under a roof is on it, whatever it came past.
      if (ny > 0.35 && deep <= KERB && within(faces, f, p[0] + nx * deep, y + ny * deep, p[2] + nz * deep)) { best = f; depth = deep; break; }
      if (from) {
        const was = nx * (faces[f] - from[0]) + ny * (faces[f + 1] - (from[1] - foot)) + nz * (faces[f + 2] - from[2]);
        if (was <= 0) {
          const t = was / (was - deep) || 0; // the share of its way at which it came through
          if (t > last && within(faces, f, from[0] + (p[0] - from[0]) * t, from[1] - foot + (p[1] - from[1]) * t, from[2] + (p[2] - from[2]) * t)) {
            last = t;
            best = f;
            depth = deep;
          }
        }
      }
      if (last < 0 && deep < depth && within(faces, f, p[0] + nx * deep, y + ny * deep, p[2] + nz * deep) && !this.solidAt(p, faces, f, deep, ground, sea)) { best = f; depth = deep; }
    }
    // Not up to a roof far above, which would throw an aircraft.
    if (atWall && last < 0 && depth > BENT) return false;
    if (best < 0) {
      // In a corner that leans in, square to no face: straight up.
      let top = -Infinity;
      for (let f = 0; f < faces.length; f += SIZE) if (faces[f + 10] > LEVEL) {
        const roof = heightOn(faces, f, p[0], p[2]);
        if (roof > top) top = roof; // not Math.max: beside it, it is NaN
      }
      if (top - y < out.depth) { out.depth = top - y; out.normal[0] = 0; out.normal[1] = 1; out.normal[2] = 0; }
    } else if (depth < out.depth) {
      out.depth = depth;
      for (let i = 0; i < 3; i++) out.normal[i] = faces[best + 9 + i];
    }
    return true;
  }

  /** Whether the way out of p by a face ends in a building: no way out. */
  private solidAt(p: Vec3, faces: Float64Array, f: number, deep: number, ground: Ground, sea: number): boolean {
    const d = deep + PAST, x = p[0] + faces[f + 9] * d, y = p[1] + faces[f + 10] * d, z = p[2] + faces[f + 11] * d;
    return this.near(x, z).some((near) => {
      const foot = footOf(near.at, ground, sea);
      return y < foot + near.at.b.tall && !!solidBy(near, x, y - foot, z);
    });
  }
}

/**
 * Gives each bridge over a cell the faces of all of them: the files cut a bridge into parts by where
 * each triangle lies (bostonModels.ts, SPAN), so a deck's top can be in one part and its underside in
 * the next. Judged alone, the part with only the top would be solid all the way down to the sea.
 * Every bridge stands on the sea, so their faces share one foot.
 */
function joinBridges(near: Near[]): Near[] {
  const bridges = near.filter(({ at }) => at.b.sea);
  if (bridges.length < 2) return near;
  const bridge = new Float64Array(bridges.reduce((n, { faces }) => n + faces.length, 0));
  let n = 0;
  for (const { faces } of bridges) {
    bridge.set(faces, n);
    n += faces.length;
  }
  return near.map((one) => (one.at.b.sea ? { ...one, bridge } : one));
}

/**
 * The faces that make a point solid, if any: the building's own, or for a deck those of all the
 * bridges there. Under another part's underside it is still solid with walls round it: in a pier
 * that ends in the deck on it. What a bridge has no underside for and no walls round is air: a bar's
 * side that leans out by a hair is over it, or a gap between undersides.
 */
function solidBy({ at, faces, bridge }: Near, x: number, y: number, z: number): Float64Array | undefined {
  if (!inside(faces, x, y, z)) return undefined;
  if (!at.b.sea) return faces;
  const all = bridge ?? faces;
  if (!inside(all, x, y, z)) return walledIn(faces, x, y, z) ? faces : undefined;
  if (closed(all, x, y, z) || walledIn(all, x, y, z)) return all;
  return inside(all, x, y, z, LEANS) && !inGap(all, x, y, z) ? all : undefined;
}

/** A bridge's underside may be this near to upright: the side of a bar that leans out by a hair. */
const LEANS = 1e-3;
/** The undersides of a bridge do not quite meet: a gap of up to about this, m, is no solid, but near the roof over it. */
const GAP = 0.05, NEAR_ROOF = 0.5;

/** Whether a point has more roofs than undersides over it and more undersides than roofs under it: in a solid, whatever else is stuck through that. */
function closed(t: Float64Array, x: number, y: number, z: number): boolean {
  let over = 0, below = 0;
  for (let f = 0; f < t.length; f += SIZE) {
    const above = heightOn(t, f, x, z) - y, up = Math.sign(t[f + 10]);
    if (above > 0) over += up;
    else if (above <= 0) below -= up; // not else: beside a face it is NaN
  }
  return over > 0 && below > 0;
}

/** Whether a point under a bridge's roof is so only in a gap between undersides: air close by on two sides (perhaps past a bit of the next gap). */
function inGap(t: Float64Array, x: number, y: number, z: number): boolean {
  if (!inside(t, x, y + NEAR_ROOF, z, LEANS)) return false;
  const air = (dx: number, dz: number) => !inside(t, x + dx, y, z + dz, LEANS) || !inside(t, x + dx / 2, y, z + dz / 2, LEANS);
  return (air(-GAP, 0) && air(GAP, 0)) || (air(0, -GAP) && air(0, GAP));
}

type Ground = (x: number, z: number) => number;
const NONE: readonly Near[] = [];
/** The four level ways along the axes: which axis (0 x, 2 z) and which way. */
const SIDES = [[0, 1], [0, -1], [2, 1], [2, -1]] as const;
const footOf = ({ b, x, z }: Placed, ground: Ground, sea: number) => (b.sea ? sea : ground(x, z));

/** Whether the city's model has a building of this place and size: a good part of its ground is built on there. */
export function standsAt(cover: Uint8Array, u: number, v: number, width: number, length: number, heading: number, east: number, north: number): boolean {
  const sin = Math.sin(heading), cos = Math.cos(heading);
  let on = 0;
  for (const p of [-0.33, 0, 0.33]) for (const q of [-0.33, 0, 0.33]) {
    const x = p * width, z = q * length;
    if (covered(cover, u + (x * cos + z * sin) / east, v + (z * cos - x * sin) / north)) on++;
  }
  return on >= 3;
}

/** A building's own faces over and round the cell from x0, z0. */
function facesIn({ b, x, z }: Placed, x0: number, z0: number): Float64Array {
  const out: number[] = [], p = b.points;
  for (let i = 0; i < b.own; i++) {
    const c = b.faces[i].corners;
    for (let j = 0; j < c.length; j += 3) {
      const a = 3 * c[j], d = 3 * c[j + 1], e = 3 * c[j + 2];
      const ax = x + p[a], bx = x + p[d], cx = x + p[e], az = z + p[a + 2], bz = z + p[d + 2], cz = z + p[e + 2];
      if (Math.max(ax, bx, cx) < x0 - ROUND || Math.min(ax, bx, cx) > x0 + CELL + ROUND || Math.max(az, bz, cz) < z0 - ROUND || Math.min(az, bz, cz) > z0 + CELL + ROUND) continue;
      const ay = p[a + 1], by = p[d + 1], cy = p[e + 1];
      const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
      const nx = uz * vy - uy * vz, ny = ux * vz - uz * vx, nz = uy * vx - ux * vy, size = Math.hypot(nx, ny, nz);
      if (size < 1e-9) continue;
      out.push(ax, ay, az, bx, by, bz, cx, cy, cz, nx / size, ny / size, nz / size);
    }
  }
  return Float64Array.from(out);
}

/** The height of a face at x, z; NaN beside it. */
function heightOn(t: Float64Array, f: number, x: number, z: number): number {
  const ax = t[f] - x, az = t[f + 2] - z, bx = t[f + 3] - x, bz = t[f + 5] - z, cx = t[f + 6] - x, cz = t[f + 8] - z;
  const a = bx * cz - bz * cx, b = cx * az - cz * ax, c = ax * bz - az * bx, all = a + b + c;
  if (all === 0 || Math.min(a, b, c) * Math.sign(all) < 0 || Math.max(a, b, c) * Math.sign(all) < 0) return NaN;
  return (a * t[f + 1] + b * t[f + 4] + c * t[f + 7]) / all;
}

/** Two level faces nearer than this in height are one sheet, seen from both its sides, m. */
const SHEET = 0.002;

/** Whether the first face above the point is a roof; an underside looks down by at least `down`. Of a sheet's two sides it is the underside, but for one that ends a pier. */
function inside(t: Float64Array, x: number, y: number, z: number, down = LEVEL): boolean {
  let least = Infinity, roof = false, under = Infinity;
  for (let f = 0; f < t.length; f += SIZE) {
    const up = t[f + 10];
    if (up <= LEVEL && up >= -down) continue;
    const above = heightOn(t, f, x, z) - y;
    if (above > 0 && above < least) { least = above; roof = up > 0; }
    if (above > 0 && above < under && up < 0) under = above;
  }
  return roof && (under > least + SHEET || walledIn(t, x, y, z));
}

/** Whether a point has walls round it: looking along x and z, three ways of four end at the back of one. */
function walledIn(t: Float64Array, x: number, y: number, z: number): boolean {
  let backs = 0;
  for (const [axis, way] of SIDES) {
    let least = Infinity, back = false;
    for (let f = 0; f < t.length; f += SIZE) {
      const out = t[f + 9 + axis] * way;
      if (Math.abs(out) <= LEVEL) continue;
      const far = (t[f + 9] * (t[f] - x) + t[f + 10] * (t[f + 1] - y) + t[f + 11] * (t[f + 2] - z)) / out;
      if (far > 0 && far < least && within(t, f, axis ? x : x + far * way, y, axis ? z + far * way : z)) { least = far; back = out > 0; }
    }
    if (back) backs++;
  }
  return backs >= 3;
}

/** Whether a point on a face's plane is on the face: looked at along the axis it faces most. */
function within(t: Float64Array, f: number, x: number, y: number, z: number): boolean {
  const nx = Math.abs(t[f + 9]), ny = Math.abs(t[f + 10]), nz = Math.abs(t[f + 11]);
  const i = nx > ny && nx > nz ? 1 : 0, j = ny > nx && ny > nz ? 2 : nz >= nx && nz >= ny ? 1 : 2;
  const at = [x, y, z], u = at[i], v = at[j];
  const ax = t[f + i] - u, az = t[f + j] - v, bx = t[f + 3 + i] - u, bz = t[f + 3 + j] - v, cx = t[f + 6 + i] - u, cz = t[f + 6 + j] - v;
  const a = bx * cz - bz * cx, b = cx * az - cz * ax, c = ax * bz - az * bx, e = 1e-6;
  return (a >= -e && b >= -e && c >= -e) || (a <= e && b <= e && c <= e);
}
