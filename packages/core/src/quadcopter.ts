// A quadcopter (docs/FLIGHT_MODEL.md): four electric motors and props on an X frame, and the
// flight controller every real one has, which turns the sticks into motor speeds at each
// step: the assist level (assist.ts) picks its mode. The motors, battery and props are the
// airplanes' (propulsion.ts): they spool up and down, sag the battery and lose thrust with
// inflow, so throttle, punch-outs and dives feel like the real thing.
//
// Body axes as everywhere: x right, y up, z forward; the props push along +y. Body rates:
// a pitch up is negative about x, a yaw right positive about y, a roll right negative about z.
import type { AssistLevel } from './assist.ts';
import { contactForces, limitHit, contactResult, resetContactResult, stepWaterCrash, suspension, type Contact, type Suspension } from './contacts.ts';
import { airborneState, parkedState, type AircraftState, type FlightModel, type SpawnOptions } from './flightModel.ts';
import type { Controls } from './input.ts';
import { addScaled, crossInto, magnitude, rotateInto, setVec, unrotateInto, vec3, type Vec3 } from './math.ts';
import { drive, ElectricPower, type BatterySpec, type MotorSpec, type PowerState, type PropSpec } from './propulsion.ts';
import { DEFAULT_RATES, rateAt, type AxisRates, type QuadRates } from './rates.ts';
import { integrate, type Body } from './rigidBody.ts';
import type { World } from './world.ts';

const G = 9.81;
const DEG = Math.PI / 180;

export interface QuadSpec {
  /** Ready to fly, battery included, kg. */
  mass: number;
  /** Motor to motor across the diagonal, m (the frame's "75 mm"). */
  size: number;
  /** The frame with its ducts or guards: width across (m) and height (m), for drag and contacts. */
  body: { width: number; height: number };
  /** Drag coefficients: from above (ducts and props) and from the side. */
  drag: { top: number; side: number };
  motor: MotorSpec;
  prop: PropSpec;
  battery: BatterySpec;
  /** The flight controller's rates in acro and sport (rates.ts), as it ships. Default Betaflight's. */
  rates?: QuadRates;
  /**
   * How hard a hit it survives, m/s into the surface: landing on its motors, and hitting
   * anything with its frame. Default DEFAULT_CRASH.
   */
  crash?: { landing: number; frame: number };
}

/** Crash speeds for a quad without its own (QuadSpec.crash), m/s. */
export const DEFAULT_CRASH = { landing: 6, frame: 7 };

const isEmpty = (m: ElectricPower) => m.state.charge === 0;

/** What a level asks of the flight controller. */
interface ModeTuning {
  /** Tilt at full stick in the levelled modes, rad; 0: never levels (acro). */
  angle: number;
  /** The level's own rates on every axis, as Actual rates; none: the quad's (the player's). */
  rate?: AxisRates;
  /** Mixes in rates towards full stick (horizon). */
  horizon: boolean;
  /** Holds its height (throttle centred) and brakes when the sticks are let go. */
  hold: boolean;
}

/** The levels with rates of their own: the player can change them (AircraftSetup.levelRates). */
export const RATED_LEVELS = ['easy', 'trainer'] as const;
export type RatedLevel = typeof RATED_LEVELS[number];
/**
 * Their rates as built, as Actual rates on every axis. The sticks lean the quad in these levels,
 * so it is the yaw that turns at these rates.
 */
export const LEVEL_RATES: Readonly<Record<RatedLevel, AxisRates>> = {
  easy: { rcRate: 60, rate: 150, expo: 0.3 },
  trainer: { rcRate: 70, rate: 300, expo: 0.4 },
};

const TUNING: Record<AssistLevel, ModeTuning> = {
  easy: { angle: 30 * DEG, rate: LEVEL_RATES.easy, horizon: false, hold: true },
  trainer: { angle: 55 * DEG, rate: LEVEL_RATES.trainer, horizon: false, hold: false },
  sport: { angle: 55 * DEG, horizon: true, hold: false },
  acro: { angle: 0, horizon: false, hold: false },
};

/** With no arm switch, a quad arms on its own this long after a reset, s. */
export const AUTO_ARM_SECONDS = 3;

