// A landmark's shape for far away (docs/SOURCES.md): of everything it is made of, what its picture from there needs most.
// Its pieces are had coarser and coarser, the picture is drawn from eight sides, and triangle by triangle goes to where the
// picture gains the most, until a triangle more is hardly seen. One limit of error for a whole model made domes into
// tents and walls lean, as a wall's sheet needs centimetres where a roof's needs metres.
import { MeshoptSimplifier } from 'meshoptimizer';
import type { Solid } from './solid.ts';

type Point = Solid['points'][number];
export type Triangle = [Point, Point, Point];
type Colour = readonly [number, number, number];
interface Part<L> { look: L; faces: Triangle[] }

/** The picture: its pixel, m, as from 1 km; from how many sides; how far down it looks, radians. */
const VIEW = { pixel: 0.8, sides: 8, down: 0.2 };
/** A piece is had with these errors, m, and as it came. */
const COARSE = [12, 8, 5.5, 3.8, 2.6, 2.1, 1.8, 1.5, 1.2, 1, 0.8, 0.65, 0.5, 0.4, 0.3, 0];
/** What draws the line against the sky, in at least so many columns of the pictures, is had no coarser than this, m, so a dome stays round. */
const SKYLINE = { columns: 4, error: 0.4 };
/** A pixel of the outline counts as so many of wrong colour, and again for each pixel it is off, up to the most. */
const OUTLINE = { worth: 3, most: 12 };
/** A pixel where something else shows, this much nearer or farther, m, counts as so many of wrong colour, however alike they are: a dome's drum before a roof of its own stone. */
const DEPTH = { off: 3, worth: 0.1 };
/** A triangle has to make so many pixels right, over all sides, once there are the least; there are never more than the most. */
const WORTH = { pixels: 22, least: 140, most: 700 };
/** Openings no wider than this are closed, m: from far a window is as its wall. */
const OPENING = 4;
/** Pieces smaller than this are left out, m², or than this share of a small model. */
const SMALL = { area: 30, share: 0.005 };
/** A corner nearer than this to the line past it is none, m. */
const STRAIGHT = 0.1;
/**
 * A dark pane in a light wall, an arch or a great window, stays if it has this area, m² (from 950 m some 15 pixels), is no
 * wider than this, is this far from its wall's colour, 0..1, and the pictures show as much of it as one side from straight before it. All of a
 * model's or none, as half its windows look like holes: none if there are more than the most, or if less than this share of them stand in
 * rows, or they are less than it of its panes from the least area on. Each is laid as two triangles so far before the wall as that is from far, m, whose own may be so far off the
 * pane. Without them the two rows of arches of a stadium become a plain wall where its far shape takes over. Two triangles make fewer pixels right
 * than WORTH asks, but a row of panes is seen, as scattered pixels are not.
 */
const PANE = { area: 12, least: 2, share: 0.7, wide: 8, contrast: 0.15, most: 200, before: 0.6, off: 4 };
const WELD = 0.005, ROOF = 0.35, SUN = [0.5, 0.7, 0.5];

const cross = ([a, b, c]: Triangle): Point => {
  const u = [0, 1, 2].map((k) => b[k] - a[k]), v = [0, 1, 2].map((k) => c[k] - a[k]);
  return [u[2] * v[1] - u[1] * v[2], u[0] * v[2] - u[2] * v[0], u[1] * v[0] - u[0] * v[1]];
};
/** The way out of a face. */
const wayOf = (p: Triangle): Point => { const n = cross(p), l = Math.hypot(...n) || 1; return [n[0] / l, n[1] / l, n[2] / l]; };

