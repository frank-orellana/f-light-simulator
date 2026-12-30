// What of a tree is solid (core trees.ts), from its model: the trunk and the thick limbs, and a ball for each bunch of
// leaves. Past a ball are single leaves, which an aircraft brushes through; between the balls is air.
import sharp from 'sharp';
import type { Vec3 } from '../../../../packages/core/src/math.ts';
import { isIn, radiiAlong, type Model, type ModelPart, type PictureCrop } from '../../../../packages/core/src/model/model.ts';
import { copiesOf, MODEL_FRAME, placePoint, type Frame } from '../../../../packages/core/src/model/place.ts';
import type { TreeSolid } from '../../../../packages/core/src/trees.ts';

/** Limbs thinner than this at their start are twigs, m on a tree 1 m tall: not solid. */
const THICK = 0.01;
const RINGS = 32;

/** Where a model's points stand in the game's tree 1 m tall, and how much it is scaled sideways and up. */
export interface Standing { place(p: Vec3): Vec3; wide: number; up: number }

/** How far from its middle a bunch's picture is at least half leaves, as a share of its half size. alpha: the whole picture's, 0 to 255. */
export function fullTo(alpha: Uint8Array, width: number, height: number, [left, top, right, bottom]: PictureCrop = [0, 0, 1, 1]): number {
  const all = new Uint32Array(RINGS), leaves = new Uint32Array(RINGS);
  const x0 = Math.round(left * width), x1 = Math.round(right * width), y0 = Math.round(top * height), y1 = Math.round(bottom * height);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const ring = Math.floor(Math.hypot((x + 0.5 - x0) / (x1 - x0) * 2 - 1, (y + 0.5 - y0) / (y1 - y0) * 2 - 1) * RINGS);
    if (ring >= RINGS) continue;
    all[ring]++;
    if (alpha[y * width + x] > 127) leaves[ring]++;
  }
  // From outside in: a thin ring between the needles nearer the middle is no end.
  for (let ring = RINGS; ring > 0; ring--) if (leaves[ring - 1] >= all[ring - 1] / 2) return ring / RINGS;
  return 0;
}

/** surface: a picture of the model's, by its file. height: how tall the tree is then. None of it in a model with neither tubes nor bunches of leaves (a .glb). */
export async function treeSolid(model: Pick<Model, 'parts' | 'materials'>, { place, wide, up }: Standing, height: number, surface: (file: string) => Buffer): Promise<TreeSolid> {
  const short = (v: number, digits: number) => +v.toFixed(digits), at = (frame: Frame, p: Vec3) => place(placePoint(frame, p)).map((v) => short(v, 3));
  const wood: number[][] = [], leaves: number[][] = [];
  async function add(parts: readonly ModelPart[], parent: Frame) {
    for (const part of parts) {
      if (!isIn(part, 'high') || part.seen === 'never') continue;
      const frames = copiesOf(part, parent).map(({ frame }) => frame);
      if (part.shape === 'group') for (const frame of frames) await add(part.parts, frame);
      if (part.shape === 'tube') {
        const radii = radiiAlong(part).map((r) => r * wide);
        for (const frame of frames) for (let i = 1; i < part.path.length; i++) {
          if (radii[i - 1] >= THICK) wood.push([...at(frame, part.path[i - 1]), short(radii[i - 1], 4), ...at(frame, part.path[i]), short(radii[i], 4)]);
        }
      }
      if (part.shape === 'foliage') {
        const file = model.materials[[part.material].flat()[0]].texture?.file, crops = part.crops ?? [undefined];
        const picture = file && await sharp(surface(file)).ensureAlpha().extractChannel(3).raw({ depth: 'uchar' }).toBuffer({ resolveWithObject: true });
        const full = crops.map((crop) => (picture ? fullTo(picture.data, picture.info.width, picture.info.height, crop) : 1));
        for (const frame of frames) part.clumps.forEach(([x, y, z, reach], i) => { if (full[i % full.length]) leaves.push([...at(frame, [x, y, z]), short(reach * up * full[i % full.length], 4)]); });
      }
    }
  }
  await add(model.parts, MODEL_FRAME);
  return { height, wood, leaves };
}