/** Motor output with the throttle down, armed: Betaflight's idle, so the props keep turning. */
const IDLE = 0.055;
/** How far its feet's springs settle when it stands, m. */
const SETTLED = 0.003;
/** How fast the levelled modes return to the asked tilt: rad/s per rad off. */
const LEVEL_GAIN = 7;
/** Touching something, the rate errors added up so far fade in about this long, s. */
const UNWIND = 0.2;
/** Easy: the tilt it leans to brake, rad per m/s, and the climb at full throttle, m/s. */
const BRAKE = 0.06, CLIMB = 3;
/**
 * Turtle mode (Quadcopter.turtle): tipped with its top no higher than this (the body's up,
 * world y); the reversed motors' output, times the hover's; how long it lies still (below
 * STILL m/s) before it is flipped, and how long a try takes before waiting again (s); how far
 * off centre a stick picks the way over; the rpm below which an ESC changes the motors' direction.
 */
const TIPPED = 0.2, TURTLE = 1.7, TURTLE_WAIT = 0.5, STILL = 0.3, TURTLE_TRY = 2, TURTLE_STICK = 0.3, REVERSE_RPM = 2000;
/** The levels that flip it on their own, with no turtle switch. */
const TURTLE_LEVELS: readonly AssistLevel[] = ['easy', 'trainer'];

// Scratch, reused every step.
const up = vec3(), right = vec3(), forward = vec3(), vb = vec3(), force = vec3(), moment = vec3();
const worldForce = vec3(), f = vec3(), arm = vec3(), u = vec3();

export class Quadcopter implements FlightModel {
  state: AircraftState;
  /** The assist level the flight controller flies in (assist.ts). */
  assist: AssistLevel = 'trainer';
  readonly spec: QuadSpec;
  /** Rates in acro and sport: the spec's, or the player's from the aircraft's setup. */
  rates: QuadRates;
  /** Easy's and trainer's own rates where the player changed them (aircraft setup); else LEVEL_RATES. */
  levelRates: Partial<Record<RatedLevel, AxisRates>> = {};
  /** Motor output at a hover, 0..1, and the most thrust of one motor (N): from the spec. */
  readonly hoverOutput: number;
  readonly maxThrust: number;
  /** Body-axis velocity through the air, for instruments. */
  readonly airspeed = vec3();
  private readonly body: Body;
  private readonly motors: ElectricPower[];
  /** Each motor: where it is (body axes) and which way its prop turns about +y (+1 or -1). */
  private readonly at: Vec3[];
  private readonly spin: number[];
  private readonly contacts: Contact[];
  private readonly spring: Suspension;
  private readonly touch = contactResult();
  private readonly power: PowerState = { rpm: 0, volts: 0, amps: 0, charge: 1, thrust: 0 };
  private readonly outputs = [0, 0, 0, 0];
  private readonly measured = vec3();
  private readonly target = vec3();
  private readonly command = vec3();
  /** The flight controller's memory: rate integrals (roll, pitch, yaw), last rates, climb integral. */
  private readonly integral = vec3();
  private readonly lastRate = vec3();
  /** Seconds spent in its own prop wash: the wobble's clock. */
  private washTime = 0;
  private climbIntegral = 0;
  private armed = false;
  /**
   * With no arm switch: seconds the quad has waited since its reset, until AUTO_ARM_SECONDS
   * arms it; and whether the throttle has been raised since (only then does landing with the
   * throttle down disarm it).
   */
  private waited = 0;
  private flown = false;
  /** Turtle mode: wanted, the motors spinning the other way; how long it has lain still, and tried;
   *  and flipped with a stick that is still held: it waits for the stick to be let go. */
  private flipping = false;
  private settling = false;
  private reversed = false;
  private lyingFor = 0;
  /** Tries that ran out: each one goes the other way over from the last. */
  private failed = 0;
  private flippingFor = 0;
  /** Angular acceleration per unit of command, rad/s² (roll, pitch, yaw). */
  private readonly authority: Vec3;

