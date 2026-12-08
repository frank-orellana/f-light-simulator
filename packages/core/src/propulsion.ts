// Electric power: battery, ESC, motor and propeller, spinning up and down at the fixed step.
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
}

export interface PropSpec {
  diameter: number; // m
  pitch: number; // m: how far one turn would screw it forward
  /** Seen from behind, as the pilot sees it. Most props turn clockwise. */
  turns?: 'clockwise' | 'counterclockwise';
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
  thrust: number; // N
}

const FULL_CELL = 4.2, EMPTY_CELL = 3.5; // volts, at rest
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

export class ElectricPower {
  readonly state: PowerState = { rpm: 0, volts: 0, amps: 0, charge: 1, thrust: 0 };
  /** Prop and rotor spin, rad/s, positive in the prop's turning direction. */
  omega = 0;
  /** Motor torque on the rotor this step, N·m: the airframe gets the opposite. */
  torque = 0;
  /** Extra air speed far behind the prop (momentum theory), m/s, and that stream's radius. */
  washSpeed = 0;
  washRadius = 0;
  /** How fast the slipstream twists, rad/s, the way the prop turns: the motor's torque goes
   *  into the air as spin. */
  washSwirl = 0;
  /** Rotor inertia, kg·m². */
  readonly inertia: number;
  private readonly kv: number; // rad/s per volt
  private readonly idleCurrent: number;
  private readonly ct0: number;
  private readonly cp0: number;
  private readonly j0: number;
  private readonly disc: number; // prop disc area

  private readonly motor: MotorSpec;
  private readonly prop: PropSpec;
  private readonly battery: BatterySpec;

  constructor(motor: MotorSpec, prop: PropSpec, battery: BatterySpec) {
    this.motor = motor; this.prop = prop; this.battery = battery;
    this.kv = motor.kv * TWO_PI / 60;
    this.idleCurrent = motor.idleCurrent ?? 0.8;
    const c = propCoefficients(prop.pitch / prop.diameter);
    this.ct0 = c.thrust; this.cp0 = c.power; this.j0 = c.zeroThrust;
    this.disc = Math.PI * (prop.diameter / 2) ** 2;
    // Blades as a rod across the diameter (about 0.2 kg/m² of disc), plus the motor's bell.
    this.inertia = 0.0167 * prop.diameter ** 4 + 3e-5;
    this.reset();
  }

  reset() {
    this.omega = 0; this.torque = 0; this.washSpeed = 0; this.washRadius = 0; this.washSwirl = 0;
    Object.assign(this.state, { rpm: 0, amps: 0, charge: 1, thrust: 0 });
    this.state.volts = this.restVolts();
  }

  private restVolts() { return this.battery.cells * (EMPTY_CELL + (FULL_CELL - EMPTY_CELL) * this.state.charge); }

  /** Advances one step. axial: airspeed along the prop's axis, m/s. Returns the thrust, N. */
  step(throttle: number, axial: number, density: number, dt: number) {
    const s = this.state;
    const { cells, resistance = 0.015, capacity } = this.battery;
    const D = this.prop.diameter;
    const n = this.omega / TWO_PI; // rev/s

    // The ESC feeds the motor a share of the battery's voltage (it never brakes), and the
    // battery sags with the current it gives. Solved together: using the last step's current
    // instead swings between full and none when the pack's resistance matches the motor's.
    const rest = this.restVolts(), packResistance = cells * resistance;
    const motorAmps = Math.max(0, (throttle * rest - this.omega / this.kv)
      / (this.motor.resistance + throttle * throttle * packResistance));
    s.volts = Math.max(0, rest - throttle * motorAmps * packResistance);
    const friction = this.idleCurrent * Math.min(1, this.omega / 50);
    this.torque = (motorAmps - friction) / this.kv;
    s.amps = throttle * motorAmps;
    if (capacity) s.charge = Math.max(0, s.charge - s.amps * dt / (capacity * 3.6));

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
    const massFlow = density * this.disc * (v + this.washSpeed / 2);
    this.washSwirl = massFlow > 1e-6 ? 2 * Math.max(0, drag) / (massFlow * this.washRadius ** 2) : 0;
    return thrust;
  }
}
