// Where two parts of the ground meet, each has its own corners along the line and its own height there (they were simplified
// one by one), up to metres apart. The ground hides that behind skirts; paving laid on its triangles would have the same step
// and nothing in it, a row of pixels of grass. So what is laid gets one edge there for both sides: all corners of either, at the
// higher of the two, as it must not sink into the ground; and from there it comes down to the lower ground by a gentle slope.
// The sides are known by their skirts (core terrainMesh.ts, groundBuilder.ts), which hang wherever two edges may not fit.

/** How near the same place is, m: 32-bit positions in two parts are not quite equal. Corners are metres apart. */
const SAME = 0.02;
/**
 * How far the slope goes for each metre that an edge is raised, at most how far, and the least worth one, m. Steep, it is at
 * another angle to the eye than the ground close under it: its depth offset (worldAeroways.ts) is then more than the ground's, which shows through.
 */
const SLOPE = 100, FARTHEST = 60, LEAST = 0.005;
/** x, z, the part's own height, the normal, the height it gets, and the line along x = const and z = const that it is on, or -1. */
type Corner = [x: number, z: number, y: number, nx: number, ny: number, nz: number, top: number, ...on: [number, number]];
/** A part's edge: from, to, and its height at both. */
type Edge = [from: number, to: number, y0: number, y1: number];
/**
 * Where it is; the edges of the parts before and after it, in order; its points, in order, with the height
 * for both sides; and how far from it ground is raised.
 */
interface Line { at: number; sides: [Edge[], Edge[]]; points: number[]; heights: number[]; reach: number }

const byNumber = (a: number, b: number) => a - b, byStart = (a: Edge, b: Edge) => a[0] - b[0];

/** The first of the sorted points that is not before s, give or take. */
function firstFrom(points: readonly number[], s: number): number {
  let low = 0, high = points.length;
  while (low < high) { const middle = (low + high) >> 1; if (points[middle] < s - SAME) low = middle + 1; else high = middle; }
  return low;
}

/** The point between two corners: a share t of the way. */
const between = (a: Corner, b: Corner, t: number): Corner => {
  const mix = (k: number) => a[k] + (b[k] - a[k]) * t, y = mix(2);
  return [mix(0), mix(1), y, mix(3), mix(4), mix(5), y, -1, -1];
};

/** How far the slope goes from ground that is raised so much, m; none where nobody would see it. */
const slopeOf = (raised: number) => (raised > LEAST ? Math.min(FARTHEST, SLOPE * raised) : 0);
/** A triangle's area from above twice over. */
const twice = (a: Corner, b: Corner, c: Corner) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

const within = (t: number) => Math.min(1, Math.max(0, t));
const heightOn = ([from, to, y0, y1]: Edge, s: number) => y0 + (y1 - y0) * within((s - from) / (to - from));
/** How much higher the line's own height is at s than that of an edge there, m. */
function raisedAt({ points, heights }: Line, edge: Edge, s: number): number {
  const i = Math.min(points.length - 1, Math.max(1, firstFrom(points, s))), t = within((s - points[i - 1]) / (points[i] - points[i - 1]));
  return heights[i - 1] + (heights[i] - heights[i - 1]) * t - heightOn(edge, s);
}

export class Seams {
  /** Those along x = const, and those along z = const. */
  private readonly lines: [Line[], Line[]] = [[], []];

  clear() { this.lines[0].length = this.lines[1].length = 0; }

  /** A side of a part, as it is drawn: from one corner to another. */
  add(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
    const axis = Math.abs(x1 - x0) < SAME ? 0 : 1, at = axis ? z0 : x0, s0 = axis ? x0 : z0, s1 = axis ? x1 : z1;
    let line = this.lines[axis].find((l) => Math.abs(l.at - at) < SAME);
    if (!line) this.lines[axis].push(line = { at, sides: [[], []], points: [], heights: [], reach: 0 });
    // Every part's sides go round it the same way, east along its south.
    const edges = line.sides[(s0 < s1) === (axis === 1) ? 1 : 0];
    if (s0 < s1) edges.push([s0, s1, y0, y1]);
    else edges.push([s1, s0, y1, y0]);
  }

  /** Once all sides are added: the points that both sides of each line get. */
  join() {
    const all = this.lines.flat();
    for (const { sides, points, heights } of all) {
      const ends: number[] = [];
      for (const edges of sides) {
        edges.sort(byStart);
        for (const edge of edges) ends.push(edge[0], edge[1]);
      }
      ends.sort(byNumber);
      for (const s of ends) if (!points.length || s - points[points.length - 1] > SAME) { points.push(s); heights.push(-Infinity); }
      for (const edges of sides) for (const edge of edges) {
        for (let i = firstFrom(points, edge[0]); i < points.length && points[i] <= edge[1] + SAME; i++) heights[i] = Math.max(heights[i], heightOn(edge, points[i]));
      }
    }
    // Where two lines cross, up to four parts meet.
    for (const a of this.lines[0]) for (const b of this.lines[1]) {
      const i = firstFrom(a.points, b.at), j = firstFrom(b.points, a.at);
      if (i < a.points.length && j < b.points.length && a.points[i] <= b.at + SAME && b.points[j] <= a.at + SAME) a.heights[i] = b.heights[j] = Math.max(a.heights[i], b.heights[j]);
    }
    for (const line of all) for (const edges of line.sides) for (const edge of edges) {
      for (let i = firstFrom(line.points, edge[0]); i < line.points.length && line.points[i] <= edge[1] + SAME; i++) line.reach = Math.max(line.reach, slopeOf(raisedAt(line, edge, line.points[i])));
    }
  }

