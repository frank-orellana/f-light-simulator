// A model's collision boxes and size, from its parts. Each solid part is one box, with the shape of what
// is solid in it when that is not all of it (solidShape.ts): a round post, a ball, a wing. A tube has
// one a stretch, a lathe or a loft as few as follow it, and a solid group one around everything in it.
// Detail never changes them.
import { sub, type Vec3 } from '../math.ts';
import type { PropBox } from '../props.ts';
import { mirroredShape, type ShapeEnd, type SolidShape } from '../solidShape.ts';
import { anglesOf, applyAxes, axesOf, type Axes } from '../turn.ts';
import { airfoilOutline, THICKNESS_RATIO } from './airfoil.ts';
import { radiiAlong, type ModelPart, type ShapePart, type SpherePart, type Vec2 } from './model.ts';
import { copiesOf, MODEL_FRAME, placePoint, type Frame } from './place.ts';

export interface Bounds { min: Vec3; max: Vec3 }

function boundsOf(points: readonly Vec3[]): Bounds {
  const pick = (f: (...v: number[]) => number) => [0, 1, 2].map((k) => f(...points.map((p) => p[k]))) as Vec3;
  return { min: pick(Math.min), max: pick(Math.max) };
}

const range = (points: readonly Vec2[], k: 0 | 1): [number, number] => [Math.min(...points.map((p) => p[k])), Math.max(...points.map((p) => p[k]))];

/** A ball's half sizes along its axes. */
const radiiOf = ({ radius, stretch = [1, 1, 1] }: SpherePart) => stretch.map((v) => v * radius) as Vec3;

/** A shape's size in its own frame: the true round one, not its triangles'. */
function shapeBounds(part: ShapePart): Bounds {
  const round = (r: number, y0: number, y1: number): Bounds => ({ min: [-r, y0, -r], max: [r, y1, r] });
  switch (part.shape) {
    case 'box': case 'mesh': return { min: part.size.map((v) => -v / 2) as Vec3, max: part.size.map((v) => v / 2) as Vec3 };
    case 'cylinder': return round(Math.max(part.radius, part.topRadius ?? 0), -part.height / 2, part.height / 2);
    case 'sphere': { const [x, y, z] = radiiOf(part); return { min: [-x, part.dome ? 0 : -y, -z], max: [x, y, z] }; }
    case 'lathe': {
      const [r0, r1] = range(part.profile, 0), [y0, y1] = range(part.profile, 1);
      if (!part.arc) return round(r1, y0, y1);
      // Its two ends, and where it is widest to the front, back and sides on the way.
      const [from, to] = part.arc, quarter = Math.PI / 2, turns = [from, to];
      for (let k = Math.ceil(from / quarter); k * quarter < to; k++) turns.push(k * quarter);
      return boundsOf(turns.flatMap((h) => [r0, r1].flatMap((r) => [y0, y1].map((y): Vec3 => [r * Math.sin(h), y, r * Math.cos(h)]))));
    }
    case 'plate': {
      const [x0, x1] = range(part.outline, 0), [y0, y1] = range(part.outline, 1);
      return { min: [x0, y0, -part.thickness / 2], max: [x1, y1, part.thickness / 2] };
    }
    case 'wing': {
      const { span, chord, tipChord = chord, sweep = 0 } = part, outline = airfoilOutline(part.airfoil, part.thicknessRatio ?? THICKNESS_RATIO, 20);
      return boundsOf([[0, chord, 0] as const, [span, tipChord, sweep] as const].flatMap(([x, c, back]) => outline.map(([u, y]): Vec3 => [x, y * c, (0.25 - u) * c - back])));
    }
    case 'loft': return boundsOf(part.sections.flatMap(({ z, width, height, y = 0 }) => [-0.5, 0.5].map((s): Vec3 => [s * width, y + s * height, z])));
    case 'foliage': return boundsOf(part.clumps.flatMap(([x, y, z, r]): Vec3[] => [[x - r, y - r, z - r], [x + r, y + r, z + r]]));
    case 'tube': {
      const radii = radiiAlong(part);
      return boundsOf(part.path.slice(1).flatMap((b, i) => {
        // Each stretch's round ends, square across it.
        const a = part.path[i], d = sub(b, a), l = Math.hypot(...d);
        const reach = d.map((v) => Math.sqrt(Math.max(0, 1 - (v / l) ** 2)));
        return [a, b].flatMap((p, end) => [-1, 1].map((s) => p.map((v, k) => v + s * reach[k] * radii[i + end]) as Vec3));
      }));
    }
  }
}

