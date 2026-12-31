// A model's triangles, from its parts: one builder for the editor's view and for the glTF files
// the game loads, so what is edited is what is shown (docs/MODELS.md).
import { cross, dot, normalize, scale, sub, type Vec3 } from '../math.ts';
import { levelFor, type Detail } from '../levels.ts';
import { airfoilOutline, THICKNESS_RATIO } from './airfoil.ts';
import { BOX_FACES, isIn, levelsOf, radiiAlong, type LoftPart, type LoftSection, type Model, type ModelPart, type PartRole, type PartSeen, type PlatePart, type ShapePart, type SpherePart, type TubePart, type Vec2, type WingControl, type WingPart } from './model.ts';
import { leafQuads } from './foliage.ts';
import { copiesOf, MODEL_FRAME, placePoint, type Frame } from './place.ts';
import { Rows } from '../rows.ts';


/** What turns on an aircraft: a control surface about its hinge, a propeller or rotor, or its FPV camera. */
export interface Moving {
  /** aileron_L, aileron_R, flap_L, flap_R, elevator, rudder, prop, prop_0 and on (rotors), tail_rotor or outside_camera, as the game names them. */
  name: string;
  /** A place on its hinge or shaft, in the model's axes. */
  at: Vec3;
  /** Along a hinge from the wing's root to its tip (the right half's, for an elevator); a propeller's shaft, to the back; a rotor's, up. */
  axis: Vec3;
}

/** The triangles of one part (all its copies, but moving ones each apart) in one material, in the model's axes. */
export interface PartMesh {
  /** The part's id, 'group/part' in a group: what a click in the editor picks. */
  part: string;
  material: string;
  moving?: Moving;
  /** A wing's fixed piece: 'inner' up to its first aileron, or 'outer', on the left or right. */
  piece?: string;
  /** As the part's own or its group's. */
  seen?: PartSeen;
  /** x, y, z per vertex. */
  positions: number[];
  normals: number[];
  /** u, v per vertex: metres over the surface, or repeats of the material's texture; v runs down, as glTF's. */
  uvs: number[];
  /** Optional linear r, g, b per vertex (for volumetric crown ambient occlusion on foliage). */
  colors?: number[];
  /** Three per triangle; (b - a) × (c - a) points out of the part. */
  indices: number[];
}

/** Triangles as in PartMesh, in a box 1 m a side round the origin. */
export type Piece = Pick<PartMesh, 'positions' | 'normals' | 'uvs' | 'indices'>;
/** Outside models' pieces, as mesh parts name them ('<file>/<name>'), read from the files by the tools (asset-pipeline/models/readGlb.ts). */
export type Pieces = ReadonlyMap<string, Piece>;

/** A corner: its place, its u, v in metres, and optional linear vertex colour. */
interface Corner { p: Vec3; uv: Vec2; c?: Vec3 }
interface Triangle {
  corners: [Corner, Corner, Corner];
  /** Triangles of one part that share a number are shaded as one rounded surface; without it, flat. */
  smooth?: number;
  /** The corners' own normals, in place of what its shading gives. */
  normals?: [Vec3, Vec3, Vec3];
  /** A box's side, as BOX_FACES. */
  face?: number;
  /** A material of its own (a wing's control surfaces). */
  material?: string;
  /** The wing's control it is part of, else whether it is past the first aileron. */
  control?: WingControl;
  outer?: boolean;
  /** The stretch of a wing inside the body. */
  inside?: boolean;
}

/** Shapes are as fine in ultra as in high, and as plain in medium as in low. */
const isFine = (detail: Detail) => detail === 'high' || detail === 'ultra';

/** How many sides a round shape gets: more when it is bigger, half in low detail. */
export function sidesFor(radius: number, detail: Detail): number {
  const high = Math.max(8, Math.min(32, Math.round(8 + radius * 40)));
  return isFine(detail) ? high : Math.max(5, Math.round(high / 2));
}

/** The sides given, half in low detail; else by its size. */
const sidesOf = (given: number | undefined, radius: number, detail: Detail) =>
  (given ? (isFine(detail) ? given : Math.max(3, Math.round(given / 2))) : sidesFor(radius, detail));

/** Profile corners sharper than this stay sharp, rad. */
const CREASE = (40 * Math.PI) / 180;

const quad = (a: Corner, b: Corner, c: Corner, d: Corner, more: Omit<Triangle, 'corners'> = {}): Triangle[] =>
  [{ corners: [a, b, c], ...more }, { corners: [a, c, d], ...more }];

function boxTriangles([w, h, l]: Vec3): Triangle[] {
  const [x, y, z] = [w / 2, h / 2, l / 2];
  // Each side as seen from outside: the way its picture's right and up run, and out. BOX_FACES' order.
  const sides: [Vec3, Vec3, Vec3][] = [
    [[0, 0, -z], [0, y, 0], [-x, 0, 0]], [[0, 0, z], [0, y, 0], [x, 0, 0]],
    [[x, 0, 0], [0, 0, -z], [0, -y, 0]], [[x, 0, 0], [0, 0, z], [0, y, 0]],
    [[x, 0, 0], [0, y, 0], [0, 0, -z]], [[-x, 0, 0], [0, y, 0], [0, 0, z]],
  ];
  return sides.flatMap(([r, u, o], face) => {
    const across = 2 * Math.hypot(...r), up = 2 * Math.hypot(...u);
    const corner = (s: number, t: number): Corner => ({
      p: [o[0] + r[0] * s + u[0] * t, o[1] + r[1] * s + u[1] * t, o[2] + r[2] * s + u[2] * t],
      uv: [((s + 1) / 2) * across, ((1 - t) / 2) * up],
    });
    const list = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
    if (dot(cross(r, u), o) < 0) list.reverse(); // wound so that it faces out
    return quad(list[0], list[1], list[2], list[3], { face });
  });
}

