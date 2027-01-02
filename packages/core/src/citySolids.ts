// A city's own buildings (cityModels.ts) as solid things: what is flown into is what is drawn.
// Their models have no floors where they stand on the ground, so a point is inside a building
// when the first of its faces above the point is a roof; under a bridge or an overhang it is an
// underside.
import { COVER, covered, type CityBuilding, type CityTile } from './cityModels.ts';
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

/**
 * A building's faces over and round one cell. Most questions are about a line (up through a place, or level past it), and a face
 * far from it has no say, so each has lists of those that may have one, made when first asked for, in the faces' own order.
 */
class Faces {
  /** SIZE numbers a face. */
  readonly t: Float64Array;
  private readonly x0: number; private readonly z0: number;
  private boxes?: Float64Array;
  private squares?: Lists; private stripsX?: Lists; private stripsZ?: Lists;
  /** Round all its roofs, from above, and the highest of them: nothing else is inside. */
  private readonly roofs = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity, high: -Infinity };

  constructor(t: Float64Array, x0: number, z0: number) {
    this.t = t;
    this.x0 = x0 - ROUND;
    this.z0 = z0 - ROUND;
    const { roofs } = this;
    for (let f = 0; f < t.length; f += SIZE) if (t[f + 10] > LEVEL) {
      const hair = flatArea(t, f) < SMALL ? Infinity : HAIR;
      roofs.x0 = Math.min(roofs.x0, Math.min(t[f], t[f + 3], t[f + 6]) - hair);
      roofs.x1 = Math.max(roofs.x1, Math.max(t[f], t[f + 3], t[f + 6]) + hair);
      roofs.z0 = Math.min(roofs.z0, Math.min(t[f + 2], t[f + 5], t[f + 8]) - hair);
      roofs.z1 = Math.max(roofs.z1, Math.max(t[f + 2], t[f + 5], t[f + 8]) + hair);
      roofs.high = Math.max(roofs.high, Math.max(t[f + 1], t[f + 4], t[f + 7]) + hair);
    }
  }
  /** Whether a roof may be over a point. */
  roofed(x: number, y: number, z: number) {
    const { roofs } = this;
    return y <= roofs.high && x >= roofs.x0 && x <= roofs.x1 && z >= roofs.z0 && z <= roofs.z1;
  }
  /** Six numbers a face: from and to along x, y and z, of the places that within() can have on it. */
  get box() { return this.boxes ??= boxesOf(this.t); }
  /** Those that may be over or under a place. */
  upright(x: number, z: number) { take(this.squares ??= this.sorted('squares'), stripOf(x - this.x0) * STRIPS + stripOf(z - this.z0)); }
  /** Those that a line along x (axis 0) or z (2) through a place may meet. */
  along(axis: 0 | 2, x: number, z: number) {
    if (axis === 0) take(this.stripsX ??= this.sorted('x'), stripOf(z - this.z0));
    else take(this.stripsZ ??= this.sorted('z'), stripOf(x - this.x0));
  }

  private sorted(by: 'squares' | 'x' | 'z'): Lists {
    const { t, x0, z0 } = this, n = t.length / SIZE;
    if (n <= FEW) return { of: EACH, starts: undefined, n };
    const lists = Array.from({ length: by === 'squares' ? STRIPS * STRIPS : STRIPS }, (): number[] => []);
    const box = by === 'squares' ? undefined : this.box;
    for (let f = 0; f < t.length; f += SIZE) {
      const b = f / 2;
      if (by === 'x') { if (Math.abs(t[f + 9]) > LEVEL) for (let i = stripOf(box![b + 4] - z0); i <= stripOf(box![b + 5] - z0); i++) lists[i].push(f); }
      else if (by === 'z') { if (Math.abs(t[f + 11]) > LEVEL) for (let i = stripOf(box![b] - x0); i <= stripOf(box![b + 1] - x0); i++) lists[i].push(f); }
      else if (t[f + 10] !== 0) square(t, f, x0, z0, lists);
    }
    const starts = new Int32Array(lists.length + 1), of = new Int32Array(lists.reduce((sum, list) => sum + list.length, 0));
    lists.forEach((list, i) => { of.set(list, starts[i]); starts[i + 1] = starts[i] + list.length; });
    return { of, starts, n };
  }
}
/** Faces by square or strip: those of i are of[starts[i]] to of[starts[i + 1]]; without starts, all n of them each time. */
interface Lists { of: Int32Array; starts: Int32Array | undefined; n: number }
/** Side of the squares and strips, m, and how many of them cover a cell and what is round it. */
const STRIP = 2, STRIPS = (CELL + 2 * ROUND) / STRIP;
/** With no more faces than this, all are looked at. */
const FEW = 16, EACH = Int32Array.from({ length: FEW }, (_, i) => i * SIZE);
const stripOf = (v: number) => Math.min(STRIPS - 1, Math.max(0, Math.floor(v / STRIP)));
/** The list a question goes through: listed[from] to before listed[to]. */
let listed: Int32Array = EACH, from = 0, to = 0;
function take({ of, starts, n }: Lists, i: number) {
  listed = of;
  from = starts ? starts[i] : 0;
  to = starts ? starts[i + 1] : n;
}

