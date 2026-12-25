// The hold-short bars painted before a runway and the signs beside taxiways, worked out from the
// lines and names that OpenStreetMap has everywhere (worldAeroways.ts) and the map's runways: one
// rule for every airport, nothing of it in the tiles. Metres, x east, z north; headings in rad,
// clockwise from north.
import type { Structure } from './map.ts';

type XY = readonly [number, number];
export interface TaxiLine { ref: string; half: number; points: readonly XY[] }
export interface SignGround {
  taxiways: readonly TaxiLine[];
  aprons: readonly (readonly XY[])[];
  runways: readonly Structure[];
  /** The tile: what lies on past its edge is in the next one. */
  within: { x0: number; z0: number; x1: number; z1: number };
}
/** heading: towards the runway; half: half the taxiway's width. */
export interface HoldBar { x: number; z: number; heading: number; half: number }
/** location: the taxiway one is on; runway: hold short of it; direction: another taxiway, with an arrow. */
export interface SignPanel { kind: 'location' | 'runway' | 'direction'; text: string }
/** heading: where its front faces, towards who comes. Its panels from left to right. */
export interface TaxiwaySign { x: number; z: number; heading: number; panels: SignPanel[] }

/** What a sign can say: letters, digits, and an arrow for each eighth of a turn, clockwise from straight on. */
export const SIGN_ARROWS = '↑↗→↘↓↙←↖';
/** How far from the runway's middle line one holds short, m, by the runway's width: large, medium, small airports. */
const holdOf = (width: number) => (width >= 40 ? 76 : width >= 28 ? 60 : 38);
/** Room between a taxiway along the runway and the bars before it, and the least between a runway's edge and its bars, m. */
const BESIDE = 6, LEAST = 12;
/** Lines are followed in steps of this, m. */
const STEP = 4;
/** Ends this near each other are one line that goes on, m. */
const JOINED = 2;
/** A sign stands this far from the pavement's edge, m, and a junction's this far before it. */
const ASIDE = 5, BEFORE = 14;
/** Junctions nearer than this are one, m; signs nearer than this: only the first. */
const ONE = 30, APART = 18;

const clean = (ref: string) => {
  const s = ref.split(/[;,/]/)[0].replace(/^(taxiway|twy)\s+/i, '').trim().toUpperCase();
  return /^[A-Z0-9][A-Z0-9 ]{0,6}$/.test(s) ? s : '';
};

interface Strip { x: number; z: number; sin: number; cos: number; halfLong: number; half: number; ends?: readonly [string, string] }
const along = (r: Strip, [x, z]: XY) => (x - r.x) * r.sin + (z - r.z) * r.cos;
const across = (r: Strip, [x, z]: XY) => (x - r.x) * r.cos - (z - r.z) * r.sin;
/** How far from the runway's middle line. */
const off = (r: Strip, p: XY) => Math.hypot(Math.max(0, Math.abs(along(r, p)) - r.halfLong), across(r, p));
const far = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function toLine([x, z]: XY, points: readonly XY[]): number {
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], dx = points[i][0] - ax, dz = points[i][1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx - x, az + t * dz - z));
  }
  return best;
}
function inside(ring: readonly XY[], [x, z]: XY): boolean {
  let is = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[i], [c, d] = ring[j];
    if ((b > z) !== (d > z) && x < (c - a) * (z - b) / (d - b) + a) is = !is;
  }
  return is;
}
function dense(points: readonly XY[]): XY[] {
  const out: XY[] = points.length ? [points[0]] : [];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]], n = Math.ceil(far(a, b) / STEP);
    for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  }
  return out;
}

/** line: as the map has it; points: every STEP of it. */
interface Way { ref: string; half: number; line: readonly XY[]; points: XY[]; x0: number; z0: number; x1: number; z1: number }

