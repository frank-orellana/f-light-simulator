// Where the eyes are in flight, and the shape of ground about it whose trees are models (nearestTrees.ts): a parabola
// that opens toward us, its focal point the ground looked at. In a turn that point swings into the turn and, from a
// cockpit that banks, comes closer. docs/TREES.md, "Where the models go", explains each number and how to try others.
import { Camera } from '@babylonjs/core/Cameras/camera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { magnitude } from '@f-light/core/math';
import type { View } from './views';

export interface Focus {
  /** Look into turn: the eyes are where the aircraft will point in this long, s. */
  lead: number;
  /** Closer in a turn: how much of the way the focal point comes nearer, as the ground on the turn's inner side does, 0..1. */
  closer: number;
  /** The parabola is at least this wide at its focal point, m. */
  width: number;
  /** Fill from: the models spread from this far along the line from us to the focal point, 0..1. */
  fill: number;
  /** Cross sides above: the parabola leaves the picture by its sides no lower than this, of its height, 0..1. */
  edge: number;
  /** The focal point is at most this far, m. */
  far: number;
}
/** Frank's numbers, 2026-12-29. A view not here (from the ground, the free camera) and VR have the nearest trees in view instead. */
export const FOCUS: Partial<Record<View, Focus>> = {
  cockpit: { lead: 2.5, closer: 1, width: 100, fill: 0.75, edge: 0, far: 1000 },
  chase: { lead: 2, closer: 0, width: 200, fill: 0.5, edge: 0.05, far: 1000 },
};

/**
 * The shape as the search and the shader take it: which way its axis runs (x, z, length 1), how far along it the models
 * spread from, m, and how much the smaller copies of it bend, 4 x (its tip beyond that point) / its focal width.
 */
export type Curve = Float32Array;
/** How far a place, across the ground from the camera, counts as: how far past the point it fills from the copy of the parabola through it ends, m. */
export function curveFar(curve: Curve, x: number, z: number) {
  const along = x * curve[0] + z * curve[1] - curve[2], side = x * curve[1] - z * curve[0];
  return (along + Math.sqrt(along * along + curve[3] * side * side)) / 2;
}

/** What the numbers of the shape come from, each eased: a gust or a hill does not throw it about. */
const EASE = 0.35;
/** The eyes go no farther to a side than this share of the way to the picture's. */
const SIDE = 0.85;
/** The aircraft moved this far in a frame, m: put somewhere else, not turned. */
const JUMP = 30;
/** Never lower than this over the ground, m. */
const LOWEST = 2;

/** change: other numbers for every view, to compare (dev/treeSet.ts); null: no shape in any. */
export function createTreeFocus(change: Partial<Focus> | null = {}) {
  const views = Object.fromEntries(Object.entries(change ? FOCUS : {}).map(([view, focus]) => [view, { ...focus, ...change }])) as typeof FOCUS;
  const curve: Curve = new Float32Array(4), was = { x: 0, y: 0, z: 0, turn: [0, 0, 0, 1] };
  const ahead = new Vector3(), up = new Vector3(), right = new Vector3(), corner = new Vector3();
  let axisX = 0, axisZ = 1, look = 0, bank = 0, pitch = 0, height = 0, width = 0, shown: View | undefined;
  return {
    /** Each frame, both placed: the shape for this view, the same array each time; none where it has none. ground: its height under the camera. */
    update(dt: number, view: View, camera: Camera, plane: TransformNode, ground: number): Curve | undefined {
      const numbers = views[view];
      if (!numbers || camera.rigCameras.length > 0) { shown = undefined; return; }
      const { x, y, z } = plane.position, q = plane.rotationQuaternion!, o = was.turn;
      // Its turn since the last frame, about the vertical of the world: a roll or a loop is none.
      const w = q.w * o[3] + q.x * o[0] + q.y * o[1] + q.z * o[2], about = q.y * o[3] - q.w * o[1] - (q.z * o[0] - q.x * o[2]);
      const jumped = shown !== view || magnitude(x - was.x, y - was.y, z - was.z) > JUMP;
      const still = x === was.x && y === was.y && z === was.z && Math.abs(about) < 1e-9;
      const turning = dt && !jumped ? 2 * Math.atan2(about * Math.sign(w || 1), Math.abs(w)) / dt : 0;
      was.x = x; was.y = y; was.z = z;
      was.turn[0] = q.x; was.turn[1] = q.y; was.turn[2] = q.z; was.turn[3] = q.w;
      shown = view;

      camera.getDirectionToRef(Vector3.LeftHandedForwardReadOnly, ahead);
      camera.getDirectionToRef(Vector3.UpReadOnly, up);
      camera.getDirectionToRef(Vector3.RightReadOnly, right);
      const flat = magnitude(ahead.x, ahead.z);
      if (flat > 0.05) { axisX = ahead.x / flat; axisZ = ahead.z / flat; } // straight up or down: as before
      const half = Math.tan(camera.fov / 2), aspect = camera.getEngine().getAspectRatio(camera);
      const high = camera.fovMode === Camera.FOVMODE_HORIZONTAL_FIXED ? half / aspect : half, across = high * aspect;

      const part = jumped ? 1 : 1 - Math.exp(-dt / EASE), most = SIDE * Math.atan(across);
      if (!still || jumped) { // paused: as it was
        look += (Math.max(-most, Math.min(most, turning * numbers.lead)) - look) * part;
        bank += (Math.min(2 * Math.abs(q.x * q.y + q.w * q.z), 1) - bank) * part; // the sine: how high its right wing points
      }
      pitch += (Math.atan2(-ahead.y, flat) - pitch) * part;
      height += (Math.max(camera.globalPosition.y - ground, LOWEST) - height) * part;

      // The ground in the picture's middle, and in a turn that on its inner side, which a bank brings closer; never nearer than the picture's foot.
      const straight = Math.min(height / Math.tan(Math.max(pitch, 0.001)), numbers.far);
      const foot = Math.min(height / Math.tan(Math.min(Math.max(pitch + Math.atan(high), 0.01), 1.5)), numbers.far);
      const focal = Math.max(straight / (1 + numbers.closer * straight / height * Math.tan(Math.abs(look)) * bank), foot);
      const c = Math.cos(look), s = Math.sin(look), x1 = axisX * c + axisZ * s, z1 = axisZ * c - axisX * s;
      // The narrowest that holds both lower corners of the picture and its sides up to `edge`.
      let wide = numbers.width;
      for (let k = 0; k < 4; k++) {
        const side = k & 1 ? across : -across, level = k & 2 ? (2 * numbers.edge - 1) * high : -high;
        ahead.scaleToRef(1, corner);
        right.scaleAndAddToRef(side, corner);
        up.scaleAndAddToRef(level, corner);
        const out = magnitude(corner.x, corner.z) || 1e-6, reach = Math.min(corner.y < 0 ? height / -corner.y : Infinity, numbers.far / out);
        const px = corner.x * reach, pz = corner.z * reach;
        wide = Math.max(wide, 2 * (magnitude(px - x1 * focal, pz - z1 * focal) + px * x1 + pz * z1 - focal));
      }
      width += (wide - width) * part;

      curve[0] = x1;
      curve[1] = z1;
      curve[2] = numbers.fill * focal;
      curve[3] = 4 * (focal - curve[2] + width / 4) / width;
      return curve;
    },
  };
}
