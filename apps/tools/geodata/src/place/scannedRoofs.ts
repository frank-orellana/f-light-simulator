// Buildings from a laser scan: a grid of roof heights becomes flat pieces of roof with straight
// edges, and the walls between them. For places whose buildings no open model has (Logan's
// terminals, lidarBuildings.ts).
import type { Solid } from './solid.ts';

export interface RoofGrid {
  /** Cells east and north; cell: their side, m. */
  width: number; height: number; cell: number;
  /** Each cell's roof above the ground, m, rows from the south; NaN where there is none. */
  roof: Float32Array;
  /** How high its walls start: 0 at the ground, more under a footbridge. The same all over one piece of roof. */
  under?: Float32Array;
  /** A bridge: its underside is this far under its top everywhere, m. */
  thick?: number;
  /** Which block of the map each cell is in: no piece goes over from one to another. */
  block?: Uint16Array;
  /** How closely it is followed: SHARP, or less so for a shape that is seen from far away. */
  detail?: Detail;
}
export interface Detail {
  /** A cell belongs to a flat piece whose height there it is within, m. */
  fit: number;
  /** Smaller pieces join the one beside them, m². */
  least: number;
  /** Level pieces side by side whose heights are this near are one, m. */
  same: number;
  /** A roof that rises by less than this a metre is level. */
  level: number;
  /** How far an edge may be from the scan's, m. */
  edge: number;
}
const SHARP: Detail = { fit: 0.3, least: 16, same: 0.4, level: 0.02, edge: 0.7 };

/** Walls that start at the ground go on down into it by this, m. */
const FOOT = 1.2;

type XY = [number, number];
/** z = a x + b y + c, by least squares of what is added. */
class Plane {
  n = 0; a = 0; b = 0; c = 0;
  private sx = 0; private sy = 0; private sz = 0; private xx = 0; private xy = 0; private yy = 0; private xz = 0; private yz = 0;
  add(x: number, y: number, z: number) {
    this.n++;
    this.sx += x; this.sy += y; this.sz += z;
    this.xx += x * x; this.xy += x * y; this.yy += y * y; this.xz += x * z; this.yz += y * z;
  }
  /** level: slopes under this are none. */
  fit(level: number) {
    const { n } = this, mx = this.sx / n, my = this.sy / n, mz = this.sz / n;
    const xx = this.xx - n * mx * mx, xy = this.xy - n * mx * my, yy = this.yy - n * my * my, xz = this.xz - n * mx * mz, yz = this.yz - n * my * mz;
    const det = xx * yy - xy * xy;
    if (n >= 12 && det > 1e-3 * xx * yy) { this.a = (xz * yy - yz * xy) / det; this.b = (yz * xx - xz * xy) / det; } else this.a = this.b = 0;
    if (Math.hypot(this.a, this.b) < level || Math.hypot(this.a, this.b) > 2) this.a = this.b = 0;
    this.c = mz - this.a * mx - this.b * my;
  }
  at(x: number, y: number) { return this.a * x + this.b * y + this.c; }
  get level() { return !this.a && !this.b; }
}

/** A road over a bridge climbs less than a roof does: level pieces would make steps of it. */
const levelIn = (g: RoofGrid) => g.thick ? 0 : (g.detail ?? SHARP).level;
/** Whether one piece may not hold both of two cells. */
const partedIn = ({ under, block }: RoofGrid) => (o: number, q: number) => !!((under && under[o] !== under[q]) || (block && block[o] !== block[q]));

