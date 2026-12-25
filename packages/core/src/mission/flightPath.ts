// A pursuit's target flies like an airplane: a mission gives a few points, and the target flies
// the smooth curve they pull it along (a uniform cubic B-spline: its turn tightens and eases off
// gradually, and it stays within the points' own hull, so inside the area and heights they span).
// Its heading, climb and bank follow from the curve and its speed, as in a coordinated turn.
import type { Vec3 } from '../math.ts';

export interface PathPose {
  position: Vec3;
  /** Rad: heading from north to the east, climb nose up, bank right wing down. */
  heading: number;
  climb: number;
  bank: number;
}

const G = 9.81;
/** Samples per point of the path: a metre or two apart on a path flown round an airfield. */
const SAMPLES = 64;

export class FlightPath {
  readonly length: number;
  private readonly loop: boolean;
  /** Each sample's distance along the curve, m, and its pose; heading runs on past a whole turn. */
  private readonly at: number[] = [];
  private readonly poses: PathPose[] = [];

  constructor(points: readonly Vec3[], speed: number, loop = false) {
    const n = points.length;
    this.loop = loop;
    // Open: the end points count three times, so the curve starts and stops on them.
    const point = (i: number) => (loop ? points[((i % n) + n) % n] : points[Math.max(0, Math.min(n - 1, i))]);
    const first = loop ? 0 : -1, spans = loop ? n : n + 1;
    let length = 0;
    let last: PathPose | undefined;
    for (let k = 0; k <= spans * SAMPLES; k++) {
      const span = Math.min(spans - 1, Math.floor(k / SAMPLES)), u = k / SAMPLES - span, i = first + span;
      const p = [point(i - 1), point(i), point(i + 1), point(i + 2)];
      const mix = (w: number[]): Vec3 => [0, 1, 2].map((a) => w[0] * p[0][a] + w[1] * p[1][a] + w[2] * p[2][a] + w[3] * p[3][a]) as Vec3;
      const v = 1 - u;
      const position = mix([v * v * v / 6, (3 * u * u * u - 6 * u * u + 4) / 6, (3 * v * v * v - 6 * v * v + 4) / 6, u * u * u / 6]);
      const d = mix([-v * v / 2, (3 * u * u - 4 * u) / 2, (-3 * u * u + 2 * u + 1) / 2, u * u / 2]);
      const dd = mix([v, 3 * u - 2, 1 - 3 * u, u]);
      const flat = Math.hypot(d[0], d[2]);
      if (last) {
        const step = Math.hypot(position[0] - last.position[0], position[1] - last.position[1], position[2] - last.position[2]);
        if (step < 1e-9) continue; // the same point twice
        length += step;
      }
      // Turning right (from north to the east) is positive, m⁻¹ across the ground.
      const curve = flat > 1e-6 ? (dd[0] * d[2] - dd[2] * d[0]) / flat ** 3 : 0;
      let heading: number = flat > 1e-6 ? Math.atan2(d[0], d[2]) : last?.heading ?? Math.atan2(points[1][0] - points[0][0], points[1][2] - points[0][2]);
      if (last) heading += Math.round((last.heading - heading) / (2 * Math.PI)) * 2 * Math.PI;
      last = { position, heading, climb: flat > 1e-6 ? Math.atan2(d[1], flat) : last?.climb ?? 0, bank: Math.atan(speed * speed * curve / G) };
      this.at.push(length);
      this.poses.push(last);
    }
    this.length = length;
  }

  /** The target after distance m: held at the end, or round again with loop. */
  pose(distance: number): PathPose {
    const { at, poses, length } = this;
    const d = this.loop && length > 0 ? ((distance % length) + length) % length : Math.max(0, Math.min(length, distance));
    let lo = 0, hi = at.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (at[mid] <= d) lo = mid; else hi = mid;
    }
    const a = poses[lo], b = poses[hi];
    const f = at[hi] > at[lo] ? (d - at[lo]) / (at[hi] - at[lo]) : 0;
    const mix = (x: number, y: number) => x + (y - x) * f;
    return {
      position: [mix(a.position[0], b.position[0]), mix(a.position[1], b.position[1]), mix(a.position[2], b.position[2])],
      heading: mix(a.heading, b.heading), climb: mix(a.climb, b.climb), bank: mix(a.bank, b.bank),
    };
  }
}