const cornersOf = ({ min, max }: Bounds): Vec3[] =>
  [min[0], max[0]].flatMap((x) => [min[1], max[1]].flatMap((y) => [min[2], max[2]].map((z): Vec3 => [x, y, z])));

/** The size of a list of parts with all their copies, in the frame they are in. */
function partsBounds(parts: readonly ModelPart[]): Bounds {
  return boundsOf(parts.flatMap((part) => {
    const own = cornersOf(part.shape === 'group' ? partsBounds(part.parts) : shapeBounds(part));
    return copiesOf(part, MODEL_FRAME).flatMap((c) => own.map((p) => placePoint(c.frame, p)));
  }));
}

/** The box around the whole model. A turned round part may count a little larger than it is. */
export const modelBounds = (model: { parts: readonly ModelPart[] }): Bounds => partsBounds(model.parts);

/** Without the last digits' noise. */
const tidy = (v: number) => Math.round(v * 1e9) / 1e9 + 0;

function boxIn(frame: Frame, at: Vec3, size: Vec3, shape?: SolidShape, turn: Axes = MODEL_FRAME.axes): PropBox {
  let axes = turn.map((a) => applyAxes(frame.axes, a)) as Axes;
  // A box is the same mirrored: with one axis turned round, its frame is no longer a reflection.
  if (frame.mirrored) axes = [axes[0].map((v) => -v) as Vec3, axes[1], axes[2]];
  const { heading, pitch, roll } = anglesOf(axes);
  return {
    at: placePoint(frame, at).map(tidy) as Vec3, size: size.map(tidy) as Vec3,
    ...(heading ? { heading } : {}), ...(pitch ? { pitch } : {}), ...(roll ? { roll } : {}),
    ...(shape ? { shape: frame.mirrored ? mirroredShape(shape) : shape } : {}),
  };
}

/** Something along an axis: where, its middle and its half size there, as a shape's ends have them. */
interface Station { t: number; at: Vec2; half: Vec2; hole?: Vec2 }

/** The stretches that follow stations with steps between them no farther off than stray, m, as few as reach. */
function stretches(stations: readonly Station[], stray: number): [Station, Station][] {
  const out: [Station, Station][] = [];
  const fits = (a: Station, b: Station, between: readonly Station[]) => between.every((s) => {
    const k = b.t > a.t ? (s.t - a.t) / (b.t - a.t) : 0;
    return [0, 1].every((i) => Math.abs(a.at[i] + (b.at[i] - a.at[i]) * k - s.at[i]) + Math.abs(a.half[i] + (b.half[i] - a.half[i]) * k - s.half[i]) <= stray);
  });
  for (let i = 0; i < stations.length - 1;) {
    let j = i + 1;
    while (j + 1 < stations.length && fits(stations[i], stations[j + 1], stations.slice(i + 1, j + 1))) j++;
    if (stations[j].t - stations[i].t > 1e-6) out.push([stations[i], stations[j]]); // else a step across
    i = j;
  }
  return out;
}

/** Two stations as a box and the shape in it. */
function stretch(frame: Frame, along: 0 | 1 | 2, [a, b]: readonly [Station, Station], round: boolean): PropBox {
  const i = along === 0 ? 1 : 0, j = along === 2 ? 1 : 2, at: Vec3 = [0, 0, 0], size: Vec3 = [0, 0, 0];
  at[along] = (a.t + b.t) / 2;
  size[along] = b.t - a.t;
  for (const [n, axis] of [[0, i], [1, j]] as const) {
    const lo = Math.min(a.at[n] - a.half[n], b.at[n] - b.half[n]), hi = Math.max(a.at[n] + a.half[n], b.at[n] + b.half[n]);
    at[axis] = (lo + hi) / 2;
    size[axis] = hi - lo;
  }
  const end = (s: Station): ShapeEnd => ({ at: [tidy(s.at[0] - at[i]), tidy(s.at[1] - at[j])], half: [tidy(s.half[0]), tidy(s.half[1])], ...(s.hole ? { hole: [tidy(s.hole[0]), tidy(s.hole[1])] as const } : {}) });
  const same = !round && [0, 1].every((n) => Math.abs(a.at[n] - b.at[n]) + Math.abs(a.half[n] - b.half[n]) < 1e-9);
  return boxIn(frame, at, size, same ? undefined : { along, ...(round ? { round } : {}), ends: [end(a), end(b)] });
}

/** How far a lathe or a loft may be from its few stretches: this share of its half width, m. */
const STRAY = 0.06;
/** And a plate, or a lathe that is not turned all round, as a share of its longer side. */
const PLATE_STRAY = 0.01;
/** A loft with corners rounder than this is an ellipse across, else a box. */
const ROUND = 0.75;