/**
 * A box with its edges rounded off: its sides stay flat, and a strip along each edge and a triangle at each
 * corner turn from one side's normal to the next's, which looks round for 44 triangles in all.
 */
function bevelledBox(size: Vec3, bevel: number): Triangle[] {
  const half = size.map((v) => v / 2) as Vec3, b = Math.min(bevel, ...half.map((v) => v * 0.98));
  /** The corner (signs s) of the side across axis k. */
  const at = (s: Vec3, k: number): { c: Corner; n: Vec3 } => {
    const p = s.map((v, i) => v * (half[i] - (i === k ? 0 : b))) as Vec3, n = [0, 0, 0] as Vec3;
    n[k] = s[k];
    const [u, v] = k === 0 ? [p[2] * -s[0], p[1]] : k === 1 ? [p[0], p[2] * s[1]] : [p[0] * s[2], p[1]];
    return { c: { p, uv: [u, -v] }, n };
  };
  const out: Triangle[] = [];
  const add = (list: { c: Corner; n: Vec3 }[], face: number) => {
    for (let i = 2; i < list.length; i++) {
      const t = [list[0], list[i - 1], list[i]];
      const facing = cross(sub(t[1].c.p, t[0].c.p), sub(t[2].c.p, t[0].c.p));
      if (dot(facing, t[0].n) + dot(facing, t[1].n) + dot(facing, t[2].n) < 0) t.reverse();
      out.push({ corners: [t[0].c, t[1].c, t[2].c], normals: [t[0].n, t[1].n, t[2].n], face });
    }
  };
  const signs = [-1, 1];
  const faceOf = (k: number, s: number) => k * 2 + (s > 0 ? 1 : 0); // BOX_FACES' order
  for (const k of [0, 1, 2]) {
    const [i, j] = [(k + 1) % 3, (k + 2) % 3];
    const corner = (sk: number, si: number, sj: number) => { const s = [0, 0, 0] as Vec3; s[k] = sk; s[i] = si; s[j] = sj; return s; };
    for (const s of signs) add([at(corner(s, -1, -1), k), at(corner(s, 1, -1), k), at(corner(s, 1, 1), k), at(corner(s, -1, 1), k)], faceOf(k, s));
    // The four edges along axis k, between the sides across i and across j.
    for (const si of signs) for (const sj of signs) add([at(corner(-1, si, sj), i), at(corner(1, si, sj), i), at(corner(1, si, sj), j), at(corner(-1, si, sj), j)], faceOf(i, si));
  }
  for (const x of signs) for (const y of signs) for (const z of signs) add([0, 1, 2].map((k) => at([x, y, z], k)), faceOf(1, y));
  return out;
}

const areaOf = (outline: readonly Vec2[]) =>
  outline.reduce((sum, p, i) => { const q = outline[(i + 1) % outline.length]; return sum + (p[0] * q[1] - q[0] * p[1]) / 2; }, 0);
const anticlockwise = (outline: readonly Vec2[]): Vec2[] => (areaOf(outline) < 0 ? [...outline].reverse() : [...outline]);

