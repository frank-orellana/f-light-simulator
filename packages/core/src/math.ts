export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number]; // x, y, z, w

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
/**
 * √(x² + y² + z² + w²). Use it in place of Math.hypot in code that runs every step: V8 doesn't
 * inline Math.hypot, and each call boxes its answer and the numbers round it (2.4 to 3.4 KB per
 * flight step before, 0.6 to 1.7 KB after; pnpm alloc). Safe for any size the simulation meets.
 * Its last digit can differ from Math.hypot's, so code whose output is kept as files (models,
 * through length and normalize) keeps Math.hypot.
 */
export const magnitude = (x: number, y: number, z = 0, w = 0) => Math.sqrt(x * x + y * y + z * z + w * w);
export const length = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const normalize = (a: Vec3): Vec3 => {
  const l = length(a);
  return l > 1e-9 ? scale(a, 1 / l) : [0, 0, 0];
};

export const multiply = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const normalizeQuat = (q: Quat): Quat => {
  const l = Math.hypot(...q);
  if (l === 0) return [0, 0, 0, 1];
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
};
export const rotate = (q: Quat, v: Vec3): Vec3 => {
  const u: Vec3 = [q[0], q[1], q[2]];
  const t = scale(cross(u, v), 2);
  return add(add(v, scale(t, q[3])), cross(u, t));
};
export const fromAxisAngle = (axis: Vec3, angle: number): Quat => {
  const s = Math.sin(angle / 2);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
};
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * Whether x, z is inside a ring of x, z points, by the even-odd rule: a ray from the point
 * crosses its sides an odd number of times. The ring need not repeat its first point. A point
 * right on a side may fall either way (race/area.ts inPolygon counts the edge as in).
 */
export function inRing(ring: readonly (readonly [number, number])[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
/** The opposite rotation: turns world vectors into body vectors. */
export const conjugate = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];

// In-place versions for code that runs every step: they write into `out` and allocate
// nothing, so phones don't pause for garbage collection. `out` may be the same array as an
// input unless noted.
export const vec3 = (): Vec3 => [0, 0, 0];
export function setVec(out: Vec3, x: number, y: number, z: number) {
  out[0] = x; out[1] = y; out[2] = z;
  return out;
}
/** out += v * s */
export function addScaled(out: Vec3, v: Vec3, s: number) {
  out[0] += v[0] * s; out[1] += v[1] * s; out[2] += v[2] * s;
  return out;
}
/** out = a × b */
export function crossInto(out: Vec3, a: Vec3, b: Vec3) {
  return setVec(out, a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]);
}
function rotateBy(out: Vec3, x: number, y: number, z: number, w: number, v: Vec3) {
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return setVec(out,
    v[0] + w * tx + y * tz - z * ty,
    v[1] + w * ty + z * tx - x * tz,
    v[2] + w * tz + x * ty - y * tx);
}
/** out = v rotated by q (body to world). */
export const rotateInto = (out: Vec3, q: Quat, v: Vec3) => rotateBy(out, q[0], q[1], q[2], q[3], v);
/** out = v rotated by the inverse of q (world to body). */
export const unrotateInto = (out: Vec3, q: Quat, v: Vec3) => rotateBy(out, -q[0], -q[1], -q[2], q[3], v);
/** q = q turned by the body rates w over dt (small-step exponential), normalised. In place. */
export function turnBy(q: Quat, w: Vec3, dt: number) {
  const spin = magnitude(w[0], w[1], w[2]);
  if (spin < 1e-9) return q;
  const half = spin * dt / 2;
  const k = Math.sin(half) / spin, c = Math.cos(half);
  const bx = w[0] * k, by = w[1] * k, bz = w[2] * k;
  const ax = q[0], ay = q[1], az = q[2], aw = q[3];
  q[0] = aw * bx + ax * c + ay * bz - az * by;
  q[1] = aw * by - ax * bz + ay * c + az * bx;
  q[2] = aw * bz + ax * by - ay * bx + az * c;
  q[3] = aw * c - ax * bx - ay * by - az * bz;
  const l = magnitude(q[0], q[1], q[2], q[3]);
  q[0] /= l; q[1] /= l; q[2] /= l; q[3] /= l;
  return q;
}
