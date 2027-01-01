// Power: a propeller turned by an electric motor (battery, ESC, motor) or a piston engine,
// spinning up and down at the fixed step.
// Simple coefficient models, good enough for the feel: thrust that falls with airspeed, a
// motor that takes a moment to spool, a battery that sags under load and (optionally) runs
// down. Allocation-free: numbers only.

export interface MotorSpec {
  /** rpm per volt, unloaded. */
  kv: number;
  /** Winding resistance, ohms. */
  resistance: number;
  /** Current with no load, amps: friction and iron losses. */
  idleCurrent?: number;
  /** What turns besides the prop (the bell), kg·m²; default 3e-5, an RC airplane's motor. */
  inertia?: number;
  /** The ESC brakes the motor when asked for less (damped mode, as quads' ESCs run): it slows
   *  as quickly as it speeds up, and the energy goes back to the battery. Default: it coasts. */
  braking?: boolean;
}

export interface PropSpec {
  diameter: number; // m
  pitch: number; // m: how far one turn would screw it forward
  /** Seen from behind, as the pilot sees it. Most props turn clockwise. */
  turns?: 'clockwise' | 'counterclockwise';
  /** Default 2. More blades: more thrust and drag from the same disc, not in proportion. */
  blades?: number;
  /** Measured static thrust and power coefficients (blades and any duct included), in place of
   *  the fit below. */
  coefficients?: { thrust: number; power: number };
}

export interface BatterySpec {
  cells: number; // lithium polymer, in series
  /** Internal resistance per cell, ohms. */
  resistance?: number;
  /** mAh. Missing: the battery never runs down (it still sags under load). */
  capacity?: number;
}

/** What the power system shows: for instruments, telemetry and tests. */
export interface PowerState {
  rpm: number;
  volts: number; // battery, under load
  amps: number; // from the battery
  /** Battery charge left, 0..1. */
  charge: number;
  /** A piston engine's fuel left, 0..1; missing where fuel is not counted. */
  fuel?: number;
  thrust: number; // N
}

export const FULL_CELL = 4.2, EMPTY_CELL = 3.5; // volts, at rest
const TWO_PI = 2 * Math.PI;

/** Static thrust and power coefficients and the advance ratio where thrust ends, from the
 *  pitch-to-diameter ratio: a fit to typical RC props (APC-like). */
export function propCoefficients(pitchRatio: number) {
  return {
    thrust: 0.15 * pitchRatio ** 0.6,
    power: 0.075 * pitchRatio ** 1.2,
    zeroThrust: 1.2 * pitchRatio,
  };
}

/**
 * What a drive's turn() goes by: the throttle; the airspeed along the prop's axis, m/s; the air's density; and the step,
 * s. Left here, not passed: V8 makes an object, 16 bytes, of each fraction passed to a call that it does not inline, and
 * of the one returned, and a quad's four motors turn 240 times a second (pnpm alloc).
 */
export const drive = new Float64Array(4);

/**
 * A fixed-pitch propeller and whatever turns it: the drives below set `torque` each step,
 * then spin() turns the prop. Positive spin is the prop's turning direction.
 */
export abstract class PropDrive {
  readonly state: PowerState = { rpm: 0, volts: 0, amps: 0, charge: 1, thrust: 0 };
  /** Prop and rotor spin, rad/s, positive in the prop's turning direction. */
  omega = 0;
  /** Motor or engine torque on the rotor this step, N·m: the airframe gets the opposite. */
  torque = 0;
  /** Extra air speed far behind the prop (momentum theory), m/s, and that stream's radius. */
  washSpeed = 0;
  washRadius = 0;
  /** Air through the disc, kg/s (momentum theory). */
  massFlow = 0;
  /** How fast the slipstream twists, rad/s, the way the prop turns: the motor's torque goes
   *  into the air as spin. */
  washSwirl = 0;
  /** Rotor inertia, kg·m². */
  readonly inertia: number;
  protected readonly ct0: number;
  protected readonly cp0: number;
  private readonly j0: number;
  private readonly disc: number; // prop disc area
  protected readonly prop: PropSpec;

