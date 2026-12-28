// The lessons' autopilot (docs/TRAINING.md, "Your controller"): while a step teaches one
// control, it flies the others, so the aircraft stays steady and the player sees only what
// their control does. It works through the rescue switch (session.ts: held, the easy assist
// level flies, whatever the chosen one), where a centred stick means wings level and level
// flight, and the stick asks for a bank or pitch angle; on top of that it holds:
// - wings: the roll stick centred (level wings);
// - height: the pitch stick asks for the climb or descent back to the height it began at;
// - hover (helicopters, drones): the power centred, which the easy level flies as "hold this height";
// - straight: along the line it began on, by the rudder on the ground and by banking in the air;
// - taxi (on the ground only): the throttle keeps a slow taxi's speed;
// - easy: nothing more (a first landing: the power centred holds the height, below it, down slowly);
// - speed: the throttle brings the airspeed back to what it was.
// The aims are taken from the aircraft the first time it flies after reset() (a scene's
// start, where the lesson has just put it).
import type { AutopilotHold } from './training.ts';
import type { AircraftState } from './flightModel.ts';
import type { Controls } from './input.ts';
import { rotate } from './math.ts';

/** Height: pitch stick per metre off, and per m/s of climb (damping). */
const HEIGHT_GAIN = 0.04, CLIMB_DAMPING = 0.12;
/** The most pitch stick the height hold uses (easy: a 20° nose at full stick). */
const PITCH_MAX = 0.6;
/** Speed: throttle per m/s off, and per m·s of it summed (the throttle level flight needs). */
const SPEED_GAIN = 0.08, SPEED_TRIM_GAIN = 0.03;

/** Straight: the turn back to the line per metre off it (rad), its most; rudder and bank stick per rad off that. */
const LINE_GAIN = 0.03, LINE_MAX = 0.4, STEER_GAIN = 3, BANK_GAIN = 1.5;
/** Taxi: the speed kept, m/s, and the throttle: about what it takes, and per m/s off. */
const TAXI_SPEED = 3.5, TAXI_THROTTLE = 0.2, TAXI_GAIN = 0.12;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export class Autopilot {
  private aim: { height: number; speed: number } | null = null;
  private line: { x: number; z: number; heading: number } | null = null;
  private trim = 0.5;

  /** Takes new aims next time (the lesson moved the aircraft). */
  reset() {
    this.aim = null;
    this.line = null;
    this.trim = 0.5;
  }

  /** The controls with the held ones replaced; c itself when nothing is held, or on the ground (but 'easy' helps there too). */
  apply(holds: readonly AutopilotHold[], c: Controls, s: AircraftState, dt: number): Controls {
    if (holds.includes('taxi') && s.onGround && !s.crashed) {
      const speed = Math.hypot(s.velocity[0], s.velocity[2]);
      return { ...c, throttle: clamp(TAXI_THROTTLE + TAXI_GAIN * (TAXI_SPEED - speed), 0, 0.6) };
    }
    if (holds.includes('straight') && !s.crashed) {
      const turn = this.straighten(s);
      if (s.onGround) return { ...c, yaw: clamp(STEER_GAIN * turn, -1, 1) };
      c = { ...c, roll: clamp(BANK_GAIN * turn, -0.6, 0.6) };
    }
    if (!holds.length || s.crashed || (s.onGround && !holds.includes('easy'))) return c;
    const speed = Math.hypot(s.velocity[0], s.velocity[1], s.velocity[2]);
    const aim = this.aim ??= { height: s.position[1], speed };
    const out: Controls = { ...c, aux: { ...c.aux, rescue: 1 } };
    if (holds.includes('wings')) out.roll = 0;
    if (holds.includes('hover')) {
      out.throttle = 0.5;
      if (out.aux?.collective !== undefined) out.aux.collective = 0.5;
    }
    if (holds.includes('height')) {
      out.pitch = clamp(HEIGHT_GAIN * (aim.height - s.position[1]) - CLIMB_DAMPING * s.velocity[1], -PITCH_MAX, PITCH_MAX);
    }
    if (holds.includes('speed')) {
      const off = aim.speed - speed;
      this.trim = clamp(this.trim + SPEED_TRIM_GAIN * off * dt, 0, 1);
      out.throttle = clamp(this.trim + SPEED_GAIN * off, 0, 1);
    }
    return out;
  }

  /** How far to turn, rad, right positive, to come back to the line and along it. */
  private straighten({ position: [x, , z], orientation, velocity }: AircraftState): number {
    const nose = rotate(orientation, [0, 0, 1]);
    // Where it goes, once it does: the wind and a slip count too.
    const going = Math.hypot(velocity[0], velocity[2]) > 2 ? Math.atan2(velocity[0], velocity[2]) : Math.atan2(nose[0], nose[2]);
    const line = this.line ??= { x, z, heading: Math.atan2(nose[0], nose[2]) };
    const right = (x - line.x) * Math.cos(line.heading) - (z - line.z) * Math.sin(line.heading);
    const turn = line.heading - clamp(LINE_GAIN * right, -LINE_MAX, LINE_MAX) - going;
    return Math.atan2(Math.sin(turn), Math.cos(turn));
  }
}
