// What of a model shows from outside, by looking out from its faces all round: for outsideMesh.ts, whose models are
// neither closed nor turned out, so that hidden.ts, which counts tops and undersides, says nothing of them.
import type { Solid } from './solid.ts';

type Point = Solid['points'][number];
/** Side of the cells that faces are looked up in, m. */
const CELL = 2;
/** Ways looked, all round from straight up to a little under level: below that is the ground. */
const WAYS = Array.from({ length: 64 }, (_, i): Point => {
  const y = 1 - (i + 0.5) / 64 * 1.25, r = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.399963;
  return [r * Math.cos(a) + 1e-7, y + 1e-7, r * Math.sin(a) + 1e-7];
});
/** The first of them for one that only asks whether there is a way: far apart. */
const ORDER = WAYS.map((_, i) => WAYS[i * 27 % 64]);
/** Looked from this far off a face, m, and not along it. */
const OFF = 0.012, ALONG = 0.08;
/** Places on a face that are looked from, no farther apart than this, m, and at most so many along its side. */
const APART = 2, MOST = 12;
/** The outermost of them are this near to its edges, m: of a step that is a tall box, only that much shows. */
const EDGE = 0.1;
/** A face shows from behind if this share of the ways there is open, against those in front: less is a crack. */
const CRACK = 0.25, BEHIND = 0.04;

export class Sight {
  private readonly t: Float64Array;
  /** The model's own cells: of each column of them where its cells start in `cells`, -1 for an empty one, and of each cell where its faces start in `inside`. */
  private readonly columns: Int32Array;
  private readonly cells: Int32Array;
  private readonly inside: Int32Array;
  private readonly first: Point; private readonly many: Point;
  private readonly low: Point; private readonly high: Point;
  /** For each of ORDER, once asked for: of every face what its crossing with a ray that way needs (hx, hy, hz and a below), and the face that stopped the last one. */
  private readonly along: (Float64Array | undefined)[] = [];
  private readonly last = new Int32Array(WAYS.length).fill(-1);
  /** The ray that asked for a face last: one is in all the cells that it goes through. */
  private readonly asked: Int32Array;
  private ray = 0;