  constructor(spec: QuadSpec) {
    this.spec = spec;
    this.rates = spec.rates ?? DEFAULT_RATES;
    const { mass, size, body } = spec;
    const a = size / 2 / Math.SQRT2; // each motor's distance along x and z
    // Front right, back right, back left, front left; diagonal pairs turn the same way.
    this.at = [[a, 0, a], [a, 0, -a], [-a, 0, -a], [-a, 0, a]];
    this.spin = [-1, 1, -1, 1];
    // Each motor's model sees the pack alone, so each drains a quarter of it.
    const { capacity } = spec.battery;
    this.motors = this.at.map(() => new ElectricPower(spec.motor, spec.prop, { ...spec.battery, capacity: capacity && capacity / 4 }));
    // Mass: motors, props and ducts at the corners (a ring round each prop), the rest
    // (battery, board) in the middle.
    const outer = 0.45 * mass / 4, centre = mass - 4 * outer;
    const ring = (spec.prop.diameter / 2) ** 2 / 2;
    const box = (p: number, q: number) => centre * (p * p + q * q) / 12;
    const middle = body.width / 2.5;
    this.body = {
      mass,
      inertia: [4 * outer * (a * a + ring) + box(body.height, middle), 4 * outer * (2 * a * a + 2 * ring) + box(middle, middle), 4 * outer * (a * a + ring) + box(body.height, middle)],
    };
    // Its feet are as much lower as its springs settle: at rest the frame as drawn stands on the ground, not in it.
    const h = body.height / 2, foot = h + SETTLED, reach = body.width / 2;
    const { landing, frame } = spec.crash ?? DEFAULT_CRASH;
    this.contacts = [
      ...this.at.map((p): Contact => ({ at: [p[0], -foot, p[2]], wheel: 'skid', crashSpeed: landing })),
      // Quads bounce off things: only a hard hit ends the flight.
      { at: [reach, 0, 0], crashSpeed: frame }, { at: [-reach, 0, 0], crashSpeed: frame },
      { at: [0, 0, reach], crashSpeed: frame }, { at: [0, 0, -reach], crashSpeed: frame },
      { at: [0, h + 0.01, 0], crashSpeed: frame },
      // The middle: a gate's post or bar thinner than the gaps between the points round it
      // would otherwise reach it, with those points pushed out of opposite sides.
      { at: [0, 0, 0], crashSpeed: frame },
    ];
    this.spring = suspension(mass, 4, SETTLED);
    this.maxThrust = steadyThrust(spec, 1);
    this.hoverOutput = outputFor(spec, mass * G / 4);
    // A whole unit of roll command is about the difference between a motor at full and one
    // at idle, on each side; yaw is the props' drag torque, a small share of their thrust.
    const lever = 2 * this.maxThrust * a;
    const yaw = 4 * this.maxThrust * spec.prop.diameter * 0.03;
    this.authority = [lever / this.body.inertia[2], lever / this.body.inertia[0], yaw / this.body.inertia[1]];
    this.state = this.parked([0, 0, 0], 0);
  }

  /** Where the throttle (0..1) holds a hover, in the current assist level. */
  get hoverLever() { return TUNING[this.assist].hold ? 0.5 : this.hoverOutput; }

  /** The height of its position above its frame's legs at rest (m), as it stands on them. */
  restHeight(): number { return this.spec.body.height / 2; }

  private parked(at: Vec3, heading: number): AircraftState {
    for (const m of this.motors) m.reset();
    resetContactResult(this.touch);
    setVec(this.airspeed, 0, 0, 0);
    this.outputs.fill(0);
    setVec(this.integral, 0, 0, 0);
    setVec(this.lastRate, 0, 0, 0);
    this.climbIntegral = 0;
    this.armed = false;
    this.waited = 0;
    this.flown = false;
    this.flipping = false;
    this.reversed = false;
    this.lyingFor = 0;
    this.failed = 0;
    this.settling = false;
    this.flippingFor = 0;
    Object.assign(this.power, { rpm: 0, amps: 0, thrust: 0, charge: 1, volts: this.motors[0].state.volts });
    return { ...parkedState(at, heading, this.restHeight()), power: this.power };
  }

  reset(at: Vec3, heading = 0, spawn?: SpawnOptions) {
    this.state = this.parked(at, heading);
    this.washTime = 0;
    if (spawn?.agl && spawn.agl > 0) {
      this.armed = true;
      this.waited = AUTO_ARM_SECONDS;
      this.flown = true;
      let rpm = 0, amps = 0, thrust = 0, volts = Infinity;
      for (const m of this.motors) {
        let pushed = 0;
        for (let i = 0; i < 30; i++) pushed = m.step(this.hoverOutput, 0, 1.225, 1 / 240);
        rpm += m.state.rpm / 4;
        amps += m.state.amps;
        thrust += pushed;
        volts = Math.min(volts, m.state.volts);
      }
      this.power.rpm = rpm;
      this.power.amps = amps;
      this.power.thrust = thrust;
      this.power.volts = volts;
      this.power.charge = 1;
      this.state = { ...airborneState(at, heading, spawn.agl, spawn.speed ?? 0), power: this.power };
    }
  }