interface Side { sin: number; cos: number; down: number; from: number }
class Camera {
  readonly wide: number;
  readonly high: number;
  readonly size: number;
  readonly sides: Side[];
  private readonly middle: [x: number, z: number];
  private readonly round: number;
  private readonly top: number;
  constructor(faces: readonly Triangle[], sides: { angle: number; down: number }[]) {
    const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
    for (const p of faces) for (const q of p) for (let k = 0; k < 3; k++) { low[k] = Math.min(low[k], q[k]); high[k] = Math.max(high[k], q[k]); }
    const steep = sides.reduce((m, s) => Math.max(m, Math.sin(s.down)), 0);
    this.middle = [(low[0] + high[0]) / 2, (low[2] + high[2]) / 2];
    this.round = Math.hypot(high[0] - low[0], high[2] - low[2]) / 2 + 4;
    this.top = high[1] + this.round * steep + 4;
    this.wide = Math.ceil(2 * this.round / VIEW.pixel);
    this.high = Math.ceil((this.top - Math.min(low[1], 0) + this.round * steep) / VIEW.pixel) + 1;
    this.sides = sides.map(({ angle, down }, i) => ({ sin: Math.sin(angle), cos: Math.cos(angle), down, from: i * this.wide * this.high }));
    this.size = sides.length * this.wide * this.high;
  }
  /** Each pixel that a face covers in the pictures that see its front, and how near it is there. */
  draw(p: Triangle, way: Point, put: (pixel: number, near: number) => void): void {
    const { wide, high, middle, round, top } = this, { pixel } = VIEW;
    for (const { sin, cos, down, from } of this.sides) {
      const level = Math.cos(down), sunk = Math.sin(down);
      if (way[0] * sin * level + way[1] * sunk + way[2] * cos * level <= 0) continue;
      const [a, b, c] = p.map(([px, y, pz]) => {
        const x = px - middle[0], z = pz - middle[1], deep = x * sin + z * cos;
        return [(x * cos - z * sin + round) / pixel - 0.5, (top - y * level + deep * sunk) / pixel - 0.5, y * sunk + deep * level];
      });
      const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      if (Math.abs(det) < 1e-9) continue;
      const j1 = Math.min(high - 1, Math.max(a[1], b[1], c[1])), i0 = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]))), i1 = Math.min(wide - 1, Math.max(a[0], b[0], c[0]));
      for (let j = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]))); j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = i - c[0], y = j - c[1], u = ((b[1] - c[1]) * x + (c[0] - b[0]) * y) / det, v = ((c[1] - a[1]) * x + (a[0] - c[0]) * y) / det;
        if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) put(from + j * wide + i, u * a[2] + v * b[2] + (1 - u - v) * c[2]);
      }
    }
  }
}

/** What a piece is in the pictures: its pixels, how near, and their light colour, three each, 0..1. index: where a pixel is in those. */
interface Print { at: number[]; near: number[]; colour: number[]; index: Map<number, number> }
function printOf(faces: readonly Triangle[], look: { wall: Colour; roof: Colour }, camera: Camera): Print {
  const out: Print = { at: [], near: [], colour: [], index: new Map() };
  for (const p of faces) {
    const n = wayOf(p), light = (0.45 + 0.55 * Math.max(0, n[0] * SUN[0] + n[1] * SUN[1] + n[2] * SUN[2])) / 255, c = Math.abs(n[1]) < ROOF ? look.wall : look.roof;
    camera.draw(p, n, (o, near) => {
      let k = out.index.get(o);
      if (k === undefined) { out.index.set(o, k = out.at.length); out.at.push(o); out.near.push(-Infinity); }
      if (near <= out.near[k]) return;
      out.near[k] = near;
      for (let q = 0; q < 3; q++) out.colour[3 * k + q] = c[q] * light;
    });
  }
  return out;
}

interface Mesh { points: Point[]; corners: number[] }
function meshOf(faces: readonly Triangle[]): Mesh {
  const ids = new Map<string, number>(), points: Point[] = [];
  const corners = faces.flatMap((p) => p.map((q) => {
    const key = q.map((v) => Math.round(v / WELD)).join();
    let id = ids.get(key);
    if (id === undefined) { ids.set(key, id = points.length); points.push(q); }
    return id;
  }));
  return { points, corners };
}
const trianglesOf = ({ points }: Mesh, corners: ArrayLike<number>) => Array.from({ length: corners.length / 3 }, (_, t): Triangle => [points[corners[3 * t]], points[corners[3 * t + 1]], points[corners[3 * t + 2]]]);