/** Each cell's piece of roof (0: none) and each piece's plane, in cells. */
export function flatPieces(g: RoofGrid): { of: Int32Array; planes: Plane[] } {
  const { width: W, height: H, detail: { fit } = SHARP } = g, level = levelIn(g), z = smooth(g), of = new Int32Array(W * H), planes: Plane[] = [new Plane()];
  const parted = partedIn(g);
  // The flattest places first: a piece grown from there has its plane right from the start.
  const rough = new Float32Array(W * H).fill(NaN), seeds: number[] = [];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const o = y * W + x, bend = Math.abs(z[o - 1] + z[o + 1] - 2 * z[o]) + Math.abs(z[o - W] + z[o + W] - 2 * z[o]) + Math.abs(z[o - W - 1] + z[o + W + 1] - 2 * z[o]);
    if (bend < 0.6) { rough[o] = bend; seeds.push(o); }
  }
  seeds.sort((a, b) => rough[a] - rough[b]);
  const grow = (seed: number) => {
    const id = planes.length, plane = new Plane(), queue = [seed];
    planes.push(plane);
    const r = 3, sx = seed % W, sy = Math.floor(seed / W);
    for (let y = Math.max(0, sy - r); y <= Math.min(H - 1, sy + r); y++) for (let x = Math.max(0, sx - r); x <= Math.min(W - 1, sx + r); x++) {
      const o = y * W + x;
      if (!of[o] && Math.abs(z[o] - z[seed]) < 0.8) plane.add(x, y, z[o]);
    }
    plane.fit(level);
    const start = new Plane();
    Object.assign(start, { a: plane.a, b: plane.b, c: plane.c });
    let p = start, next = 40;
    const mine = new Plane();
    of[seed] = id;
    mine.add(sx, sy, z[seed]);
    for (let i = 0; i < queue.length; i++) {
      const o = queue[i], x = o % W, y = Math.floor(o / W);
      for (const [q, u, v] of [[o - 1, x - 1, y], [o + 1, x + 1, y], [o - W, x, y - 1], [o + W, x, y + 1]] as const) {
        if (u < 0 || v < 0 || u >= W || v >= H || of[q] || !(Math.abs(z[q] - p.at(u, v)) < fit) || parted(q, o)) continue;
        of[q] = id;
        mine.add(u, v, z[q]);
        queue.push(q);
      }
      if (mine.n >= next) { mine.fit(level); p = mine; next = mine.n * 1.6; }
    }
    if (mine.n >= 12) mine.fit(level); else mine.c = z[seed];
    planes[id] = mine;
  };
  for (const seed of seeds) if (!of[seed]) grow(seed);
  for (let o = 0; o < z.length; o++) if (!of[o] && z[o] === z[o]) grow(o);
  tidy(g, z, of, planes);
  return { of, planes };
}

/** Holes in a roof up to this large are the scan's (a car on it, a dark window), m². */
const HOLE = 60;
/** Fills small holes with the lowest there is at their rim. */
export function fillHoles({ width: W, height: H, cell, roof }: RoofGrid): Float32Array {
  const out = new Float32Array(roof), seen = new Uint8Array(W * H), most = HOLE / cell / cell;
  for (let first = 0; first < out.length; first++) {
    if (seen[first] || roof[first] === roof[first]) continue;
    const hole = [first], rim: number[] = [];
    let open = false;
    seen[first] = 1;
    for (let i = 0; i < hole.length; i++) {
      const o = hole[i], x = o % W, y = Math.floor(o / W);
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) { open = true; continue; }
      for (const q of [o - 1, o + 1, o - W, o + W]) {
        if (roof[q] === roof[q]) rim.push(roof[q]);
        else if (!seen[q]) { seen[q] = 1; hole.push(q); }
      }
    }
    if (open || hole.length > most || !rim.length) continue;
    const low = rim.sort((a, b) => a - b)[rim.length >> 2];
    for (const o of hole) out[o] = low;
  }
  return out;
}

/** The heights without specks: the middle one of the 9 round each; small holes filled. */
function smooth(g: RoofGrid): Float32Array {
  const { width: W, height: H } = g;
  let from = fillHoles(g);
  const round = [-W - 1, -W, -W + 1, -1, 0, 1, W - 1, W, W + 1], near = new Float32Array(9);
  for (let pass = 0; pass < 3; pass++) {
    const to = new Float32Array(from);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const o = y * W + x;
      let n = 0;
      for (let k = 0; k < 9; k++) {
        const v = from[o + round[k]];
        if (v !== v) continue;
        let at = n++;
        for (; at > 0 && near[at - 1] > v; at--) near[at] = near[at - 1];
        near[at] = v;
      }
      to[o] = n < (from[o] === from[o] ? 4 : 5) ? NaN : near[n >> 1];
    }
    from = to;
  }
  return from;
}