export function taxiwaySigns({ taxiways, aprons, runways, within }: SignGround): { bars: HoldBar[]; signs: TaxiwaySign[] } {
  const bars: HoldBar[] = [], signs: TaxiwaySign[] = [];
  const ways: Way[] = taxiways.filter((t) => t.points.length > 1).map((t) => {
    const points = dense(t.points), xs = points.map((p) => p[0]), zs = points.map((p) => p[1]);
    return { ref: clean(t.ref), half: t.half, line: t.points, points, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  });
  const strips: Strip[] = runways.filter((r) => r.kind === 'runway').map((r) => ({
    x: r.x, z: r.z, sin: Math.sin(r.heading ?? 0), cos: Math.cos(r.heading ?? 0), halfLong: r.length / 2, half: r.width / 2,
    ends: r.runway && [r.runway.ends[0].id, r.runway.ends[1].id],
  }));
  const near = (w: Way, [x, z]: XY, by: number) => x > w.x0 - by && x < w.x1 + by && z > w.z0 - by && z < w.z1 + by;
  const onEdge = ([x, z]: XY) => x < within.x0 + 1 || x > within.x1 - 1 || z < within.z0 + 1 || z > within.z1 - 1;
  const onPaving = (p: XY) => strips.some((r) => Math.abs(across(r, p)) < r.half + 8 && Math.abs(along(r, p)) < r.halfLong + 60)
    || ways.some((w) => near(w, p, w.half + 2) && toLine(p, w.line) < w.half + 2) || aprons.some((a) => inside(a, p));
  /** Beside the taxiway, on the left of who comes; else on the right; else none. */
  const stand = (at: XY, heading: number, half: number, panels: SignPanel[]) => {
    for (const side of [-1, 1]) {
      const p: XY = [at[0] + side * Math.cos(heading) * (half + ASIDE), at[1] - side * Math.sin(heading) * (half + ASIDE)];
      if (onEdge(p) || onPaving(p) || signs.some((s) => far([s.x, s.z], p) < APART)) continue;
      signs.push({ x: p[0], z: p[1], heading: heading + Math.PI, panels });
      return;
    }
  };

  for (const r of strips) {
    if (r.x + r.halfLong + 80 < within.x0 || r.x - r.halfLong - 80 > within.x1 || r.z + r.halfLong + 80 < within.z0 || r.z - r.halfLong - 80 > within.z1) continue;
    // A taxiway along the runway is not itself short of it: the bars come nearer the runway than that one.
    let hold = holdOf(2 * r.half);
    const reach = r.halfLong + hold, beside = ways.filter((w) => {
      // Whether its box comes within `hold` of the runway's, each turned the other's way.
      const x = (w.x0 + w.x1) / 2, z = (w.z0 + w.z1) / 2, a = (w.x1 - w.x0) / 2, b = (w.z1 - w.z0) / 2, [s, c] = [Math.abs(r.sin), Math.abs(r.cos)];
      return Math.abs(across(r, [x, z])) < hold + a * c + b * s + 15 && Math.abs(along(r, [x, z])) < reach + a * s + b * c;
    });
    const least = r.half + LEAST;
    for (const { points, half } of beside) for (let i = 10; i < points.length; i++) {
      const [a, b] = [points[i - 10], points[i]], long = far(a, b), side = Math.abs(across(r, b));
      if (long < 30 || Math.abs(across(r, b) - across(r, a)) > 0.1 * long || Math.abs(along(r, b)) > r.halfLong) continue;
      if (side > r.half + half + BESIDE + 6) hold = Math.min(hold, Math.max(least, side - half - BESIDE));
    }
    // What of each line is nearer than that; it counts where it comes to the runway, by itself or by the lines it joins.
    interface Piece { way: Way; from: number; to: number; comes: boolean; set: number }
    const pieces: Piece[] = [];
    for (const way of beside) {
      let from = -1;
      for (let i = 0; i <= way.points.length; i++) {
        const isIn = i < way.points.length && off(r, way.points[i]) < hold;
        if (isIn && from < 0) from = i;
        if (isIn || from < 0) continue;
        const own = way.points.slice(from, i);
        pieces.push({ way, from, to: i - 1, set: pieces.length, comes: own.some((p) => off(r, p) < r.half + 4) || onEdge(own[0]) || onEdge(own[own.length - 1]) });
        from = -1;
      }
    }
    for (const a of pieces) for (const b of pieces) {
      if (a.set === b.set) continue;
      const ends = [a.way.points[a.from], a.way.points[a.to]], [on, was] = [a.set, b.set];
      if (!ends.some((p) => near(b.way, p, JOINED) && toLine(p, b.way.points.slice(b.from, b.to + 1)) < JOINED)) continue;
      for (const c of pieces) if (c.set === was) c.set = on;
    }
    const comes = new Set(pieces.filter((p) => p.comes).map((p) => p.set));
    // Those with a name first: of two lines side by side one has the bar.
    for (const { way, from, to } of pieces.filter((p) => comes.has(p.set)).sort((a, b) => Number(!a.way.ref) - Number(!b.way.ref))) {
      for (const [at, out] of [[from, from - 1], [to, to + 1]]) {
        if (!way.points[out]) continue;
        const [a, b] = [way.points[out], way.points[at]], long = far(a, b), [da, db] = [off(r, a), off(r, b)];
        if (da - db < 0.35 * long) continue; // it only brushes past
        const t = Math.min(1, (da - hold) / (da - db)), p: XY = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        if (onEdge(p) || bars.some((o) => far([o.x, o.z], p) < way.half + o.half) || strips.some((o) => o !== r && off(o, p) < o.half + LEAST)) continue;
        const heading = Math.atan2(b[0] - a[0], b[1] - a[1]);
        bars.push({ x: p[0], z: p[1], heading, half: way.half });
        if (!r.ends) continue;
        const where = along(r, p), firstLeft = -Math.cos(heading) * r.sin + Math.sin(heading) * r.cos < 0;
        const text = Math.abs(where) > r.halfLong - 40 ? r.ends[where < 0 ? 0 : 1] : (firstLeft ? r.ends : [r.ends[1], r.ends[0]]).join('-');
        stand(p, heading, way.half, [...(way.ref ? [{ kind: 'location' as const, text: way.ref }] : []), { kind: 'runway', text }]);
      }
    }
  }

  // Where taxiways with other names meet: a sign before it on each way in.
  const named = ways.filter((w) => w.ref), meets: XY[] = [];
  for (const a of named) for (const b of named) {
    if (a.ref === b.ref || a.x0 > b.x1 + JOINED || a.x1 < b.x0 - JOINED || a.z0 > b.z1 + JOINED || a.z1 < b.z0 - JOINED) continue;
    // Its ends on the other, and where the two cross.
    for (let i = 0; i < a.points.length; i++) {
      const p = a.points[i], end = i === 0 || i === a.points.length - 1;
      if (near(b, p, STEP) && toLine(p, b.line) < (end ? JOINED : STEP / 2) && !meets.some((m) => far(m, p) < ONE)) meets.push(p);
    }
  }
  for (const m of meets) {
    const arms: { ref: string; half: number; way: XY[]; heading: number }[] = [];
    for (const w of named) {
      if (!near(w, m, ONE / 2)) continue;
      let at = 0;
      w.points.forEach((p, i) => { if (far(p, m) < far(w.points[at], m)) at = i; });
      if (far(w.points[at], m) > ONE / 2) continue;
      for (const way of [w.points.slice(at), w.points.slice(0, at + 1).reverse()]) {
        const to = way[Math.min(way.length - 1, 8)];
        if (far(way[0], to) < 12) continue;
        const heading = Math.atan2(to[0] - way[0][0], to[1] - way[0][1]);
        if (!arms.some((o) => o.ref === w.ref && Math.cos(o.heading - heading) > 0.9)) arms.push({ ref: w.ref, half: w.half, way, heading });
      }
    }
    for (const arm of arms) {
      const widest = Math.max(...arms.filter((o) => o.ref !== arm.ref).map((o) => o.half), 0);
      const k = arm.way.findIndex((p) => far(p, m) > widest + BEFORE);
      if (k < 1) continue;
      const [a, b] = [arm.way[k], arm.way[k - 1]], heading = Math.atan2(b[0] - a[0], b[1] - a[1]);
      const ways = arms.filter((o) => o.ref !== arm.ref).map(({ ref, heading: to }) => {
        const turn = Math.atan2(Math.sin(to - heading), Math.cos(to - heading));
        return { ref, turn, arrow: SIGN_ARROWS[(Math.round(turn / (Math.PI / 4)) + 8) % 8] };
      }).filter((o) => o.arrow !== '↓').sort((p, q) => p.turn - q.turn).slice(0, 4);
      if (!ways.length) continue;
      const panel = ({ ref, turn, arrow }: typeof ways[number]): SignPanel => ({ kind: 'direction', text: turn < 0 ? arrow + ref : ref + arrow });
      stand(a, heading, arm.half, [...ways.filter((o) => o.turn < 0).map(panel), { kind: 'location', text: arm.ref }, ...ways.filter((o) => o.turn >= 0).map(panel)]);
    }
  }
  return { bars, signs };
}