/** The pieces that hold together. */
function piecesOf(faces: readonly Triangle[]): Triangle[][] {
  const { points, corners } = meshOf(faces), up = points.map((_, i) => i), out = new Map<number, Triangle[]>();
  const root = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < corners.length; i += 3) for (const k of [1, 2]) up[root(corners[i])] = root(corners[i + k]);
  faces.forEach((p, i) => { const id = root(corners[3 * i]), one = out.get(id); if (one) one.push(p); else out.set(id, [p]); });
  return [...out.values()];
}

/** With its small openings closed, and lines no wider than two of them. */
function closed(faces: readonly Triangle[]): Triangle[] {
  const { points, corners } = meshOf(faces), n = points.length, edges = new Set<number>(), next = new Map<number, number[]>(), out = [...faces];
  for (let i = 0; i < corners.length; i += 3) for (let k = 0; k < 3; k++) edges.add(corners[i + k] * n + corners[i + (k + 1) % 3]);
  for (const e of edges) {
    const a = Math.floor(e / n), b = e % n;
    if (edges.has(b * n + a)) continue;
    const l = next.get(b);
    if (l) l.push(a); else next.set(b, [a]);
  }
  for (const start of next.keys()) while (next.get(start)!.length) {
    const loop = [start];
    let at = next.get(start)!.pop()!;
    while (at !== start && next.get(at)?.length && loop.length < 200) { loop.push(at); at = next.get(at)!.pop()!; }
    if (at !== start || loop.length < 3 || loop.length > 40) continue;
    const ring = loop.map((i) => points[i]), [long, wide] = [0, 1, 2].map((k) => Math.max(...ring.map((q) => q[k])) - Math.min(...ring.map((q) => q[k]))).sort((a, b) => b - a);
    if (wide > OPENING && long > 2 * OPENING) continue;
    for (let i = 1; i + 1 < ring.length; i++) out.push([ring[0], ring[i], ring[i + 1]]);
  }
  return out;
}

/** Each flat side of a piece as what a string around it encloses: a wall without its arches and the steps of its edge. */
function plain(faces: readonly Triangle[]): Triangle[] {
  const flats = new Map<string, Triangle[]>(), out: Triangle[] = [];
  for (const p of faces) {
    const n = wayOf(p), key = [...n.map((v) => Math.round(v * 200)), Math.round((n[0] * p[0][0] + n[1] * p[0][1] + n[2] * p[0][2]) * 2)].join(), some = flats.get(key);
    if (some) some.push(p); else flats.set(key, [p]);
  }
  for (const flat of flats.values()) for (const some of piecesOf(flat)) {
    const n = wayOf(some.reduce((a, b) => (Math.hypot(...cross(a)) > Math.hypot(...cross(b)) ? a : b))), level = Math.hypot(n[0], n[2]) || 1;
    const u: Point = level > 0.01 ? [n[2] / level, 0, -n[0] / level] : [1, 0, 0], v: Point = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    const on = (q: Point, w: Point) => q[0] * w[0] + q[1] * w[1] + q[2] * w[2], flatOf = some.flat().map((q) => ({ q, x: on(q, u), y: on(q, v) })).sort((a, b) => a.x - b.x || a.y - b.y);
    const half = (list: typeof flatOf) => {
      const line: typeof flatOf = [];
      for (const c of list) {
        for (let a = line.at(-2), b = line.at(-1); a && b && (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) <= STRAIGHT * Math.hypot(c.x - a.x, c.y - a.y); a = line.at(-2), b = line.at(-1)) line.pop();
        line.push(c);
      }
      return line.slice(0, -1);
    };
    const ring = [...half(flatOf), ...half([...flatOf].reverse())].map((c) => c.q);
    for (let i = 1; i + 1 < ring.length; i++) { const p: Triangle = [ring[0], ring[i], ring[i + 1]], w = wayOf(p); out.push(on(w, n) > 0 ? p : [p[0], p[2], p[1]]); }
  }
  return out;
}

