// Turns by heading, pitch and roll, as world.ts turns a Structure: roll about z, then pitch
// about x, then heading about y. For things that stand still (map objects, model parts); what
// flies turns by quaternions (math.ts).
import type { Vec3 } from './math.ts';

/** A turn as its three axes: where the frame's x, y and z go. */
export type Axes = [Vec3, Vec3, Vec3];

function turnVec(v: Vec3, heading: number, pitch: number, roll: number): Vec3 {
  let [x, y, z] = v;
  const cr = Math.cos(roll), sr = Math.sin(roll);
  [x, y] = [x * cr + y * sr, -x * sr + y * cr];
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  [y, z] = [y * cp + z * sp, -y * sp + z * cp];
  const ch = Math.cos(heading), sh = Math.sin(heading);
  [x, z] = [x * ch + z * sh, -x * sh + z * ch];
  return [x, y, z];
}

export const axesOf = (heading = 0, pitch = 0, roll = 0): Axes =>
  [turnVec([1, 0, 0], heading, pitch, roll), turnVec([0, 1, 0], heading, pitch, roll), turnVec([0, 0, 1], heading, pitch, roll)];

/** v (in the frame of `a`) in the axes `a` is given in. */
export const applyAxes = (a: Axes, v: Vec3): Vec3 => [
  a[0][0] * v[0] + a[1][0] * v[1] + a[2][0] * v[2],
  a[0][1] * v[0] + a[1][1] * v[1] + a[2][1] * v[2],
  a[0][2] * v[0] + a[1][2] * v[1] + a[2][2] * v[2],
];

const tidy = (v: number) => (Math.abs(v) < 1e-9 ? 0 : v);

/** The heading, pitch and roll that give these axes (as Structure takes them). */
export function anglesOf(a: Axes): { heading: number; pitch: number; roll: number } {
  const [ex, ey, ez] = a;
  const pitch = Math.asin(Math.max(-1, Math.min(1, ez[1])));
  // Straight up or down, heading and roll are one turn: put it all in the heading.
  if (Math.abs(ez[1]) > 1 - 1e-9) return { heading: tidy(Math.atan2(-ey[0] * Math.sign(ez[1]), -ey[2] * Math.sign(ez[1]))), pitch, roll: 0 };
  return { heading: tidy(Math.atan2(ez[0], ez[2])), pitch: tidy(pitch), roll: tidy(Math.atan2(-ex[1], ey[1])) };
}