/** Small pieces and those at one height join their neighbours; the edges lose their steps. */
function tidy(g: RoofGrid, z: Float32Array, of: Int32Array, planes: Plane[]) {
  const { width: W, height: H, cell, detail = SHARP } = g, least = detail.least / cell / cell;
  const parted = partedIn(g);
  for (let pass = 0; pass < 6; pass++) {
    const size = new Uint32Array(planes.length), sum = new Float64Array(planes.length), beside = new Map<number, Map<number, [number, number]>>();
    for (let o = 0; o < of.length; o++) { if (of[o]) { size[of[o]]++; sum[of[o]] += z[o]; } }
    const meet = (a: number, b: number, jump: number) => {
      let m = beside.get(a);
      if (!m) beside.set(a, m = new Map());
      const s = m.get(b);
      if (s) { s[0]++; s[1] += jump; } else m.set(b, [1, jump]);
    };
    for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) {
      const o = y * W + x;
      for (const q of [o + 1, o + W]) if (of[o] !== of[q] && of[o] && of[q] && !parted(o, q)) { const jump = Math.abs(z[o] - z[q]); meet(of[o], of[q], jump); meet(of[q], of[o], jump); }
    }
    const to = Int32Array.from(planes, (_, i) => i), root = (i: number) => { while (to[i] !== i) i = to[i]; return i; };
    let joined = 0;
    for (const [i] of [...beside.keys()].map((i) => [i, size[i]] as const).sort((p, q) => p[1] - q[1])) {
      if (root(i) !== i) continue;
      let best = -1, score = -Infinity;
      for (const [j, [n, jump]] of beside.get(i)!) {
        const k = root(j);
        if (k === i) continue;
        const apart = jump / n, level = planes[i].level && planes[k].level && Math.abs(sum[i] / size[i] - sum[k] / size[k]) < detail.same;
        if (size[i] >= least && !level) continue;
        const s = level ? 1000 + n : n / (0.5 + apart);
        if (s > score) { score = s; best = k; }
      }
      if (best < 0) continue;
      to[i] = best;
      sum[best] += sum[i];
      size[best] += size[i];
      joined++;
    }
    for (let o = 0; o < of.length; o++) if (of[o]) of[o] = root(of[o]);
    // Lone small ones go.
    for (let o = 0; o < of.length; o++) if (of[o] && size[of[o]] < least) of[o] = 0;
    for (let turn = 0; turn < 2; turn++) {
      const was = Int32Array.from(of), round = [-W - 1, -W, -W + 1, -1, 1, W - 1, W, W + 1];
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        // What most of the 8 round it are, it is too: 5 of 8 are found among the first 4.
        const o = y * W + x;
        for (let k = 0; k < 4; k++) {
          const v = was[o + round[k]];
          if (v === was[o]) continue;
          let n = 1;
          for (let j = k + 1; j < 8; j++) if (was[o + round[j]] === v) n++;
          if (n >= 5) { of[o] = v; break; }
        }
      }
    }
    if (!joined) break;
  }
  // Again from the cells each has now, without its edges, which mix two heights.
  const again = new Map<number, Plane>(), all = new Map<number, Plane>();
  const put = (m: Map<number, Plane>, i: number, x: number, y: number, h: number) => { let p = m.get(i); if (!p) m.set(i, p = new Plane()); p.add(x, y, h); };
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const o = y * W + x, i = of[o];
    if (!i || z[o] !== z[o]) continue;
    put(all, i, x, y, z[o]);
    if (of[o - 1] === i && of[o + 1] === i && of[o - W] === i && of[o + W] === i && Math.abs(z[o] - planes[i].at(x, y)) < 1) put(again, i, x, y, z[o]);
  }
  for (const [i, p] of all) {
    const inner = again.get(i);
    planes[i] = inner && inner.n >= 12 ? inner : p;
    planes[i].fit(levelIn(g));
  }
}