  /** The motor outputs, 0..1, as the flight controller set them last step. */
  get motorOutputs(): readonly number[] { return this.outputs; }

  step(c: Controls, dt: number, world: World, time = 0) {
    const s = this.state;
    if (s.crashed) {
      if (s.inWater) stepWaterCrash(s, this.body, this.contacts, this.spring, world, this.touch, dt);
      return;
    }
    const q = s.orientation;
    const air = world.air(s.position, time);
    setVec(f, s.velocity[0] - air.wind[0], s.velocity[1] - air.wind[1], s.velocity[2] - air.wind[2]);
    unrotateInto(vb, q, f);
    this.airspeed[0] = vb[0]; this.airspeed[1] = vb[1]; this.airspeed[2] = vb[2];

    this.control(c, dt);

    // Motors and props: thrust up the body's y at each corner, the drive's torque turning
    // the frame the other way, and the spinning props' gyroscopic push. Air crossing a disc
    // sideways is turned to go through it: that takes its sideways speed, a drag that grows
    // with the air the prop moves (momentum drag, strongest in a duct). It is most of what
    // stops a whoop when the sticks are let go.
    setVec(force, 0, 0, 0);
    setVec(moment, 0, 0, 0);
    let rpm = 0, amps = 0, thrust = 0, volts = Infinity, momentum = 0;
    const dir = this.reversed ? -1 : 1; // turtle mode: props turning backwards push down the body's y
    // Ground effect: props blowing down at the ground close under them push harder.
    rotateInto(up, q, setVec(up, 0, 1, 0));
    const ground = s.position[1] - world.heightAt(s.position[0], s.position[2], s.position[1]);
    const radius = this.spec.prop.diameter / 2, area = Math.PI * radius * radius;
    const across = magnitude(vb[0], vb[2]);
    for (let i = 0; i < 4; i++) {
      const m = this.motors[i], p = this.at[i];
      crossInto(u, s.rates, p);
      drive[0] = this.outputs[i]; drive[1] = dir * (vb[1] + u[1]); drive[2] = air.density; drive[3] = dt;
      m.turn();
      let pushed = m.state.thrust;
      if (dir > 0 && up[1] > 0 && pushed > 0) {
        const hub = ground + rotateInto(arm, q, p)[1];
        const induced = Math.sqrt(pushed / (2 * air.density * area));
        pushed *= groundEffect(hub, radius, up[1], across / Math.max(induced, 0.1));
      }
      const t = dir * pushed;
      setVec(f, -m.massFlow * (vb[0] + u[0]), t, -m.massFlow * (vb[2] + u[2]));
      addScaled(force, f, 1);
      addScaled(moment, crossInto(arm, p, f), 1);
      moment[1] -= dir * this.spin[i] * m.torque;
      momentum += dir * this.spin[i] * m.inertia * m.omega;
      rpm += m.state.rpm / 4; amps += m.state.amps; thrust += pushed; volts = Math.min(volts, m.state.volts);
    }
    moment[0] += s.rates[2] * momentum;
    moment[2] -= s.rates[0] * momentum;
    // Prop wash: sinking straight down into its own downwash (about as fast as the props push
    // air through), the props churn turbulent air and the frame wobbles; moving across, it
    // leaves the wash behind. Deterministic beats, so a flight replays the same.
    const induced = Math.sqrt(Math.max(0, thrust) / (2 * air.density * 4 * area)), sink = -vb[1];
    if (dir > 0 && sink > 0 && induced > 0.1) {
      const into = Math.max(0, 1 - Math.abs(sink / induced - 1)) / (1 + (across / induced) ** 2);
      if (into > 0) {
        this.washTime += dt;
        const t = this.washTime, k = PROP_WASH * into * thrust * magnitude(this.at[0][0], this.at[0][2]);
        moment[0] += k * (Math.sin(41 * t) + 0.7 * Math.sin(67 * t + 1));
        moment[2] += k * (Math.sin(47 * t + 2) + 0.7 * Math.sin(73 * t));
      }
    }
    // Each motor drew on the same pack: one sag for all four, a little understated.
    const power = this.power;
    power.rpm = rpm; power.amps = amps; power.thrust = thrust;
    power.volts = volts; power.charge = this.motors[0].state.charge;
    // And it is empty for all four at once.
    if (this.spec.battery.capacity && this.motors.some(isEmpty)) { for (const m of this.motors) m.state.charge = 0; power.charge = 0; }

    // The frame's drag along each body axis, and a little damping of its turning.
    const halfRho = 0.5 * air.density, { width, height } = this.spec.body, { top, side } = this.spec.drag;
    const sideDrag = halfRho * side * (width * height);
    const topDrag = halfRho * top * (width * width * 0.6);
    for (let i = 0; i < 3; i++) force[i] -= (i === 1 ? topDrag : sideDrag) * vb[i] * Math.abs(vb[i]);
    const damping = 2e-6;
    addScaled(moment, s.rates, -damping);

    rotateInto(worldForce, q, force);
    worldForce[1] -= this.spec.mass * G;
    const touch = contactForces(s, this.contacts, this.spring, 0, world, this.touch);
    limitHit(s, this.body, this.contacts, touch, worldForce, moment, dt);
    addScaled(worldForce, touch.force, 1);
    addScaled(moment, touch.moment, 1);
    integrate(s, this.body, worldForce, moment, dt);
    s.onGround = touch.onGround;
    if (touch.crashed) { s.crashed = true; s.inWater = touch.inWater; }
  }