/** An outline (radius, y) turned about y. round: no corner of the outline stays sharp. flutes: how far in every other corner round it lies, as a share of the radius: its sides are flat then. arc: only from one heading to another. */
function latheTriangles(profile: readonly Vec2[], detail: Detail, given?: number, round = false, flutes = 0, arc?: Vec2): Triangle[] {
  const line = anticlockwise(profile), n = line.length;
  const widest = Math.max(...line.map((p) => p[0])), whole = 2 * Math.PI, turn = arc ? arc[1] - arc[0] : whole;
  const sides = given || !arc ? sidesOf(given, widest, detail) : Math.ceil(sidesOf(given, widest, detail) * turn / whole);
  const first = arc ? whole / 4 - arc[1] : 0; // a heading goes the other way round
  // From axis to axis, the side along the axis itself is not turned.
  const axis = line.findIndex((p, i) => p[0] === 0 && line[(i + 1) % n][0] === 0);
  const start = axis + 1, count = axis < 0 ? n : n - 1;
  const at = (i: number) => line[(start + i) % n];
  const angle = (i: number) => { const a = at(i), b = at(i + 1); return Math.atan2(b[1] - a[1], b[0] - a[0]); };
  const isSharp = (i: number) => { const t = angle(i) - angle(i + n - 1); return !round && Math.abs(Math.atan2(Math.sin(t), Math.cos(t))) > CREASE; };
  // The rounded surface each side of the outline is part of: a new one after each sharp corner.
  const bands: number[] = [0];
  for (let i = 1; i < count; i++) bands.push(bands[i - 1] + (isSharp(i) ? 1 : 0));
  // A ring that is not sharp where it starts: its last surface runs on into its first.
  const last = bands[count - 1];
  const joined = axis < 0 && !isSharp(0);
  const out: Triangle[] = [];
  let along = 0;
  for (let i = 0; i < count; i++) {
    const a = at(i), b = at(i + 1), next = along + Math.hypot(b[0] - a[0], b[1] - a[1]);
    const more = flutes ? {} : { smooth: joined && bands[i] === last ? 0 : bands[i] };
    const level = a[1] === b[1]; // an end, or a step: its picture lies flat on it
    const corner = (p: Vec2, k: number, v: number): Corner => {
      const t = first + (turn * (arc ? k : k % sides)) / sides;
      const r = k % 2 ? p[0] * (1 - flutes) : p[0];
      const point: Vec3 = [r * Math.cos(t), p[1], r * Math.sin(t)];
      return { p: point, uv: level ? [point[0], -point[2]] : [((turn * k) / sides) * widest, -v] };
    };
    for (let k = 0; k < sides; k++) {
      const a0 = corner(a, k, along), a1 = corner(a, k + 1, along), b0 = corner(b, k, next), b1 = corner(b, k + 1, next);
      if (a[0] === 0) out.push({ corners: [a0, b0, b1], ...more });
      else if (b[0] === 0) out.push({ corners: [a0, b0, a1], ...more });
      else out.push(...quad(a0, b0, b1, a1, more));
    }
    along = next;
  }
  if (arc) for (const [a, b, c] of triangulate(line)) {
    const end = (i: number, t: number, way: number): Corner => ({ p: [line[i][0] * Math.cos(t), line[i][1], line[i][0] * Math.sin(t)], uv: [way * line[i][0], -line[i][1]] });
    out.push({ corners: [end(a, first, 1), end(c, first, 1), end(b, first, 1)] }, { corners: [end(a, first + turn, -1), end(b, first + turn, -1), end(c, first + turn, -1)] });
  }
  return out;
}

/** A ball, an egg or its upper half. */
function ballTriangles({ radius, stretch, dome, sides }: SpherePart, detail: Detail): Triangle[] {
  const round = sidesOf(sides, radius, detail);
  const around = latheTriangles(dome ? [[0, 0], ...domeProfile(radius, round)] : circleProfile(radius, round), detail, sides, !dome);
  if (!stretch) return around;
  return around.map((t) => ({ ...t, corners: t.corners.map((c) => ({ ...c, p: c.p.map((v, k) => v * stretch[k]) as Vec3 })) as Triangle['corners'] }));
}

/** A quarter of a circle, from its widest up to the axis: steps small enough to look round. */
function domeProfile(radius: number, sides: number): Vec2[] {
  const n = Math.max(3, Math.round(sides / 4));
  return Array.from({ length: n + 1 }, (_, i): Vec2 => [i === n ? 0 : radius * Math.cos((Math.PI / 2) * (i / n)), radius * Math.sin((Math.PI / 2) * (i / n))]);
}

/** A half circle from axis to axis. */
function circleProfile(radius: number, sides: number): Vec2[] {
  const n = Math.max(3, Math.round(sides / 2));
  return Array.from({ length: n + 1 }, (_, i): Vec2 => {
    const t = -Math.PI / 2 + (Math.PI * i) / n;
    return [i === 0 || i === n ? 0 : radius * Math.cos(t), radius * Math.sin(t)];
  });
}

const cylinderProfile = (radius: number, top: number, height: number, hole?: number): Vec2[] =>
  hole ? [[hole, -height / 2], [radius, -height / 2], [top, height / 2], [hole, height / 2]] : [[0, -height / 2], [radius, -height / 2], ...(top > 0 ? [[top, height / 2] as Vec2] : []), [0, height / 2]];