interface Edge { left: number; right: number; line: XY[] }

/** The lines between pieces, each once, from one place where three meet to the next, straightened. */
export function edgesOf(of: Int32Array, W: number, H: number, cell: number, edge = SHARP.edge): Edge[] {
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : of[y * W + x]);
  const N = W + 1, id = (x: number, y: number) => y * N + x;
  // From a corner of the grid one step east (0), north (1), west (2), south (3): what is left and right of it.
  const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
  const sides = (x: number, y: number, d: number): [number, number] => {
    const ne = at(x, y), nw = at(x - 1, y), sw = at(x - 1, y - 1), se = at(x, y - 1);
    return d === 0 ? [ne, se] : d === 1 ? [nw, ne] : d === 2 ? [sw, nw] : [se, sw];
  };
  const ways = (x: number, y: number) => [0, 1, 2, 3].filter((d) => { const [l, r] = sides(x, y, d); return l !== r; });
  const used = new Set<number>(), raw: Edge[] = [];
  const walk = (x: number, y: number, d: number) => {
    const [left, right] = sides(x, y, d), line: XY[] = [[x, y]], sx = x, sy = y;
    for (;;) {
      used.add(id(x, y) * 4 + d);
      x += DX[d]; y += DY[d];
      used.add(id(x, y) * 4 + (d + 2) % 4);
      line.push([x, y]);
      const out = ways(x, y);
      if (out.length !== 2 || (x === sx && y === sy)) break;
      d = out.find((w) => w !== (d + 2) % 4)!;
    }
    raw.push({ left, right, line });
  };
  const corners: [number, number, number[]][] = [];
  for (let y = 0; y <= H; y++) for (let x = 0; x <= W; x++) {
    const w = ways(x, y);
    if (w.length) corners.push([x, y, w]);
  }
  for (const two of [false, true]) for (const [x, y, w] of corners) if ((w.length === 2) === two) for (const d of w) if (!used.has(id(x, y) * 4 + d)) walk(x, y, d);
  return raw.map((e) => ({ ...e, line: straight(e.line, Math.max(edge / cell, 1.1)) }));
}

/** A line with only the corners it needs, each where the straight parts beside it meet. */
function straight(line: XY[], far: number): XY[] {
  const last = line.length - 1, closed = line[0][0] === line[last][0] && line[0][1] === line[last][1];
  let keep: number[];
  if (closed) {
    let a = 0, b = 0;
    const away = (i: number, j: number) => Math.hypot(line[i][0] - line[j][0], line[i][1] - line[j][1]);
    for (let turn = 0; turn < 2; turn++) { for (let i = 0; i < last; i++) if (away(i, a) > away(b, a)) b = i; [a, b] = [b, a]; }
    line = [...line.slice(a, last), ...line.slice(0, a + 1)];
    b = (b - a + last) % last;
    keep = [...needed(line, 0, b, far), ...needed(line, b, last, far).slice(1)];
  } else keep = needed(line, 0, last, far);
  // Each straight part as the best line through its points (their middles: the steps lie to both sides of it).
  const fits = keep.slice(1).map((to, i) => {
    const mids = line.slice(keep[i], to).map((p, k) => { const q = line[keep[i] + k + 1]; return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; });
    const trim = mids.length > 8 ? 2 : 0, use = mids.slice(trim, mids.length - trim), n = use.length;
    const mx = use.reduce((s, p) => s + p[0], 0) / n, my = use.reduce((s, p) => s + p[1], 0) / n;
    let xx = 0, xy = 0, yy = 0;
    for (const [x, y] of use) { xx += (x - mx) ** 2; xy += (x - mx) * (y - my); yy += (y - my) ** 2; }
    const turn = 0.5 * Math.atan2(2 * xy, xx - yy);
    return { x: mx, y: my, dx: Math.cos(turn), dy: Math.sin(turn), n };
  });
  const on = (f: typeof fits[number], [x, y]: XY): XY => {
    if (f.n < 4) return [x, y];
    const s = (x - f.x) * f.dx + (y - f.y) * f.dy, p: XY = [f.x + s * f.dx, f.y + s * f.dy];
    return Math.hypot(p[0] - x, p[1] - y) < 2 * far ? p : [x, y];
  };
  const join = (f: typeof fits[number], g: typeof fits[number], p: XY): XY => {
    const cross = f.dx * g.dy - f.dy * g.dx;
    if (Math.abs(cross) > 0.2 && f.n >= 4 && g.n >= 4) {
      const s = ((g.x - f.x) * g.dy - (g.y - f.y) * g.dx) / cross, q: XY = [f.x + s * f.dx, f.y + s * f.dy];
      if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 3 * far) return q;
    }
    const a = on(f, p), b = on(g, p);
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  const out = keep.map((i, k): XY => (k && k < keep.length - 1 ? join(fits[k - 1], fits[k], line[i]) : line[i]));
  if (closed) out[0] = out[out.length - 1] = join(fits[fits.length - 1], fits[0], line[0]);
  return out;
}