  /** inertia: of what turns with the prop, besides its blades. */
  constructor(prop: PropSpec, inertia: number) {
    this.prop = prop;
    const c = propCoefficients(prop.pitch / prop.diameter);
    const blades = ((prop.blades ?? 2) / 2) ** 0.8;
    this.ct0 = prop.coefficients?.thrust ?? c.thrust * blades;
    this.cp0 = prop.coefficients?.power ?? c.power * blades;
    this.j0 = c.zeroThrust;
    this.disc = Math.PI * (prop.diameter / 2) ** 2;
    // Blades as a rod across the diameter (about 0.2 kg/m² of disc).
    this.inertia = 0.0167 * prop.diameter ** 4 * (prop.blades ?? 2) / 2 + inertia;
  }

  reset() {
    this.omega = 0; this.torque = 0; this.washSpeed = 0; this.washRadius = 0; this.washSwirl = 0; this.massFlow = 0;
    Object.assign(this.state, { rpm: 0, amps: 0, charge: 1, thrust: 0 });
  }

  /** Advances one step. axial: airspeed along the prop's axis, m/s. Returns the thrust, N. */
  step(throttle: number, axial: number, density: number, dt: number): number {
    drive[0] = throttle; drive[1] = axial; drive[2] = density; drive[3] = dt;
    this.turn();
    return this.state.thrust;
  }

  /** Advances one step by what is in `drive`; the thrust is in state.thrust. */
  abstract turn(): void;

  /** Turns the prop one step with this step's torque. */
  protected spin() {
    const s = this.state, axial = drive[1], density = drive[2], dt = drive[3];
    const D = this.prop.diameter;
    const n = this.omega / TWO_PI; // rev/s
    // The propeller: thrust falls as the advance ratio J grows; past zeroThrust it brakes,
    // and with no power it windmills (negative torque) in a dive.
    let thrust = 0, drag = 0;
    if (n > 0.5) {
      const J = Math.max(0, axial) / (n * D);
      const ct = this.ct0 * Math.max(-0.6, 1 - J / this.j0);
      const cp = this.cp0 * Math.max(-0.3, 1 - (J / (1.4 * this.j0)) ** 2);
      thrust = ct * density * n * n * D ** 4;
      drag = cp * density * n * n * D ** 5 / TWO_PI;
    }
    this.omega = Math.max(0, this.omega + (this.torque - drag) / this.inertia * dt);
    s.rpm = this.omega * 60 / TWO_PI;
    s.thrust = thrust;

    // Slipstream: far behind the prop the air moves washSpeed faster, in a narrower stream.
    const v = Math.max(0, axial);
    this.washSpeed = thrust > 0 ? Math.sqrt(v * v + 2 * thrust / (density * this.disc)) - v : 0;
    this.washRadius = this.prop.diameter / 2
      * Math.sqrt((v + this.washSpeed / 2) / Math.max(1e-6, v + this.washSpeed));
    // A stream turning as one body carries the prop's torque away: Q = ṁ·Ω·R²/2.
    const massFlow = this.massFlow = density * this.disc * (v + this.washSpeed / 2);
    this.washSwirl = massFlow > 1e-6 ? 2 * Math.max(0, drag) / (massFlow * this.washRadius ** 2) : 0;
  }
}

export class ElectricPower extends PropDrive {
  private readonly kv: number; // rad/s per volt
  private readonly idleCurrent: number;
  private readonly motor: MotorSpec;
  private readonly battery: BatterySpec;

  constructor(motor: MotorSpec, prop: PropSpec, battery: BatterySpec) {
    super(prop, motor.inertia ?? 3e-5); // the motor's bell
    this.motor = motor; this.battery = battery;
    this.kv = motor.kv * TWO_PI / 60;
    this.idleCurrent = motor.idleCurrent ?? 0.8;
    this.reset();
  }

  override reset() {
    super.reset();
    this.state.volts = this.restVolts();
  }

  private restVolts() { return this.battery.cells * (EMPTY_CELL + (FULL_CELL - EMPTY_CELL) * this.state.charge); }