/** A hole of a smaller radius than this is closed: nothing flies into it, m. */
const LEAST_HOLE = 0.05;

/** A lathe as round stretches up its axis: hollow where its profile leaves it open (a ring, a bowl), with what stands in the opening apart. */
function turnedRuns(profile: readonly Vec2[]): [Station, Station][] {
  const stray = range(profile, 0)[1] * STRAY;
  const all = runsOf(profile.map(([r, y]): Vec2 => [y, r]), 0).flatMap((run) => stretches(run, stray)).map((two) => two.map((s): Station => {
    const out = s.at[0] + s.half[0], hole = Math.max(0, s.at[0] - s.half[0]);
    return { t: s.t, at: [0, 0], half: [out, out], hole: [hole, hole] };
  }) as [Station, Station]);
  const open = (two: readonly Station[]) => Math.max(...two.map((s) => s.hole![0])) >= LEAST_HOLE;
  const solid = all.map((two) => (open(two) ? two : two.map(({ hole: _, ...s }) => s) as [Station, Station]));
  // What is within one that was closed is in it already.
  return solid.filter((two, i) => !solid.some((o, j) => j !== i && !o[0].hole && o[0].t <= two[0].t + 1e-9 && o[1].t >= two[1].t - 1e-9
    && two.every((s, k) => all[j][k].hole![0] > 0 && s.half[0] <= Math.max(...all[j].map((h) => h.hole![0])) + stray)));
}

/** The most one straight piece of a lathe's arc turns, rad. */
const ARC_STEP = Math.PI / 18;

/** A lathe turned only part of the way: upright pieces side by side along its arc, each its place there and its shape across. */
function arcPieces(profile: readonly Vec2[], [from, to]: Vec2): { heading: number; two: [Station, Station] }[] {
  const count = Math.ceil((to - from) / ARC_STEP), step = (to - from) / count, wide = Math.tan(step / 2);
  const runs = runsOf(profile.map(([r, y]): Vec2 => [y, r]), 0).flatMap((run) => stretches(run, range(profile, 0)[1] * PLATE_STRAY));
  return Array.from({ length: count }, (_, i) => from + (i + 0.5) * step).flatMap((heading) => runs.map((two) => ({
    heading, two: two.map((s): Station => ({ t: s.t, at: [0, s.at[0]], half: [(s.at[0] + s.half[0]) * wide, s.half[0]] })) as [Station, Station],
  })));
}

const holeOf = (hole?: number): { hole?: Vec2 } => (hole && hole >= LEAST_HOLE ? { hole: [hole, hole] } : {});

/** An outline as runs along x, each with one top and one underside at every x: an arch is its two legs and what is over them. */
function runsOf(outline: readonly Vec2[], half: number): Station[][] {
  const xs = [...new Set(outline.map((p) => p[0]))].sort((a, b) => a - b), sides = outline.map((p, i) => [p, outline[(i + 1) % outline.length]] as const);
  const runs: Station[][] = [];
  let open: Station[][] = [];
  xs.slice(1).forEach((to, i) => {
    const from = xs[i];
    const at = ([p, q]: typeof sides[number], x: number) => p[1] + (q[1] - p[1]) * (x - p[0]) / (q[0] - p[0]);
    // The sides that pass from one x to the next, from the lowest: solid between the first and second, the third and fourth.
    const over = sides.filter(([p, q]) => Math.min(p[0], q[0]) <= from && Math.max(p[0], q[0]) >= to)
      .sort((a, b) => at(a, from) + at(a, to) - at(b, from) - at(b, to));
    const now: Station[][] = [];
    for (let n = 0; n + 1 < over.length; n += 2) {
      const [a, b] = [from, to].map((x): Station => {
        const low = at(over[n], x), high = at(over[n + 1], x);
        return { t: x, at: [(low + high) / 2, 0], half: [(high - low) / 2, half] };
      });
      const before = open.find((run) => { const last = run[run.length - 1]; return Math.abs(last.at[0] - a.at[0]) + Math.abs(last.half[0] - a.half[0]) < 1e-9; });
      if (before) before.push(b);
      else runs.push([a, b]);
      now.push(before ?? runs[runs.length - 1]);
    }
    open = now;
  });
  return runs;
}

