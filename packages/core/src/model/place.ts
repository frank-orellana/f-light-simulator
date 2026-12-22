// Where a model's parts stand: groups, repeats and mirrored copies worked out into one frame per
// copy, for the triangles (mesh.ts) and the collision boxes (solids.ts).
import type { Vec3 } from '../math.ts';
import { applyAxes, axesOf, type Axes } from '../turn.ts';
import type { ModelPart } from './model.ts';

/** A frame in the model's axes. A mirrored one is a reflection: what is in it is left for right. */
export interface Frame { at: Vec3; axes: Axes; mirrored: boolean }

export const MODEL_FRAME: Frame = { at: [0, 0, 0], axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], mirrored: false };

export function placePoint(f: Frame, p: Vec3): Vec3 {
  const v = applyAxes(f.axes, p);
  return [f.at[0] + v[0], f.at[1] + v[1], f.at[2] + v[2]];
}

/** The signs of x and z in each mirrored copy. */
const SIDES: Record<NonNullable<ModelPart['mirror']> | 'none', readonly (readonly [number, number])[]> = {
  none: [[1, 1]], x: [[1, 1], [-1, 1]], z: [[1, 1], [1, -1]], xz: [[1, 1], [-1, 1], [1, -1], [-1, -1]],
};

/** The frame of a part's first copy, and of the group (or model) it is in; undefined: no such part. */
export function firstFrames(parts: readonly ModelPart[], path: string, parent: Frame = MODEL_FRAME): { parent: Frame; frame: Frame } | undefined {
  const [id, ...rest] = path.split('/');
  const part = parts.find((p) => p.id === id);
  if (!part) return undefined;
  const { frame } = copiesOf(part, parent)[0];
  if (!rest.length) return { parent, frame };
  return part.shape === 'group' ? firstFrames(part.parts, rest.join('/'), frame) : undefined;
}

/** A part's copies in the model's axes: its repeats, then the same mirrored. copy: which repeat. */
export function copiesOf(part: ModelPart, parent: Frame): { frame: Frame; copy: number }[] {
  const at = part.at ?? [0, 0, 0], axes = axesOf(part.heading, part.pitch, part.roll);
  const count = part.repeat?.count ?? 1, step = part.repeat?.step ?? [0, 0, 0];
  return SIDES[part.mirror ?? 'none'].flatMap(([sx, sz]) => Array.from({ length: count }, (_, copy) => {
    const flip = (v: Vec3): Vec3 => [v[0] * sx, v[1], v[2] * sz];
    return {
      copy,
      frame: {
        at: placePoint(parent, flip([at[0] + step[0] * copy, at[1] + step[1] * copy, at[2] + step[2] * copy])),
        axes: axes.map((a) => applyAxes(parent.axes, flip(a))) as Axes,
        mirrored: parent.mirrored !== (sx * sz < 0),
      },
    };
  }));
}