  turn() {
    const s = this.state, throttle = drive[0], dt = drive[3];
    const { cells, resistance = 0.015, capacity } = this.battery;
    // The ESC feeds the motor a share of the battery's voltage, and the battery sags with the
    // current it gives; a braking ESC also lets the current run back (regeneration). Solved
    // together: using the last step's current instead swings between full and none when the
    // pack's resistance matches the motor's.
    const rest = this.restVolts(), packResistance = cells * resistance;
    const wanted = (throttle * rest - this.omega / this.kv)
      / (this.motor.resistance + throttle * throttle * packResistance);
    // Empty, the pack gives nothing more: the speed controller stops the motor, which coasts.
    const motorAmps = capacity && s.charge === 0 ? 0 : this.motor.braking ? wanted : Math.max(0, wanted);
    s.volts = Math.max(0, rest - throttle * motorAmps * packResistance);
    const friction = this.idleCurrent * Math.min(1, this.omega / 50);
    this.torque = (motorAmps - friction) / this.kv;
    s.amps = throttle * motorAmps;
    if (capacity) s.charge = Math.min(1, Math.max(0, s.charge - s.amps * dt / (capacity * 3.6)));
    this.spin();
  }
}

/** A piston engine turning a fixed-pitch propeller directly, as on most light aircraft. */
export interface PistonSpec {
  /** Rated power at sea level with the throttle open, W, at ratedRpm. */
  power: number;
  ratedRpm: number;
  /** With the throttle closed, standing still. */
  idleRpm: number;
  /** Crankshaft, flywheel and hub, kg·m². Default 0.5. */
  inertia?: number;
  /** Usable fuel, litres. Missing: the tanks never run dry. */
  fuel?: number;
}

/** Engine friction and pumping at the rated rpm, as a share of the torque: grows with rpm. */
const PISTON_FRICTION = 0.1;
const SEA_LEVEL_DENSITY = 1.225;
/** Fuel burnt per joule of shaft work, litres: avgas at 0.4 lb/hp/h (0.24 kg/kWh) and 0.72 kg/L. */
const FUEL_PER_JOULE = 0.243 / 3.6e6 / 0.72;

/**
 * About the same torque at any rpm, so power grows with rpm; the throttle sets how much of
 * it. Closed, the engine still idles. Power falls with altitude as the air thins (Gagg and
 * Ferrar). Fuel burns with the work done, when the spec counts it; dry, the engine stops. No
 * mixture or carburettor heat yet; the starter is implied.
 */
export class PistonPower extends PropDrive {
  private readonly maxTorque: number;
  private readonly ratedOmega: number;
  /** Share of the torque with the throttle closed: what holds idleRpm standing still. */
  private readonly idleShare: number;
  /** Usable fuel, litres; undefined: not counted. */
  private readonly tanks?: number;

  constructor(engine: PistonSpec, prop: PropSpec) {
    super(prop, engine.inertia ?? 0.5);
    this.tanks = engine.fuel;
    this.ratedOmega = engine.ratedRpm * TWO_PI / 60;
    this.maxTorque = engine.power / this.ratedOmega;
    const n = engine.idleRpm / 60, idleOmega = n * TWO_PI;
    const propTorque = this.cp0 * SEA_LEVEL_DENSITY * n * n * prop.diameter ** 5 / TWO_PI;
    const friction = PISTON_FRICTION * this.maxTorque * idleOmega / this.ratedOmega;
    this.idleShare = Math.min(1, (propTorque + friction) / this.maxTorque);
    this.reset();
  }

  override reset() {
    super.reset();
    this.state.fuel = this.tanks ? 1 : undefined;
  }

  /** throttle below 0: the engine stopped (no fuel, no spark), the prop windmilling. */
  turn() {
    const throttle = drive[0], density = drive[2], dt = drive[3];
    const air = Math.max(0, (density / SEA_LEVEL_DENSITY - 0.12) / 0.88);
    const dry = this.state.fuel === 0;
    const open = throttle < 0 || dry ? 0 : this.idleShare + (1 - this.idleShare) * Math.min(1, throttle);
    const friction = PISTON_FRICTION * this.maxTorque * this.omega / this.ratedOmega;
    const work = this.maxTorque * open * air;
    this.torque = work - friction; // below zero: engine braking
    if (this.tanks && this.state.fuel !== undefined) {
      this.state.fuel = Math.max(0, this.state.fuel - work * Math.abs(this.omega) * dt * FUEL_PER_JOULE / this.tanks);
    }
    this.spin();
  }
}