/** Closed, and without what is not seen from any side, such as the panes behind. */
function outer<L>(parts: readonly Part<L>[]): Part<L>[] {
  const shut = parts.map(({ look, faces }) => ({ look, faces: closed(faces) })), all = shut.flatMap((b) => b.faces);
  const camera = new Camera(all, Array.from({ length: 12 }, (_, i) => [{ angle: i * Math.PI / 6, down: 0.12 }, { angle: i * Math.PI / 6 + 0.2, down: 0.6 }]).flat());
  const near = new Float32Array(camera.size).fill(-Infinity), who = new Int32Array(camera.size).fill(-1), pixels = new Uint32Array(all.length);
  all.forEach((p, i) => camera.draw(p, wayOf(p), (o, z) => { if (z > near[o]) { near[o] = z; who[o] = i; } }));
  for (const i of who) if (i >= 0) pixels[i]++;
  let i = 0;
  return shut.map(({ look, faces }) => ({ look, faces: faces.filter(() => pixels[i++] > 2) }));
}

/** For each pixel, how many it is from the outline's other side, at least 1. */
function fromOutline(inside: Uint8Array, { wide, high, sides }: Camera): Float32Array {
  const out = new Float32Array(inside.length).fill(1), far = new Float32Array(wide * high);
  for (const { from } of sides) for (const side of [0, 1]) {
    for (let i = 0; i < far.length; i++) far[i] = inside[from + i] === side ? Infinity : 0;
    const pass = (way: 1 | -1) => {
      for (let n = 0; n < far.length; n++) {
        const o = way > 0 ? n : far.length - 1 - n, i = o % wide, j = Math.floor(o / wide);
        for (const [x, y] of [[-1, 0], [0, -1], [-1, -1], [1, -1]]) {
          const a = i + x * way, b = j + y * way;
          if (a >= 0 && a < wide && b >= 0 && b < high) far[o] = Math.min(far[o], far[b * wide + a] + (x && y ? Math.SQRT2 : 1));
        }
      }
    };
    pass(1);
    pass(-1);
    for (let i = 0; i < far.length; i++) if (far[i]) out[from + i] = Math.min(OUTLINE.most, far[i]);
  }
  return out;
}

