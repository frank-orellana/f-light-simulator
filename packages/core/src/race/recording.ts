// Laps recorded as the aircraft's pose over the lap's own clock, to fly against later as a
// ghost (docs/RACING.md, "Recording and ghosts"). Pure data: the app keeps it, the renderer
// draws it.
import type { Quat, Vec3 } from '../math.ts';

/** Samples a second: enough for a smooth ghost, small enough to keep many. */
export const GHOST_RATE = 20;
/** Numbers a sample: lap clock (s), position (x, y, z) and orientation (x, y, z, w). */
const STRIDE = 8;
export const GHOST_VERSION = 1;

/** A recorded lap: samples packed as [t, x, y, z, qx, qy, qz, qw] in lap-clock order. */
export interface Ghost {
  version: number;
  /** The lap's time as raced (penalties included), s. */
  lapTime: number;
  samples: number[];
}

/**
 * Records the lap being flown. Give it every frame's raw lap clock (RaceSnapshot.lapClock,
 * penalties not counted); a clock going back (a restart, a new lap not ended by finishLap)
 * starts over.
 */
export class LapRecorder {
  private samples: number[] = [];

  sample(t: number, position: Vec3, orientation: Quat): void {
    const n = this.samples.length;
    const last = n ? this.samples[n - STRIDE] : -Infinity;
    if (t < last) this.samples.length = 0;
    else if (t - last < 1 / GHOST_RATE - 1e-6) return;
    push(this.samples, t, position, orientation);
  }

  /**
   * The lap ends: its samples up to `duration` on its clock, the last one where the aircraft
   * is now, as a Ghost; recording starts over for the next lap.
   */
  finishLap(duration: number, lapTime: number, position: Vec3, orientation: Quat): Ghost | undefined {
    const samples = this.samples;
    this.samples = [];
    while (samples.length && samples[samples.length - STRIDE] >= duration) samples.length -= STRIDE;
    push(samples, duration, position, orientation);
    return samples.length >= 2 * STRIDE ? { version: GHOST_VERSION, lapTime, samples } : undefined;
  }

  clear(): void { this.samples = []; }
}

function push(out: number[], t: number, p: Vec3, q: Quat) {
  out.push(t, p[0], p[1], p[2], q[0], q[1], q[2], q[3]);
}

/** The ghost's raw lap length, s: how long it flies. */
export const ghostDuration = (ghost: Ghost) => ghost.samples[ghost.samples.length - STRIDE];

/**
 * Where the ghost is `t` seconds into its lap: fills position and orientation and returns
 * true; false before its start or after its end (it has finished).
 */
export function ghostPose(ghost: Ghost, t: number, position: Vec3, orientation: Quat): boolean {
  const s = ghost.samples;
  const count = s.length / STRIDE;
  if (count < 2 || t < s[0] || t > s[(count - 1) * STRIDE]) return false;
  // Binary search for the last sample at or before t.
  let lo = 0, hi = count - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (s[mid * STRIDE] <= t) lo = mid; else hi = mid;
  }
  const a = lo * STRIDE, b = hi * STRIDE;
  const span = s[b] - s[a];
  const k = span > 0 ? Math.min(1, Math.max(0, (t - s[a]) / span)) : 0;
  for (let i = 0; i < 3; i++) position[i] = s[a + 1 + i] + (s[b + 1 + i] - s[a + 1 + i]) * k;
  // Normalised lerp along the shorter way round: close to slerp at 20 samples a second.
  const sign = s[a + 4] * s[b + 4] + s[a + 5] * s[b + 5] + s[a + 6] * s[b + 6] + s[a + 7] * s[b + 7] < 0 ? -1 : 1;
  let len = 0;
  for (let i = 0; i < 4; i++) {
    orientation[i] = s[a + 4 + i] + (sign * s[b + 4 + i] - s[a + 4 + i]) * k;
    len += orientation[i] * orientation[i];
  }
  len = Math.sqrt(len) || 1;
  for (let i = 0; i < 4; i++) orientation[i] /= len;
  return true;
}

/** A ghost as stored: positions to the centimetre, angles to about 0.01°, times to the ms. */
export function encodeGhost(ghost: Ghost): string {
  const round = (v: number, i: number) => {
    const field = i % STRIDE;
    const scale = field === 0 ? 1000 : field < 4 ? 100 : 10000;
    return Math.round(v * scale) / scale;
  };
  return JSON.stringify({ version: ghost.version, lapTime: Math.round(ghost.lapTime * 1000) / 1000, samples: ghost.samples.map(round) });
}

/** A stored ghost, checked; undefined when missing, corrupt or of another version. */
export function decodeGhost(text: string | null | undefined): Ghost | undefined {
  if (!text) return undefined;
  try {
    const g = JSON.parse(text) as Partial<Ghost>;
    if (g.version !== GHOST_VERSION || typeof g.lapTime !== 'number' || !(g.lapTime > 0)) return undefined;
    const s = g.samples;
    if (!Array.isArray(s) || s.length < 2 * STRIDE || s.length % STRIDE) return undefined;
    for (let i = 0; i < s.length; i++) {
      if (typeof s[i] !== 'number' || !Number.isFinite(s[i])) return undefined;
      if (i % STRIDE === 0 && i && s[i] < s[i - STRIDE]) return undefined;
    }
    return { version: g.version, lapTime: g.lapTime, samples: s };
  } catch {
    return undefined;
  }
}
