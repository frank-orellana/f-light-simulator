// Undersides for raised roads that a city's model has none for: their tops, edges and piers only.
// Seen from below, such a deck is see-through; flown under, it is solid down to the ground, as a
// building is, whose model has no floor either.
import earcut from 'earcut';
import { Faces, spread } from './faces.ts';
import type { Solid } from './solid.ts';

type Point = readonly [number, number, number];
type Triangle = [number, number, number];
/** x east, y north, z up, triangles anticlockwise from outside, as the city's files have them. */
export interface Model { points: Point[]; triangles: Triangle[] }

/** Corners this near are one, m. */
const WELD = 0.02;
/** An edge that hangs down by no more than this is a deck's, m; by more, a wall that stands on the ground. */
const DEEPEST = 4;
/** A pier ends this far under the deck on it, m: what is above a point in it must be its own top. */
const GAP = 0.05;
/** Faces nearer to upright than this are walls. */
const LEVEL = 0.05;

/** The model, with an underside for each of its decks; metre: how long one is in its units. The same model if it has undersides. */
export function closeDecks(model: Model, metre: number): Model {
  const ids = new Map<string, number>(), corners: Point[] = [];
  const weld = model.points.map((p) => {
    const key = p.map((v) => Math.round(v / (WELD * metre))).join();
    let id = ids.get(key);
    if (id === undefined) { ids.set(key, id = corners.length); corners.push(p); }
    return id;
  });
  const tops: Triangle[] = [], walls: Triangle[] = [], seen = new Set<string>();
  let up = 0, down = 0;
  for (const t of model.triangles) {
    const c = t.map((i) => weld[i]) as Triangle, [p, q, r] = c.map((i) => corners[i]);
    const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], size = Math.hypot(...n);
    if (!size) continue;
    if (n[2] > LEVEL * size) {
      up += n[2];
      const key = [...c].sort((a, b) => a - b).join();
      if (!seen.has(key)) tops.push(c);
      seen.add(key);
    } else if (n[2] < -LEVEL * size) down -= n[2];
    else walls.push(c);
  }
  if (down > up / 2) return model;

  // How far the edge below each corner goes down: the shortest, as an abutment's wall has the deck's edge at its corner too.
  const drops = new Map<number, number>();
  for (const c of walls) for (const i of c) for (const j of c) {
    const [a, b] = [corners[i], corners[j]], drop = (a[2] - b[2]) / metre;
    if (drop > 0.2 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.05 * metre) drops.set(i, Math.min(drop, drops.get(i) ?? Infinity));
  }
  // How far down the wall under each edge goes.
  const between = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`), depths = new Map<string, number>();
  for (const c of walls) for (let k = 0; k < 3; k++) {
    const [a, b, foot] = [c[k], c[(k + 1) % 3], c[(k + 2) % 3]], edge = between(a, b), depth = (Math.min(corners[a][2], corners[b][2]) - corners[foot][2]) / metre;
    if (depth > (depths.get(edge) ?? 0)) depths.set(edge, depth);
  }
  // Tops that share an edge are one piece of road.
  const of = tops.map((_, i) => i), edges = new Map<string, number>();
  const root = (i: number) => { while (of[i] !== i) i = of[i] = of[of[i]]; return i; };
  tops.forEach((c, i) => {
    for (let k = 0; k < 3; k++) {
      const key = between(c[k], c[(k + 1) % 3]), other = edges.get(key);
      if (other === undefined) edges.set(key, i); else of[root(i)] = root(other);
    }
  });
  const pieces = new Map<number, Triangle[]>();
  tops.forEach((c, i) => { const piece = pieces.get(root(i)); if (piece) piece.push(c); else pieces.set(root(i), [c]); });

  const points = [...corners], triangles = model.triangles.map((t) => t.map((i) => weld[i]) as Triangle);
  const under: Triangle[] = [], caps: Triangle[] = [], piers = new Set<number>();
  for (const piece of pieces.values()) {
    const all = [...new Set(piece.flat())], short = all.flatMap((i) => drops.get(i) ?? []).filter((d) => d <= DEEPEST).sort((a, b) => a - b);
    if (short.length < 3) { // a pier, a ramp between walls: solid to the ground
      for (const i of all) piers.add(i);
      continue;
    }
    const usual = short[short.length >> 1], copies = new Map<number, number>();
    /** The corner under this one, on the deck's underside or a little below that. */
    const below = (i: number, gap = 0) => {
      const key = gap ? -i - 1 : i, [x, y, z] = corners[i], drop = drops.get(i) ?? usual;
      let id = copies.get(key);
      if (id === undefined) {
        copies.set(key, id = points.length);
        points.push([x, y, z - ((drop <= DEEPEST ? drop : usual) + gap) * metre]);
      }
      return id;
    };
    for (const [a, b, c] of piece) under.push([below(a), below(c), below(b)]);
    // Where its edge goes down to the ground it lies on an abutment, whose own top the file leaves out.
    for (const run of grounded(piece, (a, b) => (depths.get(between(a, b)) ?? 0) > DEEPEST)) {
      const cap = earcut(run.flatMap((i) => [corners[i][0], corners[i][1]]));
      for (let k = 0; k < cap.length; k += 3) {
        const [a, b, c] = [run[cap[k]], run[cap[k + 1]], run[cap[k + 2]]], [p, q, r] = [corners[a], corners[b], corners[c]];
        const turns = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) > 0;
        caps.push(turns ? [below(a, GAP), below(b, GAP), below(c, GAP)] : [below(a, GAP), below(c, GAP), below(b, GAP)]);
      }
    }
  }
  for (const i of piers) {
    const [x, y, z] = points[i];
    let low = z;
    for (const t of under) {
      const at = heightAt(t.map((k) => points[k]), x, y);
      if (at - GAP * metre < low && at + DEEPEST * metre > z) low = at - GAP * metre;
    }
    if (low < z) points[i] = [x, y, low];
  }
  return { points, triangles: [...triangles, ...under, ...caps] };
}

/** Rooms lower than this need no closing, m; and places on a face that are looked under are this far apart. */
const ROOM = 0.5, STEP = 0.5;
/**
 * The other sides that a bridge's faces lack: under each top that has open air below it and no underside, and over
 * each underside with nothing above. Models leave out what nobody sees from where they were drawn, such as the lower side of a leaning
 * strut; the game takes such a top for a roof, solid down to the water (core citySolids.ts), and it is see-through from below.
 * Give it the whole bridge: what closes a part may be in the next one.
 */
export function otherSides({ points, triangles }: Solid): Solid['triangles'] {
  const flat = points.flat(), faces = new Faces();
  faces.add(flat, triangles.flat());
  return triangles.filter((t) => {
    for (const [x, z, , y, up] of spread(flat, t, STEP)) {
      const bare = faces.bare(x, y, z, up);
      if (bare && (up < 0 || (bare.to - bare.from > ROOM && faces.open(x, (bare.from + bare.to) / 2, z)))) return true;
    }
    return false;
  }).map(([a, b, c]) => [a, c, b]);
}

/** The runs of a piece's outer edges that are so, two edges or more, corner by corner. */
function grounded(piece: Triangle[], is: (a: number, b: number) => boolean): number[][] {
  const next = new Map<number, number>(), sides = new Set(piece.flatMap((c) => c.map((a, k) => `${a},${c[(k + 1) % 3]}`)));
  for (const c of piece) c.forEach((a, k) => { const b = c[(k + 1) % 3]; if (!sides.has(`${b},${a}`) && is(a, b)) next.set(a, b); });
  const ends = new Set(next.values()), runs: number[][] = [];
  for (const start of next.keys()) {
    if (ends.has(start)) continue;
    const run = [start];
    for (let at = next.get(start); at !== undefined && !run.includes(at); at = next.get(at)) run.push(at);
    if (run.length > 2) runs.push(run);
  }
  return runs;
}

/** A triangle's height at x, y; NaN beside it. */
function heightAt([a, b, c]: Point[], x: number, y: number): number {
  const side = (p: Point, q: Point) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
  const u = side(b, c), v = side(c, a), w = side(a, b), all = u + v + w;
  return all && Math.min(u, v, w) * Math.sign(all) >= 0 && Math.max(u, v, w) * Math.sign(all) >= 0 ? (u * a[2] + v * b[2] + w * c[2]) / all : NaN;
}
