// An airplane's stabiliser: what the assist levels (assist.ts) mean for a wing, like the gyro
// receivers of RC trainers. It reads the sticks and the attitude and writes the controls the
// mixer sees, so the airframe flies as before; acro passes the sticks straight through.
// - easy: sticks ask for a bank (30° at most) and a pitch (20°); let go, it levels. Rudder
//   coordinated, and the nose comes down near the stall. Near the ground it will not dive:
//   below GROUND_HIGH the steepest nose-down it asks for eases to a gentle glide by GROUND_LOW.
//   It also holds the speed (auto throttle): the throttle left still for a moment sets the speed
//   it keeps through turns and climbs; moved, at idle to land or full, the throttle is the pilot's
//   (full from take-off, it would keep the lift-off speed, just above the stall).
// Every level but acro also keeps the elevator from pulling the wing into a stall.
// - trainer: the same, up to 45° of bank and 30° of pitch.
// - sport: sticks ask for a roll and pitch rate, with gyro damping; near the centre it
//   levels itself, at full stick it rolls and loops (horizon).
// Gains scale with airspeed over span: how fast a wing answers its controls (a full stick
// rolls at about 0.33 V/span rad/s and pitches at 0.3 V/span on all ours), so one set suits
// a 1.5 kg trainer and a 1000 kg tourer.
import type { AssistLevel } from './assist.ts';
import type { AircraftState } from './flightModel.ts';
import type { Controls } from './input.ts';
import { rotateInto, setVec, vec3, type Vec3 } from './math.ts';

const DEG = Math.PI / 180;
const ROLL = 0.33, PITCH = 0.3;
/** How fast the attitude returns to the asked one: rad/s per rad off. */
const LEVEL = 2.5;
/** Easy near the ground: wheels this high, m, the dive limit starts to ease; by GROUND_LOW it is
 *  GLIDE, a landing approach's slope, so the stick can still bring it down to land. */
const GROUND_HIGH = 15, GROUND_LOW = 3, GLIDE = 5 * DEG;
/** Auto throttle: the stick still (within MOVED of where it stopped) this long, s, sets the speed
 *  held; below IDLE or above FULL nothing is held. GAIN: throttle per m/s off, and half that per m of the sum. */
const REST = 0.5, MOVED = 0.05, IDLE = 0.1, FULL = 0.95, GAIN = 0.1; // ESTIMATE

/** A seaplane on the water, faster than PLANING (m/s): the nose is held at the angle its floats run best at, or the bow digs in
 *  or the sterns drag, and it never takes off. The stick moves it by ON_STEP_STICK at most. */
const PLANING = 8, ON_STEP = 6 * DEG, ON_STEP_STICK = 3 * DEG;

interface Limits { bank: number; pitch: number; rate: number; horizon: boolean; coordinate: boolean; stall: boolean; ground?: boolean; speed?: boolean }
const LIMITS: Record<Exclude<AssistLevel, 'acro'>, Limits> = {
  easy: { bank: 30 * DEG, pitch: 20 * DEG, rate: 60 * DEG, horizon: false, coordinate: true, stall: true, ground: true, speed: true },
  trainer: { bank: 45 * DEG, pitch: 30 * DEG, rate: 120 * DEG, horizon: false, coordinate: true, stall: false },
  sport: { bank: 60 * DEG, pitch: 45 * DEG, rate: 360 * DEG, horizon: true, coordinate: false, stall: false },
};

const clamp = (v: number, limit = 1) => Math.max(-limit, Math.min(limit, v));
const up = vec3(), right = vec3(), forward = vec3();