interface Pane<L> { look: L; n: Point; ring: Point[]; area: number }
/** Its panes that show: see PANE. */
function panesOf<L extends { wall: Colour }>(parts: readonly Part<L>[], camera: Camera): Pane<L>[] {
  const near = new Float32Array(camera.size).fill(-Infinity), who = new Int32Array(camera.size).fill(-1), out: Pane<L>[] = [], pieces = parts.flatMap(({ look, faces }) => piecesOf(faces).map((piece) => ({ look, piece })));
  pieces.forEach(({ piece }, i) => { for (const p of piece) camera.draw(p, wayOf(p), (o, z) => { if (z > near[o]) { near[o] = z; who[o] = i; } }); });
  const pixels = new Uint32Array(pieces.length);
  for (const i of who) if (i >= 0) pixels[i]++;
  pieces.forEach(({ look, piece }, i) => {
    const area = piece.reduce((sum, p) => sum + Math.hypot(...cross(p)) / 2, 0), n = wayOf(piece[0]), level = Math.hypot(n[0], n[2]), all = piece.flat(), at = all[0];
    if (area < PANE.least || pixels[i] * VIEW.pixel ** 2 < area || Math.abs(n[1]) > ROOF || all.some((q) => Math.abs((q[0] - at[0]) * n[0] + (q[1] - at[1]) * n[1] + (q[2] - at[2]) * n[2]) > STRAIGHT)) return;
    const u = [n[2] / level, -n[0] / level], along = all.map((q) => q[0] * u[0] + q[2] * u[1]), a = Math.min(...along), b = Math.max(...along), low = Math.min(...all.map((q) => q[1]));
    // As high as its area makes it: an arch's corners are not filled.
    const high = low + area / (b - a) * level, middle = at[0] * n[0] + at[1] * n[1] + at[2] * n[2];
    if (b - a > PANE.wide || piece.some((p) => cross(p).reduce((sum, v, k) => sum + v * n[k], 0) < 0)) return;
    const corner = (x: number, y: number): Point => { const d = (middle - y * n[1]) / level ** 2; return [x * u[0] + d * n[0], y, x * u[1] + d * n[2]]; };
    out.push({ look, n, area, ring: [corner(a, low), corner(b, low), corner(b, high), corner(a, high)] });
  });
  const sum = (some: readonly Pane<L>[]) => some.reduce((all, { area }) => all + area, 0), large = out.filter(({ area }) => area >= PANE.area);
  // One of a row: two more as large and as high stand near it.
  const isLike = (a: Pane<L>, b: Pane<L>) => a !== b && Math.abs(a.area - b.area) < 0.25 * a.area && Math.abs(a.ring[0][1] - b.ring[0][1]) < 0.5 && Math.hypot(a.ring[0][0] - b.ring[0][0], a.ring[0][2] - b.ring[0][2]) < 3 * Math.hypot(a.ring[0][0] - a.ring[1][0], a.ring[0][2] - a.ring[1][2]);
  const rows = large.filter((a) => large.filter((b) => isLike(a, b)).length > 1);
  return large.length > PANE.most || Math.min(sum(large) / sum(out), rows.length / large.length) < PANE.share ? [] : large;
}
/** Those panes on the walls as they are from far. */
function onWalls<L extends { wall: Colour }>(panes: readonly Pane<L>[], walls: readonly Part<L>[]): Part<L>[] {
  const faces = walls.flatMap(({ look, faces }) => faces.map((p) => ({ p, n: wayOf(p), look }))), out = new Map<L, Triangle[]>();
  for (const { look, n, ring } of panes) {
    const middle = [0, 1, 2].map((k) => ring.reduce((sum, q) => sum + q[k] / 4, 0));
    // How far before the pane its wall is, looked for a little in from a corner.
    const wall = ring.map((corner) => {
      const q = corner.map((v, k) => v + 0.1 * (middle[k] - v));
      let most = -Infinity, of: L | undefined;
      for (const { p: [a, b, c], n: w, look: own } of faces) {
        const facing = w[0] * n[0] + w[1] * n[1] + w[2] * n[2];
        if (facing < 0.5) continue;
        const d = ((a[0] - q[0]) * w[0] + (a[1] - q[1]) * w[1] + (a[2] - q[2]) * w[2]) / facing;
        if (d <= most || Math.abs(d) > PANE.off) continue;
        const at: Point = [q[0] + d * n[0], q[1] + d * n[1], q[2] + d * n[2]];
        if ([[a, b], [b, c], [c, a]].every(([e, f]) => cross([e, f, at]).reduce((sum, v, k) => sum + v * w[k], 0) >= -1e-6)) { most = d; of = own; }
      }
      return { most, of };
    });
    if (wall.some(({ of }) => !of || of.wall.reduce((sum, v, k) => sum + Math.abs(v - look.wall[k]), 0) / 765 < PANE.contrast)) continue;
    const [a, b, c, d] = ring.map((q, i) => q.map((v, k) => v + (wall[i].most + PANE.before) * n[k]) as unknown as Point), some = out.get(look) ?? [];
    for (const p of [[a, b, c], [a, c, d]] as Triangle[]) some.push(cross(p).reduce((sum, v, k) => sum + v * n[k], 0) > 0 ? p : [p[0], p[2], p[1]]);
    out.set(look, some);
  }
  return [...out].map(([look, some]) => ({ look, faces: some }));
}

