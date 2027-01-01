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
/** v + w t + u × t, where u is q's x, y, z and t = 2 u × v. Written out: the views turn several a frame, and each vector on the
 *  way was garbage. Each number is read once: from a watched object of Vue's a read is slow. */
export const rotate = (q: Quat, v: Vec3): Vec3 => {
  const x = q[0], y = q[1], z = q[2], w = q[3], vx = v[0], vy = v[1], vz = v[2];
  const tx = (y * vz - z * vy) * 2, ty = (z * vx - x * vz) * 2, tz = (x * vy - y * vx) * 2;
  return [vx + tx * w + (y * tz - z * ty), vy + ty * w + (z * tx - x * tz), vz + tz * w + (x * ty - y * tx)];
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
  const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0];
  out[0] = x; out[1] = y; out[2] = z;
  return out;
}
// These two write their arithmetic out twice, on purpose: a shared helper would take the numbers of
// q as arguments, and V8 boxes a fraction passed to a call it does not inline (16 bytes each).
/** out = v rotated by q (body to world). */
export function rotateInto(out: Vec3, q: Quat, v: Vec3) {
  const x = q[0], y = q[1], z = q[2], w = q[3], a = v[0], b = v[1], c = v[2];
  const tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a);
  out[0] = a + w * tx + y * tz - z * ty;
  out[1] = b + w * ty + z * tx - x * tz;
  out[2] = c + w * tz + x * ty - y * tx;
  return out;
}
/** out = v rotated by the inverse of q (world to body). */
export function unrotateInto(out: Vec3, q: Quat, v: Vec3) {
  const x = -q[0], y = -q[1], z = -q[2], w = q[3], a = v[0], b = v[1], c = v[2];
  const tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a);
  out[0] = a + w * tx + y * tz - z * ty;
  out[1] = b + w * ty + z * tx - x * tz;
  out[2] = c + w * tz + x * ty - y * tx;
  return out;
}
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