export class Stabiliser {
  private trim = 0; // integral of the pitch error: the elevator level flight needs
  /** Auto throttle: where the stick stopped, how long it has stayed, the speed held (m/s; 0:
   *  none) and the speed error summed. */
  private stick = 0;
  private still = 0;
  private held = 0;
  private speedSum = 0;
  private readonly span: number;
  readonly out: Controls = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };

  constructor(span: number) { this.span = span; }

  reset() {
    this.trim = 0;
    this.releaseThrottle(0);
  }

  /** The controls to fly, for these sticks: c itself in acro or on the ground, but not on the water at speed.
   *  height: the wheels above the ground, m. floats: a seaplane. */
  apply(level: AssistLevel, c: Controls, s: AircraftState, airspeed: Vec3, dt: number, height = Infinity, floats = false): Controls {
    const out = this.out;
    if (level === 'acro' || s.onGround) {
      this.trim = 0;
      this.releaseThrottle(c.throttle);
      if (level === 'acro' || !floats || airspeed[2] < PLANING) return c;
      rotateInto(forward, s.orientation, setVec(forward, 0, 0, 1));
      const off = ON_STEP + ON_STEP_STICK * c.pitch - Math.asin(clamp(forward[1]));
      out.roll = c.roll; out.yaw = c.yaw; out.throttle = c.throttle; out.aux = c.aux;
      out.pitch = clamp(7 * off + 1.2 * s.rates[0]);
      return out;
    }
    const k = LIMITS[level];
    out.throttle = k.speed ? this.autoThrottle(c.throttle, airspeed[2], dt) : c.throttle;
    if (!k.speed) this.releaseThrottle(c.throttle);
    out.aux = c.aux;
    const q = s.orientation;
    rotateInto(up, q, setVec(up, 0, 1, 0));
    rotateInto(right, q, setVec(right, 1, 0, 0));
    rotateInto(forward, q, setVec(forward, 0, 0, 1));
    const bank = Math.atan2(-right[1], up[1]);
    const pitch = Math.asin(clamp(forward[1]));
    const v = Math.max(airspeed[2], 3);
    const rollMax = ROLL * v / this.span, pitchMax = PITCH * v / this.span;

    // Attitude asked for, and the rates that get there.
    const bankWanted = c.roll * k.bank;
    let pitchWanted = c.pitch * k.pitch;
    if (k.ground && height < GROUND_HIGH) {
      const share = Math.max(0, (height - GROUND_LOW) / (GROUND_HIGH - GROUND_LOW));
      pitchWanted = Math.max(pitchWanted, -(GLIDE + (k.pitch - GLIDE) * share));
    }
    if (k.stall && (s.stall ?? 0) > 0.8) pitchWanted = Math.min(pitchWanted, pitch - 0.15); // nose down
    let wantRoll = clamp(LEVEL * (bankWanted - bank), k.rate);
    let wantPitch = clamp(LEVEL * (pitchWanted - pitch), k.rate);
    if (k.horizon) {
      // Levelling fades out towards full stick, where the stick asks for a rate.
      const d = Math.max(Math.abs(c.roll), Math.abs(c.pitch));
      wantRoll = (1 - d) * wantRoll + d * c.roll * rollMax;
      wantPitch = (1 - d) * wantPitch + d * c.pitch * pitchMax;
    }
    // Rates now: roll right and pitch up positive (body rates' signs: see quadcopter.ts).
    const rolling = -s.rates[2], pitching = -s.rates[0];
    // In a bank, level flight needs the nose to keep turning up (the turn): the trim finds it.
    this.trim = clamp(this.trim + (pitchWanted - pitch) * dt * (k.horizon ? 1 - Math.abs(c.pitch) : 1), 0.5);
    out.roll = clamp((wantRoll + 1.5 * (wantRoll - rolling)) / rollMax);
    out.pitch = clamp((wantPitch + 1.5 * (wantPitch - pitching)) / pitchMax + this.trim);
    // Never pulls the wing into a stall: past 85% of it the up elevator eases off, gone by 110%
    // (a stalled wing loses its ailerons, and the stabiliser could not level it).
    out.pitch = Math.min(out.pitch, 1 - 4 * Math.max(0, (s.stall ?? 0) - 0.85));
    // Coordinated turns: the rudder takes out the sideslip (air from the side).
    out.yaw = k.coordinate ? clamp(c.yaw + 3 * airspeed[0] / v) : c.yaw;
    return out;
  }

  /** Easy's auto throttle: the throttle that keeps the speed held, or the stick's own. */
  private autoThrottle(stick: number, speed: number, dt: number) {
    if (stick < IDLE || stick > FULL || Math.abs(stick - this.stick) > MOVED) {
      this.releaseThrottle(stick);
      return stick;
    }
    if (!this.held) {
      this.still += dt;
      if (this.still < REST) return stick;
      this.held = Math.max(speed, 1);
    }
    const error = this.held - speed;
    this.speedSum = clamp(this.speedSum + error * dt, 10);
    return Math.max(0, Math.min(1, stick + GAIN * (error + 0.5 * this.speedSum)));
  }

  /** The throttle back to the pilot, at the stick's position now. */
  private releaseThrottle(stick: number) {
    this.stick = stick;
    this.still = this.held = this.speedSum = 0;
  }
}