interface Piece<L> { look: L; steps: { faces: Triangle[]; print?: Print }[]; at: number }

/** A model's parts, each of one look, as they are drawn from far away. MeshoptSimplifier has to be ready. */
export function farShape<L extends { wall: Colour; roof: Colour }>(parts: readonly Part<L>[]): Part<L>[] {
  const all = parts.flatMap((b) => b.faces);
  if (!all.length) return [];
  const camera = new Camera(all, Array.from({ length: VIEW.sides }, (_, i) => ({ angle: (i + 0.5) * 2 * Math.PI / VIEW.sides, down: VIEW.down }))), { size, wide, high } = camera;
  // The picture as it should be.
  const want = new Float32Array(3 * size), inside = new Uint8Array(size), nearest = new Float32Array(size).fill(-Infinity), skyline = new Set<number>();
  for (const { look, faces } of parts) {
    const print = printOf(faces, look, camera);
    print.at.forEach((o, k) => {
      if (print.near[k] <= nearest[o]) return;
      nearest[o] = print.near[k];
      inside[o] = 1;
      for (let q = 0; q < 3; q++) want[3 * o + q] = print.colour[3 * k + q];
    });
  }
  for (const { from } of camera.sides) for (let i = 0; i < wide; i++) for (let j = 0; j < high; j++) if (inside[from + j * wide + i]) { skyline.add(from + j * wide + i); break; }
  const off = fromOutline(inside, camera);

  const pieces: Piece<L>[] = [], ready = outer(parts), areaOf = (faces: readonly Triangle[]) => faces.reduce((sum, p) => sum + Math.hypot(...cross(p)) / 2, 0);
  const small = Math.min(SMALL.area, SMALL.share * ready.reduce((sum, b) => sum + areaOf(b.faces), 0));
  for (const { look, faces } of ready) for (const piece of piecesOf(faces)) {
    if (areaOf(piece) < small) continue;
    const mesh = meshOf(piece), corners = new Uint32Array(mesh.corners), points = new Float32Array(mesh.points.flat()), whole = printOf(piece, look, camera), steps: Piece<L>['steps'] = [{ faces: [] }], sides = plain(piece);
    if (sides.length && sides.length < 0.8 * piece.length && sides.length <= WORTH.most) steps.push({ faces: sides });
    const columns = whole.at.filter((o, k) => skyline.has(o) && whole.near[k] >= nearest[o] - 0.05).length;
    let last = 0;
    for (const error of COARSE) {
      if (columns >= SKYLINE.columns && error > SKYLINE.error) continue;
      const some = error ? trianglesOf(mesh, MeshoptSimplifier.simplify(corners, points, 3, 0, error, ['ErrorAbsolute'])[0]) : piece;
      if (some.length > last && some.length <= WORTH.most) { steps.push({ faces: some, print: error ? undefined : whole }); last = some.length; }
    }
    pieces.push({ look, steps, at: 0 });
  }
  const walls = chosen(pieces, camera, { want, inside, off, nearest });
  return [...walls, ...onWalls(panesOf(parts, camera), walls)];
}

