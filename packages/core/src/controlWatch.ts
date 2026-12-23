// Notices, while a player flies with a controller, what a wrong setup does to a flight: a control
// that never comes back to its middle, an aircraft that does not leave the ground however long the
// throttle is up, one crash right after another. A wrong setup raises no error by itself, so the
// game reports these as warnings (telemetry), and a dev build shows them in the console.
import type { Vec3 } from './math.ts';

export interface WatchedFlight {
  roll: number; pitch: number; yaw: number; throttle: number;
  position: Vec3;
  crashed: boolean;
}
/** code: a stable id for telemetry; message: the facts, in English, for whoever reads the report. */
export interface ControlProblem { code: 'control_held' | 'no_takeoff' | 'crash_loop'; message: string }

const STICKS = ['roll', 'pitch', 'yaw'] as const;
/** A control this far from its middle, and this still (nobody's thumb is), for this long. */
const HELD = { from: 0.15, still: 0.02, seconds: 20 };
/** This much throttle for this long in all, without ever moving this far. */
const TAKEOFF = { throttle: 0.6, seconds: 30, metres: 2 };
/** This many flights in a row, each over this soon. */
const CRASHES = { count: 3, seconds: 15 };

/** One flight's watch; each problem is told once. */
export class ControlWatch {
  private readonly told = new Set<string>();
  private readonly held = STICKS.map((name) => ({ name, at: 0, seconds: 0 }));
  private start: Vec3 | undefined;
  private left = false;
  private pushed = 0;
  private alive = 0;
  private short = 0;
  private crashed = false;

  /** Every frame flown (not while paused), dt in real seconds. */
  update(dt: number, f: WatchedFlight): ControlProblem | undefined {
    return this.stickHeld(dt, f) ?? this.noTakeoff(dt, f) ?? this.crashLoop(dt, f);
  }

  private tell(code: ControlProblem['code'], message: string, key: string = code): ControlProblem | undefined {
    if (this.told.has(key)) return undefined;
    this.told.add(key);
    return { code, message };
  }

  private stickHeld(dt: number, f: WatchedFlight) {
    let found: ControlProblem | undefined;
    for (const h of this.held) {
      const v = f[h.name];
      if (Math.abs(v - h.at) > HELD.still) { h.at = v; h.seconds = 0; continue; }
      if (Math.abs(v) < HELD.from) continue;
      h.seconds += dt;
      if (h.seconds >= HELD.seconds) found ??= this.tell('control_held', `${h.name} has stayed at ${v.toFixed(2)} for ${HELD.seconds} s`, h.name);
    }
    return found;
  }

  private noTakeoff(dt: number, f: WatchedFlight) {
    if (this.left) return undefined;
    this.start ??= [...f.position];
    if (f.crashed || Math.hypot(...f.position.map((v, i) => v - this.start![i])) > TAKEOFF.metres) {
      this.left = true;
      return undefined;
    }
    if (f.throttle > TAKEOFF.throttle) this.pushed += dt;
    return this.pushed >= TAKEOFF.seconds
      ? this.tell('no_takeoff', `still at the start after ${TAKEOFF.seconds} s with the throttle up`) : undefined;
  }

  private crashLoop(dt: number, f: WatchedFlight) {
    const crashes = f.crashed && !this.crashed;
    this.crashed = f.crashed;
    if (!f.crashed) this.alive += dt;
    if (!crashes) return undefined;
    this.short = this.alive < CRASHES.seconds ? this.short + 1 : 0;
    this.alive = 0;
    return this.short >= CRASHES.count
      ? this.tell('crash_loop', `${CRASHES.count} crashes in a row, each within ${CRASHES.seconds} s`) : undefined;
  }
}