  private rate(stick: number, axis: 'roll' | 'pitch' | 'yaw', override?: AxisRates) {
    return (override ? rateAt('actual', override, stick) : rateAt(this.rates.type, this.rates[axis], stick)) * DEG;
  }

  /** The flight controller: sticks and the aircraft's attitude to four motor outputs. */
  private control(c: Controls, dt: number) {
    const s = this.state, out = this.outputs;
    if (this.turtle(c, dt)) {
      setVec(this.integral, 0, 0, 0);
      this.climbIntegral = 0;
      return;
    }
    const mode = TUNING[this.assist];
    // Armed by its switch. With none: on its own AUTO_ARM_SECONDS after a reset (props at
    // idle), or by raising the throttle; landed with the throttle down after flying, it disarms.
    const sw = c.aux?.arm;
    if (sw !== undefined) this.armed = sw >= 0.5;
    else if (c.throttle > 0.05) {
      this.armed = this.flown = true;
      this.waited = AUTO_ARM_SECONDS; // once per reset: after a landing, the throttle arms it
    } else if (s.onGround && c.throttle < 0.02 && this.flown) this.armed = this.flown = false;
    else if (!this.armed && this.waited < AUTO_ARM_SECONDS) {
      this.waited += dt;
      if (this.waited >= AUTO_ARM_SECONDS) this.armed = true;
    }
    if (!this.armed) {
      out.fill(0);
      setVec(this.integral, 0, 0, 0);
      this.climbIntegral = 0;
      return;
    }

    // Attitude: roll right and pitch up positive, rad, from where the body's axes point.
    const q = s.orientation;
    rotateInto(up, q, setVec(up, 0, 1, 0));
    rotateInto(right, q, setVec(right, 1, 0, 0));
    rotateInto(forward, q, setVec(forward, 0, 0, 1));
    const roll = Math.atan2(-right[1], up[1]);
    const pitch = Math.asin(Math.max(-1, Math.min(1, forward[1])));

    // Turn rates asked for, rad/s: roll right, pitch up, yaw right.
    const own = mode.rate && (this.levelRates[this.assist as RatedLevel] ?? mode.rate);
    let wantRoll = this.rate(c.roll, 'roll', own), wantPitch = this.rate(c.pitch, 'pitch', own);
    const wantYaw = this.rate(c.yaw, 'yaw', own);
    if (mode.angle > 0) {
      let tiltRoll = c.roll * mode.angle, tiltPitch = c.pitch * mode.angle;
      if (mode.hold) {
        // Lean against the drift, in the heading's own frame: the sticks let go, it stops.
        const h = magnitude(forward[0], forward[2]) || 1;
        const vf = (s.velocity[0] * forward[0] + s.velocity[2] * forward[2]) / h;
        const vr = (s.velocity[0] * forward[2] - s.velocity[2] * forward[0]) / h;
        tiltPitch = clamp(tiltPitch + BRAKE * vf * (1 - Math.abs(c.pitch)), mode.angle);
        tiltRoll = clamp(tiltRoll - BRAKE * vr * (1 - Math.abs(c.roll)), mode.angle);
      }
      // The limit is on the whole tilt: both sticks to a corner lean it no further than one.
      const tilt = magnitude(tiltRoll, tiltPitch);
      if (tilt > mode.angle) {
        tiltRoll *= mode.angle / tilt;
        tiltPitch *= mode.angle / tilt;
      }
      const levelRoll = LEVEL_GAIN * (tiltRoll - roll), levelPitch = LEVEL_GAIN * (tiltPitch - pitch);
      // Horizon: levelling fades out towards full stick, where the rates take over.
      const d = mode.horizon ? Math.max(Math.abs(c.roll), Math.abs(c.pitch)) : 0;
      wantRoll = (1 - d) * levelRoll + d * wantRoll;
      wantPitch = (1 - d) * levelPitch + d * wantPitch;
    }

    // Rate PID per axis, on angular acceleration, scaled by what the motors can do.
    const now = setVec(this.measured, -s.rates[2], -s.rates[0], s.rates[1]);
    const want = setVec(this.target, wantRoll, wantPitch, wantYaw);
    const cmd = this.command;
    // Against anything, what holds it is not the motors' to turn: the error stays, and wound up it
    // ran two of them flat out with the throttle down, which kept a drone pressed into a wall.
    const held = this.touching(), grounded = held && c.throttle < 0.1;
    for (let i = 0; i < 3; i++) {
      const p = i === 2 ? 12 : 30, k = i === 2 ? 20 : 40, d = i === 2 ? 0 : 0.6;
      const error = want[i] - now[i];
      if (!grounded) this.integral[i] = clamp(this.integral[i] * (held ? 1 - dt / UNWIND : 1) + error * dt, 2);
      else this.integral[i] = 0;
      const accel = p * error + k * this.integral[i] - d * (now[i] - this.lastRate[i]) / dt;
      cmd[i] = accel / this.authority[i];
      this.lastRate[i] = now[i];
    }

    // Collective: the throttle, or in easy, a climb rate (throttle centred holds height).
    let throttle = c.throttle;
    if (mode.hold) {
      const stick = (c.throttle - 0.5) * 2;
      const climb = Math.abs(stick) < 0.1 ? 0 : stick * CLIMB;
      if (s.onGround && climb <= 0) {
        throttle = 0;
        this.climbIntegral = 0;
      } else {
        this.climbIntegral = clamp(this.climbIntegral + (climb - s.velocity[1]) * dt, 3);
        const tilt = Math.max(0.5, up[1]);
        throttle = Math.max(0, (this.hoverOutput + 0.08 * (climb - s.velocity[1]) + 0.05 * this.climbIntegral) / tilt);
      }
    }

    // Mix, Betaflight-style with airmode: the turn commands keep their authority at any
    // throttle, squeezed only when together they ask for more than the motors' range.
    let low = Infinity, high = -Infinity;
    for (let i = 0; i < 4; i++) {
      const x = this.at[i][0], z = this.at[i][2];
      out[i] = -Math.sign(x) * cmd[0] + Math.sign(z) * cmd[1] - this.spin[i] * cmd[2];
      low = Math.min(low, out[i]); high = Math.max(high, out[i]);
    }
    const squeeze = high - low > 1 ? 1 / (high - low) : 1;
    low *= squeeze; high *= squeeze;
    const base = Math.min(1 - high, Math.max(-low, throttle));
    for (let i = 0; i < 4; i++) out[i] = IDLE + (1 - IDLE) * (base + out[i] * squeeze);
  }