/** How far beside a face a place may seem to be on it, by rounding, m. */
const HAIR = 1e-3;
/** Twice a face's area as seen from above, m²; under SMALL it is too thin for HAIR to hold. */
const flatArea = (t: Float64Array, f: number) => Math.abs((t[f + 3] - t[f]) * (t[f + 8] - t[f + 2]) - (t[f + 5] - t[f + 2]) * (t[f + 6] - t[f]));
const SMALL = 1e-6;
/** Puts a face in the squares in which heightOn can give a height. */
function square(t: Float64Array, f: number, x0: number, z0: number, lists: number[][]) {
  const ax = t[f] - x0, az = t[f + 2] - z0, bx = t[f + 3] - x0, bz = t[f + 5] - z0, cx = t[f + 6] - x0, cz = t[f + 8] - z0;
  const ab = Math.hypot(bx - ax, bz - az), bc = Math.hypot(cx - bx, cz - bz), ca = Math.hypot(ax - cx, az - cz), long = Math.max(ab, bc, ca);
  if (flatArea(t, f) >= SMALL) {
    for (let i = stripOf(Math.min(ax, bx, cx) - HAIR); i <= stripOf(Math.max(ax, bx, cx) + HAIR); i++) {
      for (let j = stripOf(Math.min(az, bz, cz) - HAIR); j <= stripOf(Math.max(az, bz, cz) + HAIR); j++) lists[i * STRIPS + j].push(f);
    }
    return;
  }
  // From above it is as good as a line: along that, past its ends too, rounding alone says whether a place is on it.
  const [px, pz, qx, qz] = long === ab ? [ax, az, bx, bz] : long === bc ? [bx, bz, cx, cz] : [cx, cz, ax, az], nx = (qz - pz) / long, nz = (px - qx) / long;
  for (let i = 0; i < STRIPS; i++) for (let j = 0; j < STRIPS; j++) {
    const off = Math.abs(((i + 0.5) * STRIP - px) * nx + ((j + 0.5) * STRIP - pz) * nz), reach = STRIP / 2 * (Math.abs(nx) + Math.abs(nz)) + HAIR;
    if (!(long > HAIR) || off <= reach) lists[i * STRIPS + j].push(f);
  }
}
/** Where within() can have a place on each face: it lets one be beside it by an area of 1e-6, which is far for a tiny face. */
function boxesOf(t: Float64Array): Float64Array {
  const out = new Float64Array(t.length / 2);
  for (let f = 0, b = 0; f < t.length; f += SIZE, b += 6) {
    const ux = t[f + 3] - t[f], uy = t[f + 4] - t[f + 1], uz = t[f + 5] - t[f + 2], vx = t[f + 6] - t[f], vy = t[f + 7] - t[f + 1], vz = t[f + 8] - t[f + 2];
    const area = Math.max(Math.abs(uy * vz - uz * vy), Math.abs(uz * vx - ux * vz), Math.abs(ux * vy - uy * vx));
    let wide = 0;
    for (let k = 0; k < 3; k++) {
      out[b + 2 * k] = Math.min(t[f + k], t[f + 3 + k], t[f + 6 + k]);
      out[b + 2 * k + 1] = Math.max(t[f + k], t[f + 3 + k], t[f + 6 + k]);
      wide = Math.max(wide, out[b + 2 * k + 1] - out[b + 2 * k]);
    }
    const more = area < 3e-5 ? Infinity : wide * 1e-5 / area + 1e-5;
    for (let k = 0; k < 3; k++) { out[b + 2 * k] -= more; out[b + 2 * k + 1] += more; }
  }
  return out;
}