  constructor(faces: readonly (readonly [Point, Point, Point])[]) {
    this.asked = new Int32Array(faces.length);
    const t = this.t = new Float64Array(faces.length * 9), low = [Infinity, 0, Infinity], high = [-Infinity, -Infinity, -Infinity];
    const first = [0, 0, 0], last = [-1, -1, -1], at: number[] = [], of: number[] = [];
    faces.forEach(([a, b, c], i) => {
      const o = 9 * i, u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], size = Math.hypot(...n) || 1;
      t.set([...a, ...u, ...w], o);
      const from = [0, 1, 2].map((k) => { const v = Math.min(a[k], b[k], c[k]); low[k] = Math.min(low[k], v); return Math.floor((v - 1e-4) / CELL); });
      const to = [0, 1, 2].map((k) => { const v = Math.max(a[k], b[k], c[k]); high[k] = Math.max(high[k], v); return Math.floor((v + 1e-4) / CELL); });
      for (let k = 0; k < 3; k++) { first[k] = i ? Math.min(first[k], from[k]) : from[k]; last[k] = i ? Math.max(last[k], to[k]) : to[k]; }
      const reach = CELL / 2 * (Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2])) / size + 1e-3;
      for (let x = from[0]; x <= to[0]; x++) for (let y = from[1]; y <= to[1]; y++) for (let z = from[2]; z <= to[2]; z++) {
        if (Math.abs((((x + 0.5) * CELL - a[0]) * n[0] + ((y + 0.5) * CELL - a[1]) * n[1] + ((z + 0.5) * CELL - a[2]) * n[2]) / size) > reach) continue;
        at.push(x, y, z);
        of.push(i);
      }
    });
    const many = this.many = [0, 1, 2].map((k) => last[k] - first[k] + 1) as unknown as Point;
    this.first = first as unknown as Point;
    const columns = this.columns = new Int32Array(many[0] * many[2]).fill(-1);
    let cells = 0;
    const index = of.map((_, j) => {
      const c = (at[3 * j] - first[0]) * many[2] + at[3 * j + 2] - first[2];
      if (columns[c] < 0) { columns[c] = cells; cells += many[1]; }
      return columns[c] + at[3 * j + 1] - first[1];
    });
    const ends = this.cells = new Int32Array(cells + 1);
    for (const c of index) ends[c]++;
    for (let c = 1; c <= cells; c++) ends[c] += ends[c - 1];
    this.inside = new Int32Array(index.length);
    for (let j = index.length - 1; j >= 0; j--) this.inside[--ends[index[j]]] = of[j];
    this.low = low as unknown as Point;
    this.high = high as unknown as Point;
  }

  /** Whether a face shows from the way it looks out (n) and from behind. */
  sides(p: readonly [Point, Point, Point], n: Point): { front: boolean; back: boolean } {
    const spots = spotsOf(p), front = spots.some((q) => this.ways(q, n, true) > 0);
    let open = 0, before = 0;
    const m: Point = [-n[0], -n[1], -n[2]], few = spots.length > 7 ? spots.filter((_, i) => i % Math.ceil(spots.length / 7) === 0) : spots;
    for (const q of few) open += this.ways(q, m);
    if (!open) return { front, back: false };
    if (front) for (const q of few) before += this.ways(q, n);
    return { front, back: open > CRACK * before && open > BEHIND * WAYS.length / 2 * few.length };
  }

  /** How many of the ways on n's side of a place are open: to the sky or far off. */
  private ways(q: Point, n: Point, any = false): number {
    let open = 0;
    for (let i = 0; i < ORDER.length; i++) {
      const d = ORDER[i];
      if (d[0] * n[0] + d[1] * n[1] + d[2] * n[2] < ALONG) continue;
      if (this.open(q[0] + OFF * n[0], q[1] + OFF * n[1], q[2] + OFF * n[2], i) && (open++, any)) break;
    }
    return open;
  }
  /** Whether a point is in the air: more than a crack of the ways from it is open. up: only those that go up. */
  airy(q: Point, up = false): boolean {
    let open = 0;
    for (let i = 0; i < 24; i++) if (!(up && ORDER[i][1] < 0) && this.open(q[0], q[1], q[2], i) && ++open > 1) return true;
    return false;
  }

  private alongOf(way: number): Float64Array {
    const [dx, dy, dz] = ORDER[way], t = this.t, h = this.along[way] = new Float64Array(t.length / 9 * 4);
    for (let o = 0, k = 0; o < t.length; o += 9, k += 4) {
      const ux = t[o + 3], uy = t[o + 4], uz = t[o + 5], vx = t[o + 6], vy = t[o + 7], vz = t[o + 8];
      const hx = dy * vz - dz * vy, hy = dz * vx - dx * vz, hz = dx * vy - dy * vx;
      h[k] = hx; h[k + 1] = hy; h[k + 2] = hz; h[k + 3] = ux * hx + uy * hy + uz * hz;
    }
    return h;
  }
  /** Whether a face stops a ray from a place. */
  private stops(face: number, h: Float64Array, px: number, py: number, pz: number, d: Point): boolean {
    const t = this.t, o = 9 * face, k = 4 * face, a = h[k + 3];
    if (Math.abs(a) < 1e-12) return false;
    const qx = px - t[o], qy = py - t[o + 1], qz = pz - t[o + 2], u = (qx * h[k] + qy * h[k + 1] + qz * h[k + 2]) / a;
    if (u < -1e-6 || u > 1 + 1e-6) return false;
    const ux = t[o + 3], uy = t[o + 4], uz = t[o + 5];
    const rx = qy * uz - qz * uy, ry = qz * ux - qx * uz, rz = qx * uy - qy * ux, v = (d[0] * rx + d[1] * ry + d[2] * rz) / a;
    if (v < -1e-6 || u + v > 1 + 1e-6) return false;
    return (t[o + 6] * rx + t[o + 7] * ry + t[o + 8] * rz) / a > 1e-5;
  }
  /** Whether nothing is in the way from a place, one of ORDER. */
  private open(px: number, py: number, pz: number, way: number): boolean {
    const h = this.along[way] ?? this.alongOf(way), d = ORDER[way], [dx, dy, dz] = d, { asked, columns, cells, inside } = this, ray = ++this.ray;
    const [lowX, lowY, lowZ] = this.low, [highX, highY, highZ] = this.high, [firstX, firstY, firstZ] = this.first, [manyX, manyY, manyZ] = this.many;
    const sx = Math.sign(dx), sy = Math.sign(dy), sz = Math.sign(dz);
    let ix = Math.floor(px / CELL), iy = Math.floor(py / CELL), iz = Math.floor(pz / CELL);
    const out = () => (ix + 1) * CELL < lowX || ix * CELL > highX || (iz + 1) * CELL < lowZ || iz * CELL > highZ || iy * CELL > highY;
    // What stopped the ray of the place before mostly stops this one too. Not from over the model: from there every way counts as open.
    const before = this.last[way];
    if (before >= 0 && !out()) {
      if (this.stops(before, h, px, py, pz, d)) return false;
      asked[before] = ray;
    }
    const stepX = CELL / Math.abs(dx), stepY = CELL / Math.abs(dy), stepZ = CELL / Math.abs(dz);
    let nx = ((dx > 0 ? ix + 1 : ix) * CELL - px) / dx, ny = ((dy > 0 ? iy + 1 : iy) * CELL - py) / dy, nz = ((dz > 0 ? iz + 1 : iz) * CELL - pz) / dz;
    for (;;) {
      const x = ix - firstX, y = iy - firstY, z = iz - firstZ, column = x >= 0 && x < manyX && y >= 0 && y < manyY && z >= 0 && z < manyZ ? columns[x * manyZ + z] : -1;
      if (column >= 0) for (let i = cells[column + y], end = cells[column + y + 1]; i < end; i++) {
        const face = inside[i];
        if (asked[face] === ray) continue;
        asked[face] = ray;
        if (this.stops(face, h, px, py, pz, d)) {
          this.last[way] = face;
          return false;
        }
      }
      if (nx < ny && nx < nz) { ix += sx; nx += stepX; } else if (ny < nz) { iy += sy; ny += stepY; } else { iz += sz; nz += stepZ; }
      if (out()) return true;
      if ((iy + 1) * CELL <= lowY) return false;
    }
  }
}

/** Places all over a triangle, up to its corners. */
export function spotsOf([a, b, c]: readonly [Point, Point, Point]): Point[] {
  const long = Math.max(...[[a, b], [b, c], [c, a]].map(([p, q]) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]))), n = Math.min(MOST, Math.max(2, Math.ceil(long / APART))), edge = Math.min(0.03, EDGE / long), out: Point[] = [];
  for (let i = 0; i <= n; i++) for (let j = 0; i + j <= n; j++) {
    const s = edge + (1 - 3 * edge) * i / n, t = edge + (1 - 3 * edge) * j / n, on = (k: 0 | 1 | 2) => a[k] + s * (b[k] - a[k]) + t * (c[k] - a[k]);
    out.push([on(0), on(1), on(2)]);
  }
  return out;
}