  /** Whether it was against anything, the ground too, in the last step. */
  private touching() { return magnitude(this.touch.force[0], this.touch.force[1], this.touch.force[2]) > 0; }

  /**
   * Turtle mode, Betaflight's flip over after crash: lying on its back or side, the motors
   * spin the other way and the props on one side lift it over the other. Easy and trainer do it
   * on their own once it lies still, sport and acro with the turtle switch on. It goes the
   * shortest way up, or with the switch on, the way a stick is pushed (roll or pitch). True
   * while it sets the outputs itself.
   */
  private turtle(c: Controls, dt: number): boolean {
    const s = this.state, out = this.outputs;
    rotateInto(up, s.orientation, setVec(up, 0, 1, 0));
    const on = (c.aux?.turtle ?? 0) >= 0.5;
    const pushed = Math.max(Math.abs(c.roll), Math.abs(c.pitch)) > TURTLE_STICK, steered = on && pushed;
    const tipped = up[1] < TIPPED, flips = tipped && (on || TURTLE_LEVELS.includes(this.assist));
    const touching = this.touching();
    this.lyingFor = tipped && !this.flipping && touching && magnitude(s.velocity[0], s.velocity[1], s.velocity[2]) < STILL
      ? this.lyingFor + dt : 0;
    // It starts lying on something, and goes on until it is the right way up (it may hop).
    if (!flips) {
      if (this.flipping && !tipped) this.settling = steered;
      this.flipping = false;
    } else if (this.flipping) {
      this.flipping = steered || (this.flippingFor += dt) < TURTLE_TRY;
      if (!this.flipping) this.failed++;
    } else this.flipping = steered ? touching : this.lyingFor >= TURTLE_WAIT;
    if (!this.flipping) this.flippingFor = 0;
    if (!tipped) this.failed = 0;
    const lying = flips && touching;
    s.turtle = lying || this.flipping ? 'flipping' : this.lyingFor >= TURTLE_WAIT ? 'waiting' : undefined;
    if (this.flipping !== this.reversed) {
      // The ESCs stop the motors before turning them the other way.
      for (let i = 0; i < this.motors.length; i++) {
        if (this.motors[i].state.rpm <= REVERSE_RPM) continue;
        out.fill(0);
        return true;
      }
      this.reversed = this.flipping;
    }
    if (!this.reversed) {
      this.settling &&= pushed && !tipped;
      const waits = lying || this.settling; // to flip, or for the stick that flipped it, which would tip it again
      if (waits) out.fill(0);
      return waits;
    }
    // The turn wanted, body axes (x, z): the sticks', or the one that brings the top up
    // (up × world up); flat on its back, any way over will do: a roll.
    let wx: number, wz: number;
    if (steered) {
      wx = -c.pitch; wz = -c.roll;
    } else {
      unrotateInto(u, s.orientation, setVec(u, -up[2], 0, up[0]));
      const n = magnitude(u[0], u[2]);
      if (n < 0.05) { wx = 0; wz = 1; } else { wx = u[0] / n; wz = u[2] / n; }
      if (this.failed % 2) { wx = -wx; wz = -wz; }
    }
    // A backwards prop pushes down the body's y: about x, the motors in front (z > 0) turn it
    // positive; about z, those on the left (x < 0).
    for (let i = 0; i < 4; i++) {
      const x = this.at[i][0], z = this.at[i][2];
      out[i] = Math.min(1, TURTLE * this.hoverOutput) * Math.max(0, Math.min(1, Math.sign(z) * wx - Math.sign(x) * wz));
    }
    return true;
  }
}