interface Rect { x0: number; z0: number; x1: number; z1: number }
interface Placed { b: CityBuilding; x: number; z: number; tile: string }
/** A building's faces over one cell. */
interface Near { at: Placed; faces: Faces; /** A bridge's: the faces of every bridge there. */ bridge?: Faces }
/** A bridge with its place, and the rectangle it is in. */
export interface PlacedBridge extends Rect { b: CityBuilding; x: number; z: number }
interface Cell { all: Placed[]; near?: Near[] }
/** The way out of a building: how far, and which way. */
export interface WayOut { depth: number; normal: Vec3 }

const key = (ix: number, iz: number) => (ix + 32768) * 65536 + (iz + 32768);
const cellOf = (v: number) => Math.floor(v / CELL);

export class CitySolids {
  private readonly tiles = new Map<string, Rect & { cover: Uint8Array; cells: ReadonlySet<number> }>();
  private readonly cells = new Map<number, Cell>();
  private readonly stood = new Map<Structure, boolean>();
  /** Each tile's bridges, once it is all there. */
  private readonly decks = new Map<string, readonly PlacedBridge[]>();
  /** How often the bridges that are there have become others. */
  changes = 0;

  get empty() { return this.tiles.size === 0; }

  add(name: string, city: CityTile, r: Rect) {
    for (const _ of this.adding(name, city, r)); // to the end
  }

  /** The same some buildings at a time; stops when the tile is removed meanwhile. */
  *adding(name: string, { cover, buildings }: CityTile, r: Rect): Generator<void, void> {
    this.remove(name);
    const bridges: PlacedBridge[] = [], own = new Set<number>(), tile = { ...r, cover, cells: own };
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
      if (b.sea) bridges.push({ b, x: at.x, z: at.z, x0: at.x + x0, x1: at.x + x1, z0: at.z + z0, z1: at.z + z1 });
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
    if (bridges.length) { this.decks.set(name, bridges); this.changes++; }
  }

