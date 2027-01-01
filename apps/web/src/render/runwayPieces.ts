// A runway's top as it is drawn: exactly as high as the physics' top, which wheels and a whoop's rings stand on. Where
// two cross, only the one the physics has on top is drawn: both in one plane would flicker, and lifting one over the
// other buries what stands on it. No Babylon here: tested by itself (test/runwayPieces.test.ts).
import type { Structure } from '@f-light/core/map';

type Runway = Pick<Structure, 'x' | 'z' | 'width' | 'length' | 'top' | 'heading' | 'surface'>;
/** Across and along the runway from its middle, m. */
type Corner = [across: number, along: number];

/** A runway goes on this far under the one over it, m: no gap shows between them. */
const UNDER = 0.02;

/** What of a convex outline is where nx * across + nz * along <= most. */
function within(outline: readonly Corner[], nx: number, nz: number, most: number): Corner[] {
  const kept: Corner[] = [];
  outline.forEach((q, i) => {
    const p = outline.at(i - 1)!, sp = nx * p[0] + nz * p[1] - most, sq = nx * q[0] + nz * q[1] - most;
    if ((sp < 0 && sq > 0) || (sp > 0 && sq < 0)) { const t = sp / (sp - sq); kept.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    if (sq <= 0) kept.push(q);
  });
  return kept.length < 3 ? [] : kept;
}

/** An outline without what is under the runway o, in convex parts. */
function without(outline: Corner[], s: Runway, o: Runway): Corner[][] {
  const turn = (o.heading ?? 0) - (s.heading ?? 0), cos = Math.cos(turn), sin = Math.sin(turn);
  const own = Math.cos(s.heading ?? 0), side = Math.sin(s.heading ?? 0), dx = o.x - s.x, dz = o.z - s.z;
  const across = dx * own - dz * side, along = dx * side + dz * own; // its middle, in the axes of s
  const parts: Corner[][] = [];
  let rest = outline;
  for (const [nx, nz, half] of [[cos, -sin, o.width / 2], [-cos, sin, o.width / 2], [sin, cos, o.length / 2], [-sin, -cos, o.length / 2]]) {
    const edge = nx * across + nz * along + half - UNDER, beyond = within(rest, -nx, -nz, -edge);
    if (beyond.length) parts.push(beyond);
    rest = within(rest, nx, nz, edge);
    if (!rest.length) return [outline]; // they do not meet
  }
  return parts;
}

/** Of these runways the i-th's mesh, from its middle and at its top's height: uvs across (0..1) and along. */
export function runwayPieces(runways: readonly Runway[], i: number) {
  const s = runways[i], { width, length, heading = 0 } = s, w = width / 2, l = length / 2;
  // Grass is only marks, seen through between them: it hides nothing, and has none on paving.
  const over = runways.filter((o, j) => j !== i && o.surface !== 'grass' && (s.surface === 'grass' || o.top > s.top || (o.top === s.top && j > i)));
  const outlines = over.reduce<Corner[][]>((parts, o) => parts.flatMap((part) => without(part, s, o)), [[[-w, -l], [w, -l], [w, l], [-w, l]]]);
  const cos = Math.cos(heading), sin = Math.sin(heading), positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (const outline of outlines) {
    const first = positions.length / 3;
    for (const [u, v] of outline) {
      positions.push(u * cos + v * sin, s.top, v * cos - u * sin);
      uvs.push(u / width + 0.5, v / length + 0.5);
    }
    for (let k = 2; k < outline.length; k++) indices.push(first, first + k - 1, first + k);
  }
  return { positions, uvs, indices };
}