const clamp = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v));

/** One motor's thrust (N) once spooled up at this output. */
function steadyThrust(spec: QuadSpec, output: number) {
  const m = new ElectricPower(spec.motor, spec.prop, { ...spec.battery, capacity: undefined });
  let thrust = 0;
  for (let i = 0; i < 480; i++) thrust = m.step(output, 0, 1.225, 1 / 240);
  return thrust;
}

/** The output where one motor gives this thrust, standing still (a hover). */
function outputFor(spec: QuadSpec, thrust: number) {
  let low = 0, high = 1;
  for (let i = 0; i < 14; i++) {
    const mid = (low + high) / 2;
    if (steadyThrust(spec, IDLE + (1 - IDLE) * mid) < thrust) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

/**
 * A prop's thrust near the ground over its thrust out of it (Cheeseman and Bennett): 1 / (1 -
 * (R / 4z)²), z the hub's height, the gain taken down by the disc's tilt (upright: 1) and by
 * forward speed over the induced speed, which blows the wake away. z is held to 0.7 R and more:
 * the formula overstates it lower down (ESTIMATE), so the most is about 15% sitting on the ground.
 */
export function groundEffect(height: number, radius: number, upright = 1, advance = 0) {
  const z = Math.max(height, GROUND_LEAST * radius);
  const r = radius / (4 * z);
  return 1 / (1 - r * r * upright / (1 + advance * advance));
}
const GROUND_LEAST = 0.7;
/** Prop wash: the wobbling torque at its worst, a share of the thrust times a motor's arm. */
const PROP_WASH = 0.05; // ESTIMATE
