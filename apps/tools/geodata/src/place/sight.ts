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
  private readonly cells = new Map<number, number[]>();
  private readonly low: Point; private readonly high: Point;

  constructor(faces: readonly (readonly [Point, Point, Point])[]) {
    const t = this.t = new Float64Array(faces.length * 9), low = [Infinity, 0, Infinity], high = [-Infinity, -Infinity, -Infinity];
    faces.forEach(([a, b, c], i) => {
      const o = 9 * i, u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], size = Math.hypot(...n) || 1;
      t.set([...a, ...u, ...w], o);
      const from = [0, 1, 2].map((k) => { const v = Math.min(a[k], b[k], c[k]); low[k] = Math.min(low[k], v); return Math.floor((v - 1e-4) / CELL); });
      const to = [0, 1, 2].map((k) => { const v = Math.max(a[k], b[k], c[k]); high[k] = Math.max(high[k], v); return Math.floor((v + 1e-4) / CELL); });
      const reach = CELL / 2 * (Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2])) / size + 1e-3;
      for (let x = from[0]; x <= to[0]; x++) for (let y = from[1]; y <= to[1]; y++) for (let z = from[2]; z <= to[2]; z++) {
        if (Math.abs((((x + 0.5) * CELL - a[0]) * n[0] + ((y + 0.5) * CELL - a[1]) * n[1] + ((z + 0.5) * CELL - a[2]) * n[2]) / size) > reach) continue;
        const k = key(x, y, z), cell = this.cells.get(k);
        if (cell) cell.push(o); else this.cells.set(k, [o]);
      }
    });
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
    for (const d of ORDER) {
      if (d[0] * n[0] + d[1] * n[1] + d[2] * n[2] < ALONG) continue;
      if (this.open(q[0] + OFF * n[0], q[1] + OFF * n[1], q[2] + OFF * n[2], d) && (open++, any)) break;
    }
    return open;
  }
  /** Whether a point is in the air: more than a crack of the ways from it is open. up: only those that go up. */
  airy(q: Point, up = false): boolean {
    let open = 0;
    for (let i = 0; i < 24; i++) if (!(up && ORDER[i][1] < 0) && this.open(q[0], q[1], q[2], ORDER[i]) && ++open > 1) return true;
    return false;
  }

  private open(px: number, py: number, pz: number, [dx, dy, dz]: Point): boolean {
    const t = this.t, sx = Math.sign(dx), sy = Math.sign(dy), sz = Math.sign(dz);
    let ix = Math.floor(px / CELL), iy = Math.floor(py / CELL), iz = Math.floor(pz / CELL);
    let nx = ((dx > 0 ? ix + 1 : ix) * CELL - px) / dx, ny = ((dy > 0 ? iy + 1 : iy) * CELL - py) / dy, nz = ((dz > 0 ? iz + 1 : iz) * CELL - pz) / dz;
    for (;;) {
      for (const o of this.cells.get(key(ix, iy, iz)) ?? []) {
        const ux = t[o + 3], uy = t[o + 4], uz = t[o + 5], vx = t[o + 6], vy = t[o + 7], vz = t[o + 8];
        const hx = dy * vz - dz * vy, hy = dz * vx - dx * vz, hz = dx * vy - dy * vx, a = ux * hx + uy * hy + uz * hz;
        if (Math.abs(a) < 1e-12) continue;
        const qx = px - t[o], qy = py - t[o + 1], qz = pz - t[o + 2], u = (qx * hx + qy * hy + qz * hz) / a;
        if (u < -1e-6 || u > 1 + 1e-6) continue;
        const rx = qy * uz - qz * uy, ry = qz * ux - qx * uz, rz = qx * uy - qy * ux, v = (dx * rx + dy * ry + dz * rz) / a;
        if (v < -1e-6 || u + v > 1 + 1e-6) continue;
        if ((vx * rx + vy * ry + vz * rz) / a > 1e-5) return false;
      }
      if (nx < ny && nx < nz) { ix += sx; nx += CELL / Math.abs(dx); } else if (ny < nz) { iy += sy; ny += CELL / Math.abs(dy); } else { iz += sz; nz += CELL / Math.abs(dz); }
      if ((ix + 1) * CELL < this.low[0] || ix * CELL > this.high[0] || (iz + 1) * CELL < this.low[2] || iz * CELL > this.high[2] || iy * CELL > this.high[1]) return true;
      if ((iy + 1) * CELL <= this.low[1]) return false;
    }
  }
}
const key = (x: number, y: number, z: number) => ((x + 512) * 1024 + y + 512) * 1024 + z + 512;

/** Places all over a triangle, up to its corners. */
export function spotsOf([a, b, c]: readonly [Point, Point, Point]): Point[] {
  const long = Math.max(...[[a, b], [b, c], [c, a]].map(([p, q]) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]))), n = Math.min(MOST, Math.max(2, Math.ceil(long / APART))), edge = Math.min(0.03, EDGE / long), out: Point[] = [];
  for (let i = 0; i <= n; i++) for (let j = 0; i + j <= n; j++) {
    const s = edge + (1 - 3 * edge) * i / n, t = edge + (1 - 3 * edge) * j / n, on = (k: 0 | 1 | 2) => a[k] + s * (b[k] - a[k]) + t * (c[k] - a[k]);
    out.push([on(0), on(1), on(2)]);
  }
  return out;
}