  /** The bridges that reach into a rectangle. */
  bridgesIn({ x0, z0, x1, z1 }: Rect): PlacedBridge[] {
    const all: PlacedBridge[] = [];
    for (const tile of this.decks.values()) for (const b of tile) if (b.x0 < x1 && b.x1 > x0 && b.z0 < z1 && b.z1 > z0) all.push(b);
    return all;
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
    if (this.decks.delete(name)) this.changes++;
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
      const { t } = faces;
      faces.upright(x, z);
      for (let i = from; i < to; i++) if (t[listed[i] + 10] > LEVEL) {
        const y = heightOn(t, listed[i], x, z) + foot;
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
    const here = this.near(p[0], p[2]);
    for (let i = 0; i < here.length; i++) {
      const near = here[i], foot = footOf(near.at, ground, sea);
      if (!(p[1] < foot + near.at.b.tall + KERB) || !near.faces.roofed(p[0], p[1] - foot, p[2])) continue;
      const faces = solidBy(near, p[0], p[1] - foot, p[2]);
      if (faces && this.leave(faces, foot, p, out, ground, sea, from)) found = true;
    }
    return found;
  }

  private near(x: number, z: number): readonly Near[] {
    const ix = cellOf(x), iz = cellOf(z), cell = this.cells.get(key(ix, iz));
    if (!cell) return NONE;
    return cell.near ??= joinBridges(cell.all.map((at) => ({ at, faces: facesIn(at, ix * CELL, iz * CELL) })).filter(({ faces }) => faces.t.length > 0), ix * CELL, iz * CELL);
  }

  /** The least way out of one building, into out if it is less than what is there. False: at a wall of it, and out already. */
  private leave(solid: Faces, foot: number, p: Vec3, out: WayOut, ground: Ground, sea: number, came?: Vec3): boolean {
    const y = p[1] - foot, { t: faces, box } = solid;
    let best = -1, depth = Infinity, last = -1, atWall = false;
    for (let f = 0; f < faces.length; f += SIZE) {
      const nx = faces[f + 9], ny = faces[f + 10], nz = faces[f + 11];
      const deep = nx * (faces[f] - p[0]) + ny * (faces[f + 1] - y) + nz * (faces[f + 2] - p[2]);
      if (deep < 0) {
        atWall ||= deep > -BENT && Math.abs(ny) <= LEVEL && on(faces, box, f, p[0] + nx * deep, y + ny * deep, p[2] + nz * deep);
        continue;
      }
      // Just under a roof is on it, whatever it came past.
      if (ny > 0.35 && deep <= KERB && on(faces, box, f, p[0] + nx * deep, y + ny * deep, p[2] + nz * deep)) { best = f; depth = deep; break; }
      if (came) {
        const was = nx * (faces[f] - came[0]) + ny * (faces[f + 1] - (came[1] - foot)) + nz * (faces[f + 2] - came[2]);
        if (was <= 0) {
          const share = was / (was - deep) || 0; // of its way, at which it came through
          if (share > last && on(faces, box, f, came[0] + (p[0] - came[0]) * share, came[1] - foot + (p[1] - came[1]) * share, came[2] + (p[2] - came[2]) * share)) {
            last = share;
            best = f;
            depth = deep;
          }
        }
      }
      if (last < 0 && deep < depth && on(faces, box, f, p[0] + nx * deep, y + ny * deep, p[2] + nz * deep) && !this.solidAt(p, faces, f, deep, ground, sea)) { best = f; depth = deep; }
    }
    // Not up to a roof far above, which would throw an aircraft.
    if (atWall && last < 0 && depth > BENT) return false;
    if (best < 0) {
      // In a corner that leans in, square to no face: straight up.
      let top = -Infinity;
      solid.upright(p[0], p[2]);
      for (let i = from; i < to; i++) if (faces[listed[i] + 10] > LEVEL) {
        const roof = heightOn(faces, listed[i], p[0], p[2]);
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
    const there = this.near(x, z);
    for (let i = 0; i < there.length; i++) {
      const near = there[i], foot = footOf(near.at, ground, sea);
      if (y < foot + near.at.b.tall && near.faces.roofed(x, y - foot, z) && solidBy(near, x, y - foot, z)) return true;
    }
    return false;
  }
}

/**
 * Gives each bridge over a cell the faces of all of them: the files cut a bridge into parts by where
 * each triangle lies (bostonModels.ts, SPAN), so a deck's top can be in one part and its underside in
 * the next. Judged alone, the part with only the top would be solid all the way down to the sea.
 * Every bridge stands on the sea, so their faces share one foot.
 */
function joinBridges(near: Near[], x0: number, z0: number): Near[] {
  const bridges = near.filter(({ at }) => at.b.sea);
  if (bridges.length < 2) return near;
  const all = new Float64Array(bridges.reduce((n, { faces }) => n + faces.t.length, 0));
  let n = 0;
  for (const { faces } of bridges) {
    all.set(faces.t, n);
    n += faces.t.length;
  }
  const bridge = new Faces(all, x0, z0);
  return near.map((one) => (one.at.b.sea ? { ...one, bridge } : one));
}

/**
 * The faces that make a point solid, if any: the building's own, or for a deck those of all the
 * bridges there. Under another part's underside it is still solid with walls round it: in a pier
 * that ends in the deck on it. What a bridge has no underside for and no walls round is air: a bar's
 * side that leans out by a hair is over it, or a gap between undersides.
 */
function solidBy({ at, faces, bridge }: Near, x: number, y: number, z: number): Faces | undefined {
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
function closed(faces: Faces, x: number, y: number, z: number): boolean {
  const { t } = faces;
  let over = 0, below = 0;
  faces.upright(x, z);
  for (let i = from; i < to; i++) {
    const above = heightOn(t, listed[i], x, z) - y, up = Math.sign(t[listed[i] + 10]);
    if (above > 0) over += up;
    else if (above <= 0) below -= up; // not else: beside a face it is NaN
  }
  return over > 0 && below > 0;
}

/** Whether a point under a bridge's roof is so only in a gap between undersides: air close by on two sides (perhaps past a bit of the next gap). */
function inGap(t: Faces, x: number, y: number, z: number): boolean {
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

/**
 * A rest of a building is worth a box if it is this wide, m, and this large, m², if the rests are this share of it, and if the building is as
 * high as this, m: of a lower one the map mostly does not know the height, and what a tower leaves bare is its low foot. Held against San
 * Francisco's scan, four fifths of what is then kept is built, and about as high; of all rests half.
 */
const REST_WIDTH = 9, REST_AREA = 400, REST_SHARE = 0.25, REST_LOW = 9, REST_HIGH = 40;
/** One of the map's boxes on its tile: its middle as shares of the tile's sides, its size in m. */
interface MapBox { u: number; v: number; width: number; length: number; heading: number; eave: number; ridge: number }
/**
 * What the city's model leaves bare of one of the map's buildings that it has the other part of (standsAt), as boxes in that one's, the
 * largest first, with flat roofs. For a model made from a scan (isScanned), which may lack a wing: what a city's own model leaves bare is a courtyard.
 */
export function restsOf<B extends MapBox>(cover: Uint8Array, b: B, east: number, north: number): B[] {
  const { u, v, width, length, heading } = b;
  if (Math.min(width, length) < REST_WIDTH || width * length < REST_AREA || b.eave < REST_LOW || b.eave > REST_HIGH) return [];
  const sin = Math.sin(heading), cos = Math.cos(heading), step = north / COVER, W = Math.max(1, Math.round(width / step)), L = Math.max(1, Math.round(length / step)), a = width / W, c = length / L;
  const top = Math.max(b.eave, (b.eave + b.ridge) / 2), open = new Uint8Array(W * L), out: B[] = [];
  for (let j = 0, o = 0; j < L; j++) for (let i = 0; i < W; i++, o++) {
    const x = (i + 0.5) * a - width / 2, z = (j + 0.5) * c - length / 2;
    if (!covered(cover, u + (x * cos + z * sin) / east, v + (z * cos - x * sin) / north)) open[o] = 1;
  }
  for (;;) {
    // The largest rectangle of open cells that is wide enough.
    let best = 0, i0 = 0, i1 = 0, j0 = 0, j1 = 0;
    const high = new Uint16Array(W);
    for (let j = 0; j < L; j++) for (let i = 0; i < W; i++) {
      high[i] = open[j * W + i] ? high[i] + 1 : 0;
      for (let k = i, low = high[i]; k >= 0 && low; low = Math.min(low, high[--k])) {
        const wide = (i - k + 1) * a, long = low * c;
        if (wide * long > best && Math.min(wide, long) >= REST_WIDTH) { best = wide * long; i0 = k; i1 = i + 1; j1 = j + 1; j0 = j1 - low; }
      }
    }
    if (best < REST_AREA) return out.reduce((sum, r) => sum + r.width * r.length, 0) < REST_SHARE * width * length ? [] : out;
    for (let j = j0; j < j1; j++) open.fill(0, j * W + i0, j * W + i1);
    const x = (i0 + i1) / 2 * a - width / 2, z = (j0 + j1) / 2 * c - length / 2;
    out.push({ ...b, u: u + (x * cos + z * sin) / east, v: v + (z * cos - x * sin) / north, width: (i1 - i0) * a, length: (j1 - j0) * c, eave: top, ridge: top });
  }
}

/** A building's own faces over and round the cell from x0, z0. */
function facesIn({ b, x, z }: Placed, x0: number, z0: number): Faces {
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
  return new Faces(Float64Array.from(out), x0, z0);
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
function inside(faces: Faces, x: number, y: number, z: number, down = LEVEL): boolean {
  if (!faces.roofed(x, y, z)) return false;
  const { t } = faces;
  let least = Infinity, roof = false, under = Infinity;
  faces.upright(x, z);
  for (let i = from; i < to; i++) {
    const f = listed[i], up = t[f + 10];
    if (up <= LEVEL && up >= -down) continue;
    const above = heightOn(t, f, x, z) - y;
    if (above > 0 && above < least) { least = above; roof = up > 0; }
    if (above > 0 && above < under && up < 0) under = above;
  }
  return roof && (under > least + SHEET || walledIn(faces, x, y, z));
}

/** Whether a point has walls round it: looking along x and z, three ways of four end at the back of one. */
function walledIn(faces: Faces, x: number, y: number, z: number): boolean {
  const { t, box } = faces;
  let backs = 0;
  for (const [axis, way] of SIDES) {
    let least = Infinity, back = false;
    faces.along(axis, x, z);
    for (let i = from; i < to; i++) {
      const f = listed[i], out = t[f + 9 + axis] * way;
      if (Math.abs(out) <= LEVEL || y < box[f / 2 + 2] || y > box[f / 2 + 3]) continue;
      const far = (t[f + 9] * (t[f] - x) + t[f + 10] * (t[f + 1] - y) + t[f + 11] * (t[f + 2] - z)) / out;
      if (far > 0 && far < least && within(t, f, axis ? x : x + far * way, y, axis ? z + far * way : z)) { least = far; back = out > 0; }
    }
    if (back) backs++;
  }
  return backs >= 3;
}

/** As within; most points are ruled out by the face's box. */
function on(t: Float64Array, box: Float64Array, f: number, x: number, y: number, z: number): boolean {
  const b = f / 2;
  return x >= box[b] && x <= box[b + 1] && y >= box[b + 2] && y <= box[b + 3] && z >= box[b + 4] && z <= box[b + 5] && within(t, f, x, y, z);
}
/** Whether a point on a face's plane is on the face: looked at along the axis it faces most. */
function within(t: Float64Array, f: number, x: number, y: number, z: number): boolean {
  const nx = Math.abs(t[f + 9]), ny = Math.abs(t[f + 10]), nz = Math.abs(t[f + 11]);
  const i = nx > ny && nx > nz ? 1 : 0, j = ny > nx && ny > nz ? 2 : nz >= nx && nz >= ny ? 1 : 2;
  const u = i === 0 ? x : y, v = j === 1 ? y : z;
  const ax = t[f + i] - u, az = t[f + j] - v, bx = t[f + 3 + i] - u, bz = t[f + 3 + j] - v, cx = t[f + 6 + i] - u, cz = t[f + 6 + j] - v;
  const a = bx * cz - bz * cx, b = cx * az - cz * ax, c = ax * bz - az * bx, e = 1e-6;
  return (a >= -e && b >= -e && c >= -e) || (a <= e && b <= e && c <= e);
}
