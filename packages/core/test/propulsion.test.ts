import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ComponentAirplane } from '../src/airplane.ts';
import { cadetSpec } from '../src/aircraft.ts';
import { NEUTRAL } from '../src/input.ts';
import { ElectricPower, PistonPower, propCoefficients } from '../src/propulsion.ts';
import { FLAT_WORLD } from '../src/world.ts';

const CADET = cadetSpec();

const DT = 1 / 240;
const motor = { kv: 1000, resistance: 0.08 };
const prop = { diameter: 0.254, pitch: 0.152 };
const spin = (p: ElectricPower | PistonPower, throttle: number, axial: number, seconds: number, density = 1.225) => {
  for (let i = 0; i < seconds / DT; i++) p.step(throttle, axial, density, DT);
};

test('a 10x6 prop: typical coefficients, thrust gone near its pitch speed', () => {
  const c = propCoefficients(0.6);
  assert.ok(c.thrust > 0.09 && c.thrust < 0.13 && c.power > 0.03 && c.power < 0.05);
  const p = new ElectricPower(motor, prop, { cells: 3 });
  spin(p, 1, 0, 1);
  const pitchSpeed = prop.pitch * p.state.rpm / 60;
  spin(p, 1, pitchSpeed * 1.25, 1); // a little past it, as the prop's blades are twisted
  assert.ok(Math.abs(p.state.thrust) < 1, `thrust ${p.state.thrust}`);
});

test('thrust falls as airspeed grows; the wash and its swirl follow the thrust', () => {
  const p = new ElectricPower(motor, prop, { cells: 3 });
  spin(p, 1, 0, 1);
  const still = { thrust: p.state.thrust, wash: p.washSpeed, swirl: p.washSwirl };
  spin(p, 1, 15, 1);
  assert.ok(p.state.thrust < still.thrust * 0.7);
  assert.ok(still.wash > 10 && p.washSpeed < still.wash && still.swirl > 0);
});

test('the battery sags under load, recovers at idle, and runs down when it has a capacity', () => {
  const p = new ElectricPower(motor, prop, { cells: 3, capacity: 100 }); // a tiny pack
  const rest = p.state.volts;
  spin(p, 1, 0, 1);
  assert.ok(p.state.volts < rest - 0.5 && p.state.amps > 15, `${p.state.volts} V ${p.state.amps} A`);
  const rpm = p.state.rpm;
  spin(p, 1, 0, 30);
  assert.ok(p.state.charge < 0.2 && p.state.rpm < rpm, `charge ${p.state.charge} rpm ${p.state.rpm}`);
  const endless = new ElectricPower(motor, prop, { cells: 3 });
  spin(endless, 1, 0, 30);
  assert.equal(endless.state.charge, 1);
});

test('a big pack on a low-resistance motor settles: no current swinging between steps', () => {
  // The Kestrel's setup: the pack's resistance (4 × 15 mΩ) equals the motor's.
  const p = new ElectricPower({ kv: 600, resistance: 0.06 }, { diameter: 0.305, pitch: 0.152 }, { cells: 4 });
  spin(p, 1, 0, 1);
  const before = p.state.amps;
  spin(p, 1, 0, DT);
  assert.ok(before > 10 && Math.abs(p.state.amps - before) < 0.1, `${before} A then ${p.state.amps} A`);
  assert.ok(p.state.volts < 16.8 - 0.5, `${p.state.volts} V`);
});

/** An airborne Cadet after `seconds` at this throttle. */
function flown(throttle: number, seconds: number) {
  const m = new ComponentAirplane(CADET);
  Object.assign(m.state, { onGround: false });
  m.state.position[1] = 300;
  m.state.velocity[2] = 12;
  for (let i = 0; i < seconds / DT; i++) {
    m.step({ ...NEUTRAL, throttle }, DT, FLAT_WORLD);
  }
  return m;
}

test('the prop turns clockwise seen from behind, so the motor rolls the airframe left', () => {
  // From a standstill in the air, a throttle burst: the slipstream's twist over the wing roots
  // cancels only part of the torque, so the airframe starts rolling left (positive z rate).
  const m = new ComponentAirplane(CADET);
  m.state.position[1] = 50;
  m.state.onGround = false;
  for (let i = 0; i < 24; i++) m.step({ ...NEUTRAL, throttle: 1 }, DT, FLAT_WORLD);
  assert.ok(m.state.rates[2] > 0.01, `roll rate ${m.state.rates[2]}`);
});

test('gyroscope: pitching up with the prop spinning yaws the nose right', () => {
  const spinning = flown(1, 0.5);
  const idle = flown(0, 0.5);
  for (const m of [spinning, idle]) {
    for (let i = 0; i < 12; i++) {
      m.state.rates.splice(0, 3, -2, m.state.rates[1], 0); // nose up at 2 rad/s
      m.step({ ...NEUTRAL, throttle: m === spinning ? 1 : 0 }, DT, FLAT_WORLD);
    }
  }
  assert.ok(spinning.state.rates[1] - idle.state.rates[1] > 0.01,
    `yaw ${spinning.state.rates[1]} vs ${idle.state.rates[1]}`);
});

test('a piston engine: idles where it should, revs up with throttle and airspeed, loses power up high', () => {
  const engine = { power: 120e3, ratedRpm: 2700, idleRpm: 700 };
  const prop = { diameter: 1.9, pitch: 1.4 };
  const idle = new PistonPower(engine, prop);
  spin(idle, 0, 0, 10);
  assert.ok(Math.abs(idle.state.rpm - 700) < 20, `idle ${idle.state.rpm}`);
  const full = new PistonPower(engine, prop);
  spin(full, 1, 0, 10);
  assert.ok(full.state.rpm > 2000 && full.state.rpm < 2600, `static ${full.state.rpm}`); // fixed pitch: below rated
  assert.ok(full.state.thrust > 2500, `static thrust ${full.state.thrust}`);
  assert.ok(full.torque > 0, 'the airframe feels the engine torque');
  const static_ = { rpm: full.state.rpm, thrust: full.state.thrust };
  spin(full, 1, 55, 10);
  assert.ok(full.state.rpm > static_.rpm + 150, `cruise ${full.state.rpm}`); // the prop unloads
  const high = new PistonPower(engine, prop);
  spin(high, 1, 0, 10, 0.9); // about 3 km up
  assert.ok(high.state.thrust < static_.thrust * 0.75 && high.state.rpm < static_.rpm, `3 km ${high.state.thrust} N`);
});

test('a braking ESC slows the prop as quickly as it spins it up; one that coasts lags', () => {
  const whoop = { kv: 20500, resistance: 0.215, inertia: 1e-9 }, small = { diameter: 0.0406, pitch: 0.0356, blades: 3 };
  const coast = new ElectricPower(whoop, small, { cells: 1 });
  const brake = new ElectricPower({ ...whoop, braking: true }, small, { cells: 1 });
  for (const p of [coast, brake]) { spin(p, 0.6, 0, 0.5); spin(p, 0.06, 0, 0.05); }
  assert.ok(brake.state.rpm < coast.state.rpm * 0.75, `${brake.state.rpm} vs ${coast.state.rpm}`);
});