/** The collision boxes of a model's solid parts, in the model's frame. */
export function solidBoxes(model: { parts: readonly ModelPart[] }): PropBox[] {
  const out: PropBox[] = [];
  const walk = (parts: readonly ModelPart[], parent: Frame) => {
    for (const part of parts) for (const { frame } of copiesOf(part, parent)) {
      if (!part.solid) {
        if (part.shape === 'group') walk(part.parts, frame);
      } else if (part.shape === 'tube') {
        const radii = radiiAlong(part);
        part.path.slice(1).forEach((b, i) => {
          const a = part.path[i], d = sub(b, a), l = Math.hypot(...d), r = Math.max(radii[i], radii[i + 1]);
          const end = (radius: number): ShapeEnd => ({ at: [0, 0], half: [radius, radius], ...holeOf(part.hole) });
          const middle = a.map((v, k) => (v + b[k]) / 2) as Vec3;
          out.push(boxIn(frame, middle, [r * 2, r * 2, l], { along: 2, round: true, ends: [end(radii[i]), end(radii[i + 1])] }, axesOf(Math.atan2(d[0], d[2]), Math.asin(Math.max(-1, Math.min(1, d[1] / l))))));
        });
      } else if (part.shape === 'loft') {
        const across = Math.max(...part.sections.map((s) => Math.max(s.width, s.height)));
        const stations = [...part.sections].sort((a, b) => a.z - b.z).map(({ z, width, height, y = 0 }): Station => ({ t: z, at: [0, y], half: [width / 2, height / 2] }));
        const round = part.sections.every((s) => (s.round ?? 0.5) >= ROUND);
        for (const two of stretches(stations, across / 2 * STRAY)) out.push(stretch(frame, 2, two, round));
      } else if (part.shape === 'cylinder') {
        const end = (r: number, t: number): Station => ({ t, at: [0, 0], half: [r, r], ...holeOf(part.hole) });
        out.push(stretch(frame, 1, [end(part.radius, -part.height / 2), end(part.topRadius ?? part.radius, part.height / 2)], true));
      } else if (part.shape === 'lathe') {
        if (!part.arc) for (const two of turnedRuns(part.profile)) out.push(stretch(frame, 1, two, true));
        else for (const { heading, two } of arcPieces(part.profile, part.arc)) out.push(stretch({ ...frame, axes: axesOf(heading).map((a) => applyAxes(frame.axes, a)) as Axes }, 1, two, false));
      } else if (part.shape === 'wing') {
        const { span, chord, tipChord = chord, sweep = 0 } = part;
        const y = range(airfoilOutline(part.airfoil, part.thicknessRatio ?? THICKNESS_RATIO, 20), 1);
        const end = (t: number, c: number, back: number): Station => ({ t, at: [(y[0] + y[1]) / 2 * c, -0.25 * c - back], half: [(y[1] - y[0]) / 2 * c, c / 2] });
        out.push(stretch(frame, 0, [end(0, chord, 0), end(span, tipChord, sweep)], false));
      } else if (part.shape === 'plate') {
        const { min, max } = shapeBounds(part), stray = Math.max(max[0] - min[0], max[1] - min[1]) * PLATE_STRAY;
        for (const run of runsOf(part.outline, part.thickness / 2)) for (const two of stretches(run, stray)) out.push(stretch(frame, 0, two, false));
      } else if (part.shape === 'sphere') {
        const [x, y, z] = radiiOf(part);
        if (!part.dome) { out.push(boxIn(frame, [0, 0, 0], [x * 2, y * 2, z * 2], { ball: true })); continue; }
        const stations = Array.from({ length: 13 }, (_, i): Station => { const a = (Math.PI / 24) * i, r = Math.cos(a); return { t: y * Math.sin(a), at: [0, 0], half: [x * r, z * r] }; });
        for (const two of stretches(stations, Math.max(x, z) * STRAY)) out.push(stretch(frame, 1, two, true));
      } else {
        const { min, max } = part.shape === 'group' ? partsBounds(part.parts) : shapeBounds(part);
        const middle = min.map((v, k) => (v + max[k]) / 2) as Vec3, size = sub(max, min);
        if (part.solid !== 'round') { out.push(boxIn(frame, middle, size)); continue; }
        // Round about the axis it is most nearly as wide across both ways: a stack of tyres stands, a wheel lies.
        const uneven = ([1, 2, 0] as const).map((k) => { const [a, b] = size.filter((_, i) => i !== k); return { k, by: Math.max(a, b) / Math.min(a, b) }; });
        const along = uneven.reduce((best, o) => (o.by < best.by - 0.01 ? o : best)).k, [a, b] = size.filter((_, i) => i !== along);
        const end: ShapeEnd = { at: [0, 0], half: [a / 2, b / 2] };
        out.push(boxIn(frame, middle, size, { along, round: true, ends: [end, end] }));
      }
    }
  };
  walk(model.parts, MODEL_FRAME);
  return out;
}
