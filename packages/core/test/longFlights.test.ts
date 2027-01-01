// Every aircraft for long with nobody at the sticks, the same each run. Alone in still air, what it has (height, speed, turning,
// what turns in it) may only grow by what its motor is given: no hit, no wreck in water and no stopped rotor makes speed from
// nothing. And as the game flies it, with gusts, pauses and crashes, on a map with water, it stays numbers and comes back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AIRCRAFT, createFlightModel, isFlyable, type FlightSpec } from '../src/aircraft.ts';
import { ASSIST_LEVELS } from '../src/assist.ts';
import { finiteState, type FlightModel } from '../src/flightModel.ts';
import { AUX_CONTROLS, AUX_NAMES, type AuxName, type Controls } from '../src/input.ts';
import { findMap } from '../src/maps.ts';
import { length, setVec } from '../src/math.ts';
import type { PropDrive } from '../src/propulsion.ts';
import type { Body } from '../src/rigidBody.ts';
import { CRASH_RESET, FlightSession, OUTSIDE_RESET } from '../src/session.ts';
import { FLAT_WORLD, type World } from '../src/world.ts';

const STEP = 1 / 240, G = 9.81;

/** Even numbers in 0..1, the same for the same seed (mulberry32). */
const dice = (seed: number) => () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ seed >>> 15, seed | 1);
  t ^= t + Math.imul(t ^ t >>> 7, t | 61);
  return ((t ^ t >>> 14) >>> 0) / 4294967296;
};

/** Sticks and switches with nobody at them: each jumps to an end, the middle or anywhere, and stays a step or up to ten seconds. */
function nobody(R: () => number) {
  const pick = <T>(from: readonly T[]) => from[Math.floor(R() * from.length)];
  const c: Controls = { roll: 0, pitch: 0, yaw: 0, throttle: 0, aux: {} }, until = [0, 0, 0, 0, 0];
  return { pick, c, at(t: number) {
    (['roll', 'pitch', 'yaw', 'throttle'] as const).forEach((name, k) => {
      if (t < until[k]) return;
      until[k] = t + pick([STEP, 0.05, 0.3, 1, 4, 10]) * R();
      c[name] = name === 'throttle' ? pick([0, 1, 1, R()]) : pick([-1, 1, 0, 0, R() * 2 - 1]);
    });
    if (t >= until[4]) {
      until[4] = t + R() * 5;
      const name: AuxName = pick(AUX_NAMES), spec = AUX_CONTROLS[name];
      if (R() < 0.3) delete c.aux![name];
      else c.aux![name] = spec.kind === 'switch' ? Math.floor(R() * spec.positions) : 'centred' in spec ? R() * 2 - 1 : R();
    }
    return c;
  } };
}

/** What a model keeps to itself, for its energy. */
interface Inside { body: Body; motors?: PropDrive[]; power?: PropDrive; driveInertia?: number }

/** What an aircraft has, J/kg: height, speed, turning, and its props, rotor and engine turning. */
function energyOf(flight: FlightSpec, model: FlightModel) {
  const inside = model as unknown as Inside, { mass, inertia } = inside.body;
  const props = inside.motors ?? (flight.model === 'airplane' ? [inside.power!] : []);
  const turning = flight.model === 'heli' ? flight.spec.rotor.rpm * Math.PI / 30 : 0;
  return () => {
    const { velocity: v, rates: w, position, rotor } = model.state;
    let twice = mass * (v[0] ** 2 + v[1] ** 2 + v[2] ** 2) + inertia[0] * w[0] ** 2 + inertia[1] * w[1] ** 2 + inertia[2] * w[2] ** 2;
    for (const p of props) twice += p.inertia * p.omega ** 2;
    if (rotor && flight.model === 'heli') twice += (flight.spec.rotor.inertia * 1.3 * rotor.rpm ** 2 + inside.driveInertia! * rotor.engine ** 2) * turning ** 2;
    return twice / 2 / mass + G * position[1];
  };
}

/** The most an engine gives, W; 0 for a motor on a battery, whose volts and amps the state has. */
const engine = (f: FlightSpec) => (f.model === 'heli' ? (f.spec.drive.kind === 'piston' ? f.spec.drive.power * 1.2 : 0)
  : f.model === 'airplane' && 'piston' in f.spec.motor ? f.spec.motor.piston.power * 1.3 : 0);

/** Grass, and west of it a lake that gets deeper, to 3 m. */
const SHORE: World = { ...FLAT_WORLD, touchAt(p, out) {
  out.depth = -p[1];
  setVec(out.normal, 0, 1, 0);
  out.surface = p[0] < 0 ? 'water' : 'grass';
  out.waterDepth = Math.min(3, Math.max(0, -p[0] * 0.3));
  return out;
} };

/** More than what was there and what the motor got, J/kg: 80 cm of height. Before limitHit (contacts.ts) a whoop's hit made 50,
 *  a wreck in water 3,500, and a helicopter with its rotor stopped 80. */
const FOUND = 8;

