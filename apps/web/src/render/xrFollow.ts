// How a board in VR goes along with the head without being fixed to it (docs/TRAINING.md, "WebXR placement &
// comfort rules"): with its heading only, never its tilt, or looking down at a board would push it away.
// xrPanels.ts places the boards by it. Angles in rad, from ahead of the seat to the right.
type V3 = readonly [number, number, number];
interface Point { x: number; y: number; z: number }

/** Gliding, the share of the way left it goes per second. */
const EASE = 2.5;
const part = (dt: number) => Math.min(1, EASE * dt);

/** The turn from one heading to another, the short way. */
export const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** The heading a board is placed by; none until it is first placed. */
export interface Heading { yaw: number | null; turning?: boolean }
/** It holds still until the head is margin away, then glides towards aim short of it, until it is within rest. */
export interface Laziness { margin: number; rest: number; aim: number }

export function followHeading(h: Heading, facing: number, dt: number, { margin, rest, aim }: Laziness): number {
  h.yaw ??= facing;
  const off = turnTo(h.yaw, facing);
  h.turning = Math.abs(off) > (h.turning ? rest : margin);
  if (h.turning) h.yaw += (off - Math.sign(off) * aim) * part(dt);
  return h.yaw;
}

/** The same for where the head is: at moves only while the head is more than margin (m) away. */
export function followPoint(at: Point, head: Point, dt: number, margin: number) {
  const x = head.x - at.x, y = head.y - at.y, z = head.z - at.z;
  if (Math.hypot(x, y, z) <= margin) return;
  at.x += x * part(dt);
  at.y += y * part(dt);
  at.z += z * part(dt);
}

/** A place given ahead of someone facing yaw, in the seat's own axes; with -yaw, the way back. */
export const turned = (yaw: number, [x, y, z]: V3): [number, number, number] =>
  [x * Math.cos(yaw) + z * Math.sin(yaw), y, z * Math.cos(yaw) - x * Math.sin(yaw)];