/** Which points a line needs to stay within `far` of all of them (Douglas and Peucker). */
function needed(line: XY[], from: number, to: number, far: number): number[] {
  const [a, b] = [line[from], line[to]], dx = b[0] - a[0], dy = b[1] - a[1], long = Math.hypot(dx, dy);
  let most = far, at = -1;
  for (let i = from + 1; i < to; i++) {
    const [x, y] = line[i], d = long ? Math.abs((x - a[0]) * dy - (y - a[1]) * dx) / long : Math.hypot(x - a[0], y - a[1]);
    if (d > most) { most = d; at = i; }
  }
  return at < 0 ? [from, to] : [...needed(line, from, at, far), ...needed(line, at, to, far).slice(1)];
}

/** The scan's buildings as one solid: x east, y up, z north, m from the grid's south-west corner. Triangles wound as solid.ts has them. */
export function roofSolid(g: RoofGrid, triangulate: (rings: XY[][]) => [XY, XY, XY][]): Solid {
  const { width: W, height: H, cell, thick } = g, { of, planes } = flatPieces(g), edges = edgesOf(of, W, H, cell, g.detail?.edge);
  const foot = new Float64Array(planes.length);
  if (g.under) for (let o = 0; o < of.length; o++) if (of[o]) foot[of[o]] = Math.max(foot[of[o]], g.under[o]);
  const key = (p: XY) => `${Math.round(p[0] * 50)},${Math.round(p[1] * 50)}`;
  // At a corner, pieces that nearly meet do: at a level one's height, if one is.
  const here = new Map<string, Set<number>>(), heights = new Map<string, number>();
  for (const { left, right, line } of edges) for (const p of line) {
    let s = here.get(key(p));
    if (!s) here.set(key(p), s = new Set());
    for (const i of [left, right]) if (i) s.add(i);
  }
  const own = (i: number, p: XY) => planes[i].at(p[0] - 0.5, p[1] - 0.5);
  const spots = new Map<string, XY>();
  for (const { line } of edges) for (const p of line) spots.set(key(p), p);
  for (const [k, set] of here) {
    const p = spots.get(k)!, order = [...set].map((i) => ({ i, y: own(i, p) })).sort((a, b) => a.y - b.y);
    for (let from = 0; from < order.length;) {
      let to = from + 1;
      while (to < order.length && order[to].y - order[to - 1].y < (thick ? 1.2 : 0.6)) to++;
      const group = order.slice(from, to), level = group.filter(({ i }) => planes[i].level);
      const y = level.length ? 0 : group.reduce((s, h) => s + h.y, 0) / group.length;
      for (const { i, y: is } of group) heights.set(`${i};${k}`, planes[i].level ? is : level.length ? level[0].y : y);
      from = to;
    }
  }
  const heightOf = (i: number, p: XY) => (i ? heights.get(`${i};${key(p)}`) ?? own(i, p) : NaN);

  const points: [number, number, number][] = [], triangles: [number, number, number][] = [];
  const put = (p: XY, y: number) => points.push([p[0] * cell, y, p[1] * cell]) - 1;
  const add = (a: readonly [XY, number], b: readonly [XY, number], c: readonly [XY, number]) => { triangles.push([put(...a), put(...b), put(...c)]); };

  const rings = new Map<number, Edge[]>();
  for (const e of edges) for (const i of [e.left, e.right]) if (i) { const list = rings.get(i); if (list) list.push(e); else rings.set(i, [e]); }
  for (const [i, list] of rings) {
    const base = foot[i];
    for (const t of outlines(i, list, key).flatMap(triangulate)) {
      const up = (t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) - (t[1][1] - t[0][1]) * (t[2][0] - t[0][0]) > 0;
      const [a, b, c] = up ? t : [t[0], t[2], t[1]];
      add([a, heightOf(i, a)], [b, heightOf(i, b)], [c, heightOf(i, c)]);
      if (thick) add([a, heightOf(i, a) - thick], [c, heightOf(i, c) - thick], [b, heightOf(i, b) - thick]);
      else if (base) add([a, base], [c, base], [b, base]);
    }
  }
  for (const { left, right, line } of edges) for (let k = 1; k < line.length; k++) {
    const p = line[k - 1], q = line[k];
    // The wall of one side that stands above the other, over what the other does not hide.
    for (const [high, low, a, b] of [[left, right, p, q], [right, left, q, p]] as const) {
      if (!high) continue;
      const floor = (s: XY) => { const base = thick ? heightOf(high, s) - thick : foot[high] || -FOOT; return low && !foot[low] ? Math.max(base, heightOf(low, s)) : base; };
      const ya = heightOf(high, a), yb = heightOf(high, b), fa = floor(a), fb = floor(b), da = ya - fa, db = yb - fb;
      if (da <= 0.02 && db <= 0.02) continue;
      if (da > 0.02 && db > 0.02) { add([a, fa], [b, fb], [b, yb]); add([a, fa], [b, yb], [a, ya]); continue; }
      const t = da / (da - db); // they cross between
      const m: XY = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], ym = ya + (yb - ya) * t;
      if (da > 0.02) add([a, fa], [m, ym], [a, ya]); else add([m, ym], [b, fb], [b, yb]);
    }
  }
  return { points, triangles };
}