for (const { id, flight } of AIRCRAFT.filter(isFlyable)) {
  test(`${id}: nothing makes speed or height from nothing`, () => {
    const spec = flight!, rated = engine(spec);
    for (let seed = 1; seed <= 50; seed++) {
      const R = dice(seed * 104729), { pick, at } = nobody(R), model = createFlightModel(spec, R() < 0.5), energy = energyOf(spec, model), s = () => model.state;
      const high = R() < 0.8, world = R() < 0.5 ? SHORE : FLAT_WORLD;
      model.reset([R() * 200 - 100, 0, 0], R() * 7, high ? { agl: 4 + R() * 200, speed: R() < 0.3 ? 0 : R() * 30 } : undefined);
      if (high && R() < 0.4) {
        const q = [R() - 0.5, R() - 0.5, R() - 0.5, R() - 0.5], size = Math.hypot(...q);
        q.forEach((v, i) => { s().orientation[i] = v / size; });
        for (let i = 0; i < 3; i++) s().rates[i] = R() * 16 - 8;
      }
      // The engine runs to the end, from the start not at all, or dies on the way.
      const dies = pick([Infinity, 0, R() * 20]);
      let most = energy(), change = 0;
      for (let t = 0; t < 40 && (!s().crashed || s().inWater); t += STEP) {
        const c = at(t);
        if (t >= change) { change = t + R() * 10; model.assist = pick(ASSIST_LEVELS); }
        if (t >= dies) Object.assign(c.aux!, { engineStop: 1, throttleHold: 1, arm: 0 });
        model.step(c, STEP, world, t);
        const { power, position } = s();
        assert.ok(finiteState(s()), `seed ${seed}: not a number after ${t} s`);
        // A piston engine told to stop still gives for a moment.
        most += (rated ? (t < dies + 2 ? rated : 0) : Math.max(0, power!.volts * power!.amps)) * STEP / (model as unknown as Inside).body.mass;
        const has = energy();
        if (s().crashed && !s().inWater) break; // it lies as it was when it hit
        assert.ok(has < most + FOUND, `seed ${seed}: ${(has - most).toFixed(0)} J/kg from nothing after ${t.toFixed(2)} s, at ${length(s().velocity).toFixed(1)} m/s, ${s().inWater ? 'in water' : 'dry'}`);
        // In the air nothing but the air takes from it: what is gone is gone. Near the ground, springs give back.
        if (position[1] > 4) most = Math.min(most, has);
      }
    }
  });

  test(`${id}: no hit on grass or water, whichever way up, throws it back with more than it came with`, () => {
    for (let seed = 1; seed <= 150; seed++) {
      const R = dice(seed * 7907), model = createFlightModel(flight!, false), energy = energyOf(flight!, model), size = model.restHeight(false);
      const x = R() * 60 - 30, upright = R() < 0.5, lean = upright ? 0.12 : 1;
      model.reset([x, 0, 0], 0, { agl: upright ? size * 1.5 : size * 8 });
      const q = [R() * lean - lean / 2, upright ? 0 : R() - 0.5, R() * lean - lean / 2, upright ? 1 : R() - 0.5], long = Math.hypot(...q), now = model.state;
      q.forEach((v, i) => { now.orientation[i] = v / long; });
      setVec(now.velocity, R() * 4 - 2, -1 - R() * (R() < 0.5 ? 4 : 20), R() * 4 - 2);
      const came = energy();
      for (let t = 0; t < 1.5 && (!now.crashed || now.inWater); t += STEP) {
        model.step({ roll: 0, pitch: 0, yaw: 0, throttle: 0, aux: { arm: 0, engineStop: 1, throttleHold: 1 } }, STEP, SHORE, t);
        if (now.crashed && !now.inWater) break;
        assert.ok(energy() < came * 1.05 + 0.5, `seed ${seed}: came with ${came.toFixed(1)} J/kg, has ${energy().toFixed(1)}`);
      }
    }
  });

  test(`${id}: five minutes in the game with nobody at the sticks`, () => {
    const R = dice(id.length * 7919), { pick, at } = nobody(R), model = createFlightModel(flight!, true), session = new FlightSession(findMap('marshfield'), model);
    session.wind = 'gusty';
    let stopped = 0, crashed = 0, outside = 0, resets = 0, change = 0, launch = 0;
    for (let t = 0; t < 300;) {
      const dt = pick([1 / 60, 1 / 60, 1 / 72, 1 / 30, 0.1]), controls = at(t);
      t += dt;
      if (t >= change) { change = t + R() * 20; session.assist = pick(ASSIST_LEVELS); session.restartInPlace = R() < 0.5; }
      // Into the air somewhere, every half minute: over the river too.
      if (t >= launch) {
        launch = t + 30;
        session.resetTo([R() * 1600 - 800, 0, R() * 1600 - 800], R() * 7, { agl: 30 + R() * 60, speed: flight!.model === 'airplane' ? 25 : 0 });
      }
      if (stopped <= 0 && R() < 0.002) stopped = R() * 3;
      const before = JSON.stringify(model.state.position), paused = stopped > 0, was = session.putBack;
      session.update(dt, controls, paused ? pick([false, 'still']) : true);
      stopped -= dt;
      const s = model.state, { x0, x1, z0, z1 } = session.status.area, out = Math.max(x0 - s.position[0], s.position[0] - x1, z0 - s.position[2], s.position[2] - z1, 0);
      assert.ok(finiteState(s), `not a number after ${t} s`);
      assert.ok(length(s.velocity) < 200, `${length(s.velocity)} m/s after ${t} s`);
      if (paused) assert.equal(JSON.stringify(s.position), before, 'moved while paused');
      if (session.putBack !== was) { resets++; crashed = outside = 0; }
      if (!paused) { crashed = s.crashed ? crashed + dt : 0; outside = out > 0 && !s.crashed ? outside + dt : 0; }
      assert.ok(crashed < CRASH_RESET + 0.2 && outside < OUTSIDE_RESET + 0.2, `not put back: crashed for ${crashed} s, outside for ${outside} s`);
      assert.ok(s.position[1] > session.sim.world.heightAt(s.position[0], s.position[2], s.position[1] + 5) - 5, `under the ground after ${t} s: ${s.position}`);
      assert.ok(out < 200 * OUTSIDE_RESET, `${out} m outside`);
    }
    assert.ok(resets > 0, 'never put back');
  });
}