  /** The line that is at x or z, or -1. */
  private lineAt(axis: 0 | 1, at: number): number {
    const lines = this.lines[axis];
    for (let i = 0; i < lines.length; i++) if (Math.abs(lines[i].at - at) < SAME) return i;
    return -1;
  }

  /** Whether a triangle that fills this box may be on a seam or the slope beside one: most are not, and stay as they are. */
  reaches(x0: number, x1: number, z0: number, z1: number): boolean {
    return this.lines[0].some(({ at, reach }) => x0 <= at + reach + SAME && x1 >= at - reach - SAME) || this.lines[1].some(({ at, reach }) => z0 <= at + reach + SAME && z1 >= at - reach - SAME);
  }

  /** How much the ground at x, z is raised as it is beside a seam, m. */
  private beside(x: number, z: number): number {
    let most = 0;
    for (const axis of [0, 1] as const) for (const line of this.lines[axis]) {
      const off = (axis ? z : x) - line.at, away = Math.abs(off), s = axis ? x : z;
      if (away >= line.reach) continue;
      const edges = line.sides[off > 0 ? 1 : 0];
      let low = 0, high = edges.length; // the first that starts after s
      while (low < high) { const middle = (low + high) >> 1; if (edges[middle][0] <= s + SAME) low = middle + 1; else high = middle; }
      for (let e = low - 1; e >= 0 && edges[e][1] >= s - SAME; e--) {
        const raised = raisedAt(line, edges[e], s), slope = slopeOf(raised);
        if (away < slope) most = Math.max(most, raised * (1 - away / slope));
      }
    }
    return most;
  }

  /** Puts a corner that is on a seam where both sides have it, and raises one beside it. */
  private place(c: Corner): Corner {
    for (const axis of [0, 1] as const) {
      const on = this.lineAt(axis, c[axis]), line = this.lines[axis][on];
      if (!line) continue;
      const i = firstFrom(line.points, c[1 - axis]);
      if (i === line.points.length || line.points[i] > c[1 - axis] + SAME) continue;
      c[axis] = line.at;
      c[1 - axis] = line.points[i];
      c[6] = line.heights[i];
      c[7 + axis] = on;
    }
    if (c[7] < 0 && c[8] < 0) c[6] += this.beside(c[0], c[1]);
    return c;
  }

  /** Adds to the outline the side from a to b, without b, with the corners it gets between them: the same for the triangle on its other side. */
  private side(a: Corner, b: Corner, outline: Corner[]) {
    outline.push(a);
    for (const axis of [0, 1] as const) {
      if (a[7 + axis] < 0 || a[7 + axis] !== b[7 + axis]) continue;
      const { points } = this.lines[axis][a[7 + axis]], from = a[1 - axis], to = b[1 - axis];
      const first = firstFrom(points, Math.min(from, to) + 2 * SAME), end = firstFrom(points, Math.max(from, to) - SAME);
      for (let n = end - first, i = from < to ? first : end - 1; n > 0; n--, i += from < to ? 1 : -1) outline.push(this.place(between(a, b, (points[i] - from) / (to - from))));
      return;
    }
    // From an end that is raised, down to the ground as it is. Worked out from the same end for both triangles.
    const turned = b[0] < a[0] || (b[0] === a[0] && b[1] < a[1]), [p, q] = turned ? [b, a] : [a, b];
    const long = Math.hypot(q[0] - p[0], q[1] - p[1]), near = slopeOf(p[6] - p[2]) / long, far = slopeOf(q[6] - q[2]) / long, down: Corner[] = [];
    if (near + far < 0.9) {
      if (near) down.push(between(p, q, near));
      if (far) down.push(between(p, q, 1 - far));
    }
    outline.push(...(turned ? down.reverse() : down));
  }

  /** The triangle with one edge on each seam for both sides: in as many pieces as that takes, each given to `keep`, the same way round. */
  sew(a: Corner, b: Corner, c: Corner, keep: (a: Corner, b: Corner, c: Corner) => void) {
    const outline: Corner[] = [];
    this.place(a);
    this.place(b);
    this.place(c);
    this.side(a, b, outline);
    this.side(b, c, outline);
    this.side(c, a, outline);
    // Corners are cut off by the shortest way across, but never one that has no width, or leaves none to the rest.
    let left = Math.abs(twice(a, b, c));
    while (outline.length > 3) {
      const n = outline.length;
      let best = -1, shortest = Infinity, taken = 0;
      for (let i = 0; i < n; i++) {
        const p = outline[(i + n - 1) % n], q = outline[(i + 1) % n], size = Math.abs(twice(p, outline[i], q)), across = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (size > 1e-6 && left - size > 1e-6 && across < shortest) { best = i; shortest = across; taken = size; }
      }
      if (best < 0) return;
      keep(outline[(best + n - 1) % n], outline[best], outline[(best + 1) % n]);
      outline.splice(best, 1);
      left -= taken;
    }
    keep(outline[0], outline[1], outline[2]);
  }
}