/** A piece's outlines, each with its holes, from the lines round it. */
function outlines(piece: number, edges: Edge[], key: (p: XY) => string): XY[][][] {
  const lines = edges.map((e) => (e.left === piece ? e.line : [...e.line].reverse())), starts = new Map<string, number[]>(), used = new Set<number>(), rings: XY[][] = [];
  lines.forEach((l, i) => { const k = key(l[0]), s = starts.get(k); if (s) s.push(i); else starts.set(k, [i]); });
  for (let i = 0; i < lines.length; i++) {
    if (used.has(i)) continue;
    const ring: XY[] = [], first = key(lines[i][0]);
    for (let at: number | undefined = i; at !== undefined;) {
      used.add(at);
      ring.push(...lines[at].slice(0, -1));
      const end: string = key(lines[at][lines[at].length - 1]);
      at = end === first ? undefined : starts.get(end)?.find((j) => !used.has(j));
    }
    if (ring.length >= 3) rings.push(ring);
  }
  const area = (r: XY[]) => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);
  // The piece is on the left of its lines: round it they go one way, round a hole the other.
  const parts = rings.filter((r) => area(r) > 0).sort((a, b) => area(a) - area(b)).map((r) => [r]);
  for (const hole of rings) if (area(hole) < 0) (parts.find(([r]) => inside(r, hole)) ?? parts[parts.length - 1])?.push(hole);
  return parts;
}

/** Whether most of a ring's corners are in another. */
function inside(ring: XY[], of: XY[]): boolean {
  let n = 0;
  for (const [x, y] of of) {
    let is = false;
    ring.forEach(([a, b], i) => { const [c, d] = ring[(i + 1) % ring.length]; if ((b > y) !== (d > y) && x < a + (c - a) * (y - b) / (d - b)) is = !is; });
    if (is) n++;
  }
  return n > of.length / 2;
}
