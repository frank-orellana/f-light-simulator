// Where two parts of the ground meet, each has its own corners along the line and its own height there (they were simplified
// one by one), up to decimetres apart. The ground hides that step behind skirts; paving laid on its triangles has the same step,
// with nothing in it but that skirt: a row of pixels of grass. So the paving's higher side gets an upright edge too, down to the
// lower side's ground (onGround.ts). The paving itself is not raised to close it: wheels and a whoop's rings stand on the ground drawn.
// The sides are known by their skirts (core terrainMesh.ts, groundBuilder.ts), which hang wherever two edges may not fit.

/** How near the same place is, m: 32-bit positions in two parts are not quite equal. Corners are metres apart. */
const SAME = 0.02;
/** A lower step than this shows nothing, m. */
const LEAST = 1e-4;
/** A part's edge along a line: from, to, and its height at both. */
type Edge = [from: number, to: number, y0: number, y1: number];
/** The edges, in order, of the parts before the line and of those after it. */
interface Line { at: number; sides: [Edge[], Edge[]] }

const byStart = (a: Edge, b: Edge) => a[0] - b[0];

export class Seams {
  /** Those along x = const, and those along z = const. */
  private readonly lines: [Line[], Line[]] = [[], []];
  /** What `below` found: how far along the line, how high the edge above is there, and how high the lower side. */
  readonly found: number[] = [];

  clear() { this.lines[0].length = this.lines[1].length = 0; }

  /** A side of a part, as it is drawn: from one corner to another. */
  add(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
    const axis = Math.abs(x1 - x0) < SAME ? 0 : 1, at = axis ? z0 : x0, s0 = axis ? x0 : z0, s1 = axis ? x1 : z1;
    let line = this.lineAt(axis, at);
    if (!line) this.lines[axis].push(line = { at, sides: [[], []] });
    // Every part's sides go round it the same way, east along its south.
    const edges = line.sides[(s0 < s1) === (axis === 1) ? 1 : 0];
    if (s0 < s1) edges.push([s0, s1, y0, y1]);
    else edges.push([s1, s0, y1, y0]);
  }

  /** Once all sides are added. */
  sort() { for (const lines of this.lines) for (const { sides } of lines) for (const edges of sides) edges.sort(byStart); }

  /** The line at x (axis 0) or z (1), if there is one. */
  lineAt(axis: 0 | 1, at: number): Line | undefined {
    for (const line of this.lines[axis]) if (Math.abs(line.at - at) < SAME) return line;
    return undefined;
  }

  /**
   * The ground on one side of a line (0: before it, 1: after) under an edge of the other side, which goes from s0 at height y0
   * to s1 at y1: in `found`, in order along the line, never higher than that edge. Whether it is lower anywhere.
   */
  below({ sides }: Line, side: 0 | 1, s0: number, y0: number, s1: number, y1: number): boolean {
    const edges = sides[side], { found } = this, from = Math.min(s0, s1), to = Math.max(s0, s1);
    const top = (s: number) => y0 + (y1 - y0) * (s - s0) / (s1 - s0);
    const add = (s: number, drop: number) => {
      const y = top(s), low = y - Math.max(0, drop), n = found.length;
      if (!n || found[n - 3] !== s || found[n - 1] !== low) found.push(s, y, low);
    };
    found.length = 0;
    let low = 0, high = edges.length, lowest = 0; // the first that ends after where it starts
    while (low < high) { const middle = (low + high) >> 1; if (edges[middle][1] <= from) low = middle + 1; else high = middle; }
    for (let e = low; e < edges.length && edges[e][0] < to; e++) {
      const [a, b, ya, yb] = edges[e], drop = (s: number) => top(s) - ya - (yb - ya) * (s - a) / (b - a);
      // How far under it at both ends; where they cross, it ends.
      const s = Math.max(a, from), t = Math.min(b, to), ds = drop(s), dt = drop(t);
      add(s, ds);
      if (ds * dt < 0) add(s + (t - s) * ds / (ds - dt), 0);
      add(t, dt);
      lowest = Math.max(lowest, ds, dt);
    }
    return lowest > LEAST;
  }
}