/** A tube's corners round each point of its path, and how far along it that is, m. */
function tubeRings(part: TubePart, detail: Detail): { rings: Vec3[][]; lengths: number[] } {
  const { path } = part, radii = radiiAlong(part), n = path.length, sides = sidesOf(part.sides, Math.max(...radii), detail);
  const ways = path.slice(1).map((p, i) => normalize(sub(p, path[i])));
  const less = (a: Vec3, b: Vec3, k: number): Vec3 => [a[0] - b[0] * k, a[1] - b[1] * k, a[2] - b[2] * k];
  // The first ring is square across. At a bend the bar is cut along the plane halfway round it,
  // and the next stretch starts from the same cut, so it keeps its thickness and does not twist.
  // The offsets are those of a bar as thick as its start all along.
  const side = normalize(cross(ways[0], Math.abs(ways[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), up = cross(ways[0], side);
  let offsets = Array.from({ length: sides }, (_, i): Vec3 => {
    const c = Math.cos((2 * Math.PI * i) / sides) * radii[0], s = Math.sin((2 * Math.PI * i) / sides) * radii[0];
    return [side[0] * c + up[0] * s, side[1] * c + up[1] * s, side[2] * c + up[2] * s];
  });
  const rings: Vec3[][] = [];
  const lengths: number[] = [];
  path.forEach((p, i) => {
    lengths.push(i ? lengths[i - 1] + Math.hypot(...sub(p, path[i - 1])) : 0);
    const bend = i > 0 && i < n - 1;
    if (bend) {
      const before = ways[i - 1], after = ways[i];
      const cut = normalize([before[0] + after[0], before[1] + after[1], before[2] + after[2]]);
      offsets = offsets.map((o) => less(o, before, dot(o, cut) / dot(before, cut)));
    }
    rings.push(offsets.map((o) => less(p, o, -radii[i] / radii[0])));
    if (bend) offsets = offsets.map((o) => less(o, ways[i], dot(o, ways[i])));
  });
  return { rings, lengths };
}

/** Which of a tube's two ends, its first and its last, nobody sees. */
type HiddenEnds = [boolean, boolean];

/**
 * The ends of a tree's tubes that are wholly inside another of its tubes in the same level, or in the ground, in every
 * copy: a branch's in the trunk, a root's tip. Only a tree's: it stands in the ground, and nothing of it moves on its own.
 */
function hiddenEnds({ parts, placing }: Pick<Model, 'parts'> & Partial<Pick<Model, 'placing'>>, detail: Detail): Map<ModelPart, HiddenEnds> {
  const hidden = new Map<ModelPart, HiddenEnds>();
  if (placing?.surface !== 'tree') return hidden;
  const tubes: { part: TubePart; path: Vec3[]; radii: number[]; ends: [Vec3[], Vec3[]] }[] = [];
  const walk = (list: readonly ModelPart[], parent: Frame) => {
    for (const part of list) {
      if (!isIn(part, detail) || part.seen) continue;
      for (const { frame } of copiesOf(part, parent)) {
        if (part.shape === 'group') walk(part.parts, frame);
        if (part.shape !== 'tube' || part.hole) continue;
        const { rings } = tubeRings(part, detail), placed = (list: Vec3[]) => list.map((p) => placePoint(frame, p));
        // As far from its middle as its flat sides are, not its corners.
        const flat = Math.cos(Math.PI / rings[0].length);
        tubes.push({ part, path: placed(part.path), radii: radiiAlong(part).map((r) => r * flat), ends: [placed(rings[0]), placed(rings[rings.length - 1])] });
      }
    }
  };
  walk(parts, MODEL_FRAME);
  const isInside = (p: Vec3, { path, radii }: typeof tubes[number]) => path.slice(1).some((to, i) => {
    const way = sub(to, path[i]), from = sub(p, path[i]), t = dot(from, way) / dot(way, way);
    return t >= 0 && t <= 1 && Math.hypot(...sub(from, scale(way, t))) < radii[i] + (radii[i + 1] - radii[i]) * t;
  });
  for (const tube of tubes) {
    const [first, last] = tube.ends.map((ring) => ring.every((p) => p[1] <= 0) || tubes.some((other) => other !== tube && ring.every((p) => isInside(p, other))));
    const before = hidden.get(tube.part) ?? [true, true];
    hidden.set(tube.part, [before[0] && first, before[1] && last]);
  }
  return hidden;
}

/** picture: how wide its texture is, m: it goes a whole number of times round, so that no seam shows. hidden: the ends to leave open. */
function tubeTriangles(part: TubePart, detail: Detail, picture?: number, hidden: HiddenEnds = [false, false]): Triangle[] {
  const { path, hole } = part, radii = radiiAlong(part), widest = Math.max(...radii), n = path.length, girth = 2 * Math.PI * widest;
  const { rings, lengths } = tubeRings(part, detail), sides = rings[0].length;
  const wide = picture ? Math.max(1, Math.round(girth / picture)) * picture / (2 * Math.PI) : widest;
  const out: Triangle[] = [];
  const corner = (ring: number, k: number): Corner => ({ p: rings[ring][k % sides], uv: [((2 * Math.PI * k) / sides) * wide, -lengths[ring]] });
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < sides; k++) out.push(...quad(corner(i, k), corner(i, k + 1), corner(i + 1, k + 1), corner(i + 1, k), { smooth: 0 }));
  }
  if (hole) {
    // A pipe: the same rings nearer the middle, seen from inside, and a rim at either end.
    const inner = (ring: number, k: number): Corner => {
      const { p, uv } = corner(ring, k), c = path[ring], share = hole / radii[ring];
      return { p: [c[0] + (p[0] - c[0]) * share, c[1] + (p[1] - c[1]) * share, c[2] + (p[2] - c[2]) * share], uv: [uv[0] * share, uv[1]] };
    };
    for (let k = 0; k < sides; k++) {
      for (let i = 0; i < n - 1; i++) out.push(...quad(inner(i, k + 1), inner(i, k), inner(i + 1, k), inner(i + 1, k + 1), { smooth: 1 }));
      out.push(...quad(corner(0, k + 1), corner(0, k), inner(0, k), inner(0, k + 1), {}), ...quad(corner(n - 1, k), corner(n - 1, k + 1), inner(n - 1, k + 1), inner(n - 1, k), {}));
    }
    return out;
  }
  const cap = (ring: number, k: number): Corner => {
    const t = (2 * Math.PI * k) / sides;
    return { p: rings[ring][k], uv: [Math.cos(t) * radii[ring], Math.sin(t) * radii[ring]] };
  };
  for (let k = 1; k + 1 < sides; k++) {
    if (!hidden[0]) out.push({ corners: [cap(0, 0), cap(0, k + 1), cap(0, k)] });
    if (!hidden[1]) out.push({ corners: [cap(n - 1, 0), cap(n - 1, k), cap(n - 1, k + 1)] });
  }
  return out;
}

/** An anticlockwise outline cut into triangles (their corners' numbers), by clipping its ears. */
export function triangulate(outline: readonly Vec2[]): [number, number, number][] {
  const left = outline.map((_, i) => i);
  const side = (a: Vec2, b: Vec2, c: Vec2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const out: [number, number, number][] = [];
  while (left.length > 2) {
    const n = left.length;
    const around = (i: number) => [left[(i + n - 1) % n], left[i], left[(i + 1) % n]] as [number, number, number];
    const turnAt = (i: number) => { const [a, b, c] = around(i); return side(outline[a], outline[b], outline[c]); };
    const isEar = (i: number) => {
      const corners = around(i), [a, b, c] = corners.map((k) => outline[k]);
      return turnAt(i) > 0 && left.every((k) => corners.includes(k)
        || side(a, b, outline[k]) < 0 || side(b, c, outline[k]) < 0 || side(c, a, outline[k]) < 0);
    };
    let i = left.findIndex((_, j) => isEar(j));
    if (i >= 0) out.push(around(i));
    else i = left.findIndex((_, j) => turnAt(j) === 0); // a point left over along a straight side
    if (i < 0) break;
    left.splice(i, 1);
  }
  return out;
}

function plateTriangles({ outline, thickness }: PlatePart): Triangle[] {
  const line = anticlockwise(outline), z = thickness / 2;
  const corner = (i: number, front: number): Corner => ({ p: [line[i][0], line[i][1], front * z], uv: [-front * line[i][0], -line[i][1]] });
  const out = triangulate(line).flatMap(([a, b, c]): Triangle[] => [
    { corners: [corner(a, 1), corner(b, 1), corner(c, 1)] }, { corners: [corner(a, -1), corner(c, -1), corner(b, -1)] },
  ]);
  let along = 0;
  line.forEach((p, i) => {
    const q = line[(i + 1) % line.length], next = along + Math.hypot(q[0] - p[0], q[1] - p[1]);
    const edge = (c: Vec2, front: number, u: number): Corner => ({ p: [c[0], c[1], front * z], uv: [u, (1 - front) * z] });
    out.push(...quad(edge(p, -1, along), edge(q, -1, next), edge(q, 1, next), edge(p, 1, along)));
    along = next;
  });
  return out;
}

/**
 * A closed body through rings of as many points each. smooth: the rounded surface that the strip
 * between two rings, from one point of them to the next, is part of; undefined: flat. pairs: a
 * ring's end is filled between its two halves (a wing's upper and lower side), else from a corner.
 */
function skin(rings: readonly Vec3[][], smooth: (stretch: number, side: number) => number | undefined, pairs: boolean): Triangle[] {
  const n = rings[0].length, out: Triangle[] = [];
  const flat = (p: Vec3): Corner => ({ p, uv: [p[0], -p[1]] });
  const around = rings.map((ring) => ring.reduce<number[]>((sum, p, i) => [...sum, sum[i] + Math.hypot(...sub(ring[(i + 1) % n], p))], [0]));
  let along = 0;
  for (let s = 0; s + 1 < rings.length; s++) {
    const next = along + Math.hypot(...sub(rings[s + 1][0], rings[s][0]));
    const corner = (ring: number, i: number): Corner => ({ p: rings[ring][i % n], uv: [around[ring][i], ring === s ? along : next] });
    for (let i = 0; i < n; i++) out.push(...quad(corner(s, i), corner(s, i + 1), corner(s + 1, i + 1), corner(s + 1, i), { smooth: smooth(s, i) }));
    along = next;
  }
  const end = (ring: readonly Vec3[]): Triangle[] => {
    const c = ring.map(flat);
    if (!pairs) return c.slice(2).map((p, i) => ({ corners: [c[0], c[i + 1], p] }));
    return Array.from({ length: n / 2 - 1 }, (_, i) => quad(c[i], c[i + 1], c[n - 2 - i], c[n - 1 - i])).flat();
  };
  out.push(...end(rings[0]).map((t): Triangle => ({ ...t, corners: [t.corners[0], t.corners[2], t.corners[1]] })), ...end(rings[rings.length - 1]));
  const found = out.filter(({ corners: [a, b, c] }) => Math.hypot(...cross(sub(b.p, a.p), sub(c.p, a.p))) > 1e-11);
  // Whichever way the rings run, the triangles face out: they close in a volume above nothing.
  const volume = found.reduce((v, { corners: [a, b, c] }) => v + dot(a.p, cross(b.p, c.p)), 0);
  return volume > 0 ? found : found.map((t) => ({ ...t, corners: [t.corners[0], t.corners[2], t.corners[1]] }));
}

/** A wing, cut along its span where a control starts or ends, and there into what is fixed and what moves. */
function wingTriangles(part: WingPart, detail: Detail): Triangle[] {
  const { span, chord, tipChord = chord, sweep = 0, airfoil, thicknessRatio = THICKNESS_RATIO, inside = 0, controls = [] } = part;
  const points = isFine(detail) ? 20 : 8;
  const ring = (outline: readonly Vec2[], u: number) => {
    const c = chord + (tipChord - chord) * u;
    return outline.map(([x, y]): Vec3 => [u * span, y * c, (0.25 - x) * c - sweep * u]);
  };
  const cuts = [...new Set([0, ...(isFine(detail) ? [inside / span] : []), 1, ...controls.flatMap((c) => [c.from, c.to])])].sort((a, b) => a - b);
  return cuts.slice(1).flatMap((to, i) => {
    const from = cuts[i], control = controls.find((c) => c.from <= from && c.to >= to);
    const more = { outer: controls.some((c) => c.kind === 'aileron' && c.from <= from), inside: to * span <= inside + 1e-9 };
    const piece = (a: number, b: number, moves?: WingControl) => {
      const outline = airfoilOutline(airfoil, thicknessRatio, points, a, b), back = outline.length / 2 - 1;
      // The upper and lower side round the leading edge are one surface; a cut or the trailing edge is flat.
      const smooth = (_: number, side: number) => (side === back || (side === outline.length - 1 && a > 0) ? undefined : 0);
      return skin([ring(outline, from), ring(outline, to)], smooth, true).map((t): Triangle => ({ ...t, ...(moves ? { control: moves, material: moves.material } : more) }));
    };
    return control ? [...piece(0, 1 - control.chord), ...piece(1 - control.chord, 1, control)] : piece(0, 1);
  });
}

/** A control of a wing standing in a frame, and where it turns: half way up the wing's thickness. */
function movingOf(part: WingPart, control: WingControl, frame: Frame): Moving {
  const { span, chord, tipChord = chord, sweep = 0, airfoil, thicknessRatio = THICKNESS_RATIO } = part;
  const outline = airfoilOutline(airfoil, thicknessRatio, 8, 1 - control.chord, 1), middle = (outline[0][1] + outline[outline.length - 1][1]) / 2;
  const hinge = (u: number) => {
    const c = chord + (tipChord - chord) * u;
    return placePoint(frame, [u * span, middle * c, (control.chord - 0.75) * c - sweep * u]);
  };
  const side = control.kind === 'aileron' || control.kind === 'flap' ? (frame.axes[0][0] < 0 ? '_L' : '_R') : '';
  // An elevator's halves turn as one, so about a line straight across.
  if (control.kind === 'elevator') return { name: control.kind, at: hinge(control.from), axis: [1, 0, 0] };
  return { name: control.kind + side, at: hinge(control.from), axis: normalize(sub(hinge(control.to), hinge(control.from))) };
}

function loftTriangles({ sections }: LoftPart, detail: Detail): Triangle[] {
  const square = sections.every((s) => s.round === 0), steps = square ? 0 : isFine(detail) ? 6 : 2;
  const ring = ({ z, width, height, y = 0, round = 0.5 }: LoftSection) => {
    const r = (Math.min(width, height) / 2) * round;
    return [[1, 1], [-1, 1], [-1, -1], [1, -1]].flatMap(([sx, sy], k) => Array.from({ length: steps + 1 }, (_, i): Vec3 => {
      const t = (Math.PI / 2) * (k + (steps ? i / steps : 0));
      return [sx * (width / 2 - r) + r * Math.cos(t), y + sy * (height / 2 - r) + r * Math.sin(t), z];
    }));
  };
  // A new surface where the body's line bends sharply.
  const slopes = sections.slice(1).map((b, i) => {
    const a = sections[i], l = Math.abs(b.z - a.z), dy = (b.y ?? 0) - (a.y ?? 0);
    return [(b.width - a.width) / 2, dy + (b.height - a.height) / 2, dy - (b.height - a.height) / 2].map((d) => Math.atan2(d, l));
  });
  const bands = [0];
  for (let i = 1; i < slopes.length; i++) bands.push(bands[i - 1] + (slopes[i].some((a, k) => Math.abs(a - slopes[i - 1][k]) > CREASE) ? 1 : 0));
  return skin(sections.map(ring), (stretch, side) => bands[stretch] * 4 + (square ? side : 0), false);
}

/** picture: how wide the texture of its material is, m. hidden: a tube's ends to leave open. */
function shapeTriangles(part: ShapePart, detail: Detail, picture?: number, hidden?: HiddenEnds): Triangle[] {
  switch (part.shape) {
    case 'box': return part.bevel && isFine(detail) ? bevelledBox(part.size, part.bevel) : boxTriangles(part.size);
    case 'mesh': return boxTriangles(part.size); // without its piece at hand
    case 'cylinder': return latheTriangles(cylinderProfile(part.radius, part.topRadius ?? part.radius, part.height, part.hole), detail, part.sides, false, detail === 'high' || detail === 'ultra' ? part.flutes : undefined);
    case 'sphere': return ballTriangles(part, detail);
    case 'lathe': return latheTriangles(part.profile, detail, part.sides, false, 0, part.arc);
    case 'tube': return tubeTriangles(part, detail, picture, hidden);
    case 'plate': return plateTriangles(part);
    case 'wing': return wingTriangles(part, detail);
    case 'loft': return loftTriangles(part, detail);
    case 'foliage': return leafQuads(part, detail).flatMap(([a, b, c, d]) => ([[a, b, c], [a, c, d]] as const).map(([p, q, r]): Triangle => ({ corners: [p, q, r], normals: [p.n, q.n, r.n] })));
  }
}

/** Each triangle's three normals: its own, or shared with the rounded surface it is part of. */
function normalsOf(triangles: readonly Triangle[]): Vec3[][] {
  const flat = triangles.map(({ corners: [a, b, c] }) => normalize(cross(sub(b.p, a.p), sub(c.p, a.p))));
  /** A triangle counts by its angle at the corner, so how a side is cut in two does not matter. */
  const angleAt = ({ corners }: Triangle, k: number) => {
    const p = corners[k].p, a = normalize(sub(corners[(k + 1) % 3].p, p)), b = normalize(sub(corners[(k + 2) % 3].p, p));
    return Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
  };
  const points = new Rows(4), sums: Vec3[] = [];
  /** Each corner's point of its rounded surface, 3 a triangle. */
  const at = new Int32Array(triangles.length * 3);
  triangles.forEach((t, i) => {
    if (t.smooth === undefined) return;
    t.corners.forEach((c, k) => {
      const point = at[i * 3 + k] = points.number([t.smooth!], c.p), s = sums[point] ??= [0, 0, 0], w = angleAt(t, k);
      for (let axis = 0; axis < 3; axis++) s[axis] += flat[i][axis] * w;
    });
  });
  return triangles.map((t, i) => t.normals ?? t.corners.map((_, k) => normalize(t.smooth === undefined ? flat[i] : sums[at[i * 3 + k]])));
}

/** A mesh being filled: equal vertices are stored once. */
class Filling {
  readonly mesh: PartMesh;
  private seen?: Rows;
  constructor(part: string, material: string, more: Pick<PartMesh, 'moving' | 'piece' | 'seen'>) {
    this.mesh = { part, material, ...more, positions: [], normals: [], uvs: [], indices: [] };
  }
  add(p: Vec3, normal: Vec3, uv: Vec2, color?: Vec3) {
    const withColor = color !== undefined || this.mesh.colors !== undefined;
    const seen = (this.seen ??= new Rows(withColor ? 11 : 8));
    const c = withColor ? (color ?? [1, 1, 1] as Vec3) : undefined;
    const known = seen.count, i = c ? seen.number(p, normal, uv, c) : seen.number(p, normal, uv);
    if (i === known) {
      this.mesh.positions.push(...p);
      this.mesh.normals.push(...normal);
      this.mesh.uvs.push(...uv);
      if (c) (this.mesh.colors ??= []).push(...c);
    }
    this.mesh.indices.push(i);
  }
}

/** A piece stretched to a size, with its own normals. */
function pieceTriangles({ positions, normals, uvs, indices }: Piece, size: Vec3): { triangles: Triangle[]; normals: Vec3[][] } {
  const three = (list: number[], i: number): Vec3 => [list[i * 3], list[i * 3 + 1], list[i * 3 + 2]];
  const corners = Array.from({ length: positions.length / 3 }, (_, i): Corner => ({ p: three(positions, i).map((v, k) => v * size[k]) as Vec3, uv: [uvs[i * 2], uvs[i * 2 + 1]] }));
  const turned = corners.map((_, i) => normalize(three(normals, i)));
  const of = <T>(list: readonly T[], t: number) => [list[indices[t * 3]], list[indices[t * 3 + 1]], list[indices[t * 3 + 2]]] as [T, T, T];
  const count = indices.length / 3;
  return { triangles: Array.from({ length: count }, (_, t) => ({ corners: of(corners, t) })), normals: Array.from({ length: count }, (_, t) => of(turned, t)) };
}

/** Every control's hinge, by its name in the game. */
function hingesOf(parts: readonly ModelPart[], parent: Frame, out = new Map<string, Moving>()): Map<string, Moving> {
  for (const part of parts) for (const { frame } of copiesOf(part, parent)) {
    if (part.shape === 'group') hingesOf(part.parts, frame, out);
    else if (part.shape === 'wing') for (const c of part.controls ?? []) { const m = movingOf(part, c, frame); if (!out.has(m.name)) out.set(m.name, m); }
  }
  return out;
}

/** How many triangles are drawn of each part with all its copies (none of what is never seen), by its id ('group/part'); a group, all in it; '', the model. wanted, pieces: as modelMeshes. */
export function trianglesOf(model: Pick<Model, 'parts'> & Partial<Pick<Model, 'placing'>>, wanted: Detail, pieces?: Pieces): Map<string, number> {
  const detail = levelFor(wanted, levelsOf(model));
  const out = new Map<string, number>(), hidden = hiddenEnds(model, detail);
  const walk = (parts: readonly ModelPart[], group: string, copies: number): number => parts.reduce((sum, part) => {
    if (!isIn(part, detail) || part.seen === 'never') return sum;
    const id = group + part.id, all = copies * copiesOf(part, MODEL_FRAME).length;
    const piece = part.shape === 'mesh' ? pieces?.get(part.piece) : undefined;
    const n = part.shape === 'group' ? walk(part.parts, `${id}/`, all) : all * (piece ? piece.indices.length / 3 : shapeTriangles(part, detail, undefined, hidden.get(part)).length);
    out.set(id, n);
    return sum + n;
  }, 0);
  out.set('', walk(model.parts, '', 1));
  return out;
}

/**
 * The model's triangles: a mesh per part and material (and per moving part), parts in the file's
 * order. wanted: the level of detail, or the nearest it has (levelFor). pieces: what its mesh parts look like; without them they are boxes, as all that is
 * measured takes them.
 */
export function modelMeshes(model: Pick<Model, 'materials' | 'parts'> & Partial<Pick<Model, 'placing'>>, wanted: Detail, pieces?: Pieces): PartMesh[] {
  const detail = levelFor(wanted, levelsOf(model));
  const hidden = hiddenEnds(model, detail);
  let hinges: Map<string, Moving> | undefined;
  /** The control a part turns with: the one on its own side. */
  const hingeAt = (kind: WingControl['kind'], x: number) => {
    hinges ??= hingesOf(model.parts, MODEL_FRAME);
    return hinges.get(kind) ?? hinges.get(`${kind}_${x < 0 ? 'L' : 'R'}`);
  };
  /** Each copy of a rotor is its own. */
  let rotors = 0;
  const turnsBy: Partial<Record<PartRole, (frame: Frame) => Moving>> = {
    propeller: ({ at }) => ({ name: 'prop', at, axis: [0, 0, -1] }),
    rotor: ({ at, axes }) => ({ name: `prop_${rotors++}`, at, axis: axes[1] }),
    tailRotor: ({ at, axes }) => ({ name: 'tail_rotor', at, axis: axes[1] }),
    camera: ({ at }) => ({ name: 'outside_camera', at, axis: [1, 0, 0] }),
  };
  const out = new Map<string, Filling>();
  const fillingFor = (part: string, material: string, more: Pick<PartMesh, 'moving' | 'piece' | 'seen'>) => {
    const key = `${part}|${material}|${more.moving?.name ?? more.piece ?? more.seen ?? ''}`;
    const filling = out.get(key) ?? new Filling(part, material, more);
    out.set(key, filling);
    return filling;
  };
  const walk = (parts: readonly ModelPart[], parent: Frame, group: string, prop: Moving | undefined, by: PartSeen | undefined) => {
    for (const part of parts) {
      if (!isIn(part, detail)) continue;
      const id = group + part.id, copies = copiesOf(part, parent);
      const seen = part.seen ?? by;
      const spins = (frame: Frame): Moving | undefined => ((part.role && turnsBy[part.role]?.(frame)) ?? (part.moves ? hingeAt(part.moves, frame.at[0]) : prop));
      if (part.shape === 'group') {
        for (const { frame } of copies) walk(part.parts, frame, `${id}/`, spins(frame), seen);
        continue;
      }
      const piece = part.shape === 'mesh' ? pieces?.get(part.piece) : undefined;
      const paints = [part.material].flat(), faces = part.shape === 'box' ? part.faces : undefined;
      const plain = piece ? undefined : shapeTriangles(part, detail, model.materials[paints[0]].texture?.size, hidden.get(part));
      const { triangles, normals } = piece && part.shape === 'mesh' ? pieceTriangles(piece, part.size) : { triangles: plain!, normals: normalsOf(plain!) };
      for (const { frame, copy } of copies) {
        const turn: Frame = { ...frame, at: [0, 0, 0] };
        const moving = new Map<WingControl | undefined, Moving | undefined>([[undefined, spins(frame)]]);
        if (part.shape === 'wing') for (const c of part.controls ?? []) moving.set(c, movingOf(part, c, frame));
        const side = frame.axes[0][0] < 0 ? 'L' : 'R';
        triangles.forEach((t, i) => {
          const material = t.material ?? (t.face === undefined ? undefined : faces?.[BOX_FACES[t.face]]) ?? paints[copy % paints.length];
          const move = moving.get(t.control), wingPiece = part.role === 'wing' && !t.control && !t.inside ? `${side}_${t.outer ? 'outer' : 'inner'}` : undefined;
          const filling = fillingFor(id, material, { ...(move ? { moving: move } : {}), ...(wingPiece ? { piece: wingPiece } : {}), ...(t.inside ? { seen: 'outside' as const } : seen ? { seen } : {}) }), size = piece || part.shape === 'foliage' ? 1 : model.materials[material].texture?.size ?? 1;
          // A mirrored copy turns the triangles inside out: wound the other way round.
          for (const k of frame.mirrored ? [0, 2, 1] : [0, 1, 2]) {
            const { p, uv, c } = t.corners[k];
            filling.add(placePoint(frame, p), placePoint(turn, normals[i][k]), [uv[0] / size, uv[1] / size], c);
          }
        });
      }
    }
  };
  walk(model.parts, MODEL_FRAME, '', undefined, undefined);
  return [...out.values()].map((f) => f.mesh);
}