/** The pieces, each as fine as its share of the picture is worth. */
function chosen<L extends { wall: Colour; roof: Colour }>(pieces: Piece<L>[], camera: Camera, { want, inside, off, nearest }: { want: Float32Array; inside: Uint8Array; off: Float32Array; nearest: Float32Array }): Part<L>[] {
  const print = (piece: Piece<L>, step: number) => (piece.steps[step].print ??= printOf(piece.steps[step].faces, piece.look, camera));
  /** The pieces drawn at each pixel. */
  const there = new Map<number, Set<number>>();
  /** What is in front at a pixel but for one piece. */
  const front = (o: number, but = -1) => {
    let who = -1, near = -Infinity, of: Print | undefined, k = 0;
    for (const i of there.get(o) ?? []) {
      if (i === but) continue;
      const p = print(pieces[i], pieces[i].at), at = p.index.get(o)!;
      if (p.near[at] > near) { near = p.near[at]; who = i; of = p; k = at; }
    }
    return { who, near, of, k };
  };
  const fronts = new Map<number, ReturnType<typeof front>>();
  const inFront = (o: number) => { let f = fronts.get(o); if (!f) fronts.set(o, f = front(o)); return f; };
  const wrong = (o: number, of: Print | undefined, k: number) => {
    if (!of || !inside[o]) return of || inside[o] ? OUTLINE.worth * off[o] : 0;
    const { colour } = of, a = 3 * k, b = 3 * o;
    return (Math.abs(of.near[k] - nearest[o]) > DEPTH.off ? DEPTH.worth : 0) + (Math.abs(colour[a] - want[b]) + Math.abs(colour[a + 1] - want[b + 1]) + Math.abs(colour[a + 2] - want[b + 2])) / 3;
  };
  const gain = (i: number, step: number) => {
    const old = print(pieces[i], pieces[i].at), next = print(pieces[i], step);
    let sum = 0;
    const change = (o: number) => {
      const now = inFront(o), behind = now.who === i ? front(o, i) : now, k = next.index.get(o);
      sum += wrong(o, now.of, now.k) - (k !== undefined && next.near[k] >= behind.near ? wrong(o, next, k) : wrong(o, behind.of, behind.k));
    };
    for (const o of next.at) change(o);
    for (const o of old.at) if (!next.index.has(o)) change(o);
    return sum;
  };
  const put = (i: number, step: number) => {
    for (const o of print(pieces[i], pieces[i].at).at) { there.get(o)!.delete(i); fronts.delete(o); }
    pieces[i].at = step;
    for (const o of print(pieces[i], step).at) { const some = there.get(o); fronts.delete(o); if (some) some.add(i); else there.set(o, new Set([i])); }
  };
  let count = 0;
  const more = (i: number, step: number) => pieces[i].steps[step].faces.length - pieces[i].steps[pieces[i].at].faces.length;
  const best = (i: number) => {
    let out = { i, step: 0, worth: 0 };
    for (let step = 0; step < pieces[i].steps.length; step++) {
      const n = more(i, step);
      if (step === pieces[i].at || count + n > WORTH.most) continue;
      // With fewer triangles and still nearer to the picture: a coarse piece that was good until what is behind it came.
      const sum = gain(i, step), worth = n > 0 ? sum / n : sum > 1 ? WORTH.pixels + sum : 0;
      if (worth > out.worth) out = { i, step, worth };
    }
    return out;
  };
  const enough = (worth: number) => worth > (count < WORTH.least ? 0 : WORTH.pixels);
  // What a piece is worth mostly falls as others come before it, so it is looked at again when its turn comes; at the end
  // all are, as some rise: a wall under its roof.
  for (let took = true; took;) {
    took = false;
    const queue = pieces.map((_, i) => best(i)).filter((e) => enough(e.worth)).sort((x, y) => x.worth - y.worth);
    for (let first = queue.pop(); first; first = queue.pop()) {
      let now = best(first.i);
      if (!enough(now.worth)) continue;
      if (now.worth >= 0.98 * (queue.at(-1)?.worth ?? 0)) {
        took = true;
        count += more(now.i, now.step);
        put(now.i, now.step);
        now = best(now.i);
        if (!enough(now.worth)) continue;
      }
      const at = queue.findIndex((e) => e.worth > now.worth);
      queue.splice(at < 0 ? queue.length : at, 0, now);
    }
  }
  const out = new Map<L, Triangle[]>();
  for (const { look, steps, at } of pieces) if (at) { const some = out.get(look); if (some) some.push(...steps[at].faces); else out.set(look, [...steps[at].faces]); }
  return [...out].map(([look, faces]) => ({ look, faces }));
}
