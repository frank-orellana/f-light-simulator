// A model's collision boxes and size, from its parts. The physics only knows boxes (world.ts):
// a solid box gives itself, a flat shape or a ball the box around it, an upright round shape two
// crossed boxes, a tube or a loft a box per stretch, and a solid group one box (or round shape)
// around everything in it. Detail never changes them.
import { dot, sub, type Vec3 } from '../math.ts';
import type { PropBox } from '../props.ts';
import { anglesOf, applyAxes, axesOf, type Axes } from '../turn.ts';
import { airfoilOutline, THICKNESS_RATIO } from './airfoil.ts';
import type { ModelPart, ShapePart, Vec2 } from './model.ts';
import { copiesOf, MODEL_FRAME, placePoint, type Frame } from './place.ts';

export interface Bounds { min: Vec3; max: Vec3 }

function boundsOf(points: readonly Vec3[]): Bounds {
  const pick = (f: (...v: number[]) => number) => [0, 1, 2].map((k) => f(...points.map((p) => p[k]))) as Vec3;
  return { min: pick(Math.min), max: pick(Math.max) };
}

const range = (points: readonly Vec2[], k: 0 | 1): [number, number] => [Math.min(...points.map((p) => p[k])), Math.max(...points.map((p) => p[k]))];

/** A shape's size in its own frame: the true round one, not its triangles'. */
function shapeBounds(part: ShapePart): Bounds {
  const round = (r: number, y0: number, y1: number): Bounds => ({ min: [-r, y0, -r], max: [r, y1, r] });
  switch (part.shape) {
    case 'box': case 'mesh': return { min: part.size.map((v) => -v / 2) as Vec3, max: part.size.map((v) => v / 2) as Vec3 };
    case 'cylinder': return round(Math.max(part.radius, part.topRadius ?? 0), -part.height / 2, part.height / 2);
    case 'sphere': return round(part.radius, -part.radius, part.radius);
    case 'lathe': return round(range(part.profile, 0)[1], ...range(part.profile, 1));
    case 'plate': {
      const [x0, x1] = range(part.outline, 0), [y0, y1] = range(part.outline, 1);
      return { min: [x0, y0, -part.thickness / 2], max: [x1, y1, part.thickness / 2] };
    }
    case 'wing': {
      const { span, chord, tipChord = chord, sweep = 0 } = part, outline = airfoilOutline(part.airfoil, part.thicknessRatio ?? THICKNESS_RATIO, 20);
      return boundsOf([[0, chord, 0] as const, [span, tipChord, sweep] as const].flatMap(([x, c, back]) => outline.map(([u, y]): Vec3 => [x, y * c, (0.25 - u) * c - back])));
    }
    case 'loft': return boundsOf(part.sections.flatMap(({ z, width, height, y = 0 }) => [-0.5, 0.5].map((s): Vec3 => [s * width, y + s * height, z])));
    case 'tube': return boundsOf(part.path.slice(1).flatMap((b, i) => {
      // Each stretch's round ends, square across it.
      const a = part.path[i], d = sub(b, a), l = Math.hypot(...d);
      const reach = d.map((v) => part.radius * Math.sqrt(Math.max(0, 1 - (v / l) ** 2)));
      return [a, b].flatMap((p) => [-1, 1].map((s) => p.map((v, k) => v + s * reach[k]) as Vec3));
    }));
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

function boxIn(frame: Frame, at: Vec3, size: Vec3, turn: Axes = MODEL_FRAME.axes): PropBox {
  let axes = turn.map((a) => applyAxes(frame.axes, a)) as Axes;
  // A box is the same mirrored: with one axis turned round, its frame is no longer a reflection.
  if (frame.mirrored) axes = [axes[0].map((v) => -v) as Vec3, axes[1], axes[2]];
  const { heading, pitch, roll } = anglesOf(axes);
  return {
    at: placePoint(frame, at).map(tidy) as Vec3, size: size.map(tidy) as Vec3,
    ...(heading ? { heading } : {}), ...(pitch ? { pitch } : {}), ...(roll ? { roll } : {}),
  };
}

/**
 * Two boxes crossed for an upright round shape, as shares of its width: within an eighth of its
 * radius all round, where one box's corners stick out by two fifths.
 */
const CROSSED = [[0.9, 0.62], [0.62, 0.9]] as const;

/** The collision boxes of a model's solid parts, in the model's frame. */
export function solidBoxes(model: { parts: readonly ModelPart[] }): PropBox[] {
  const out: PropBox[] = [];
  const walk = (parts: readonly ModelPart[], parent: Frame) => {
    for (const part of parts) for (const { frame } of copiesOf(part, parent)) {
      if (!part.solid) {
        if (part.shape === 'group') walk(part.parts, frame);
      } else if (part.shape === 'tube') {
        part.path.slice(1).forEach((b, i) => {
          const a = part.path[i], d = sub(b, a), l = Math.hypot(...d);
          const middle = a.map((v, k) => (v + b[k]) / 2) as Vec3;
          out.push(boxIn(frame, middle, [part.radius * 2, part.radius * 2, l], axesOf(Math.atan2(d[0], d[2]), Math.asin(d[1] / l))));
        });
      } else if (part.shape === 'loft') {
        part.sections.slice(1).forEach((s, i) => {
          // Between two sections: the box around both, tilted with the line through their middles.
          const [a, b] = s.z > part.sections[i].z ? [part.sections[i], s] : [s, part.sections[i]];
          const turn = axesOf(0, Math.atan2((b.y ?? 0) - (a.y ?? 0), b.z - a.z));
          const corners = [a, b].flatMap(({ z, width, height, y = 0 }) => [-0.5, 0.5].map((k): Vec3 => [width / 2, y + k * height, z]));
          const { min, max } = boundsOf(corners.map((p) => turn.map((axis) => dot(p, axis)) as Vec3));
          out.push(boxIn(frame, applyAxes(turn, [0, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2]), [max[0] * 2, max[1] - min[1], max[2] - min[2]], turn));
        });
      } else {
        const { min, max } = part.shape === 'group' ? partsBounds(part.parts) : shapeBounds(part);
        const middle = min.map((v, k) => (v + max[k]) / 2) as Vec3, size = sub(max, min);
        const round = part.shape === 'cylinder' || part.shape === 'lathe' || part.solid === 'round';
        for (const [x, z] of round ? CROSSED : [[1, 1]]) out.push(boxIn(frame, middle, [size[0] * x, size[1], size[2] * z]));
      }
    }
  };
  walk(model.parts, MODEL_FRAME);
  return out;
}
