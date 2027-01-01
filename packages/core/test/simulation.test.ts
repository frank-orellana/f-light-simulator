import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AIRCRAFT, createFlightModel, isFlyable } from '../src/aircraft.ts';
import { finiteState, type AircraftState } from '../src/flightModel.ts';
import { NEUTRAL } from '../src/input.ts';
import { MAX_ADVANCE, Simulation, STEP } from '../src/simulation.ts';

const flyable = AIRCRAFT.filter(isFlyable);
const flying = (a: typeof flyable[number]) => {
  const model = createFlightModel(a.flight!), sim = new Simulation();
  model.reset([0, 0, 0], 0, { agl: 100, speed: a.flight!.model === 'airplane' ? 15 : 0 });
  sim.add('me', model);
  return { model, sim };
};

test('every aircraft flies in numbers, parked and in the air', () => {
  for (const a of flyable) {
    const { model, sim } = flying(a);
    for (let i = 0; i < 10; i++) sim.advance(0.1, () => ({ ...NEUTRAL, throttle: 0.6 }));
    assert.ok(finiteState(model.state), a.id);
    model.reset([0, 0, 0]);
    assert.ok(finiteState(model.state), `${a.id} parked`);
    sim.advance(0.1, () => NEUTRAL);
    assert.ok(finiteState(model.state), `${a.id} parked, stepped`);
  }
});

test('the first step whose state is no number is the last of the frame', () => {
  const wrong: [string, (s: AircraftState) => void][] = [
    ['position', (s) => { s.position[1] = NaN; }], ['velocity', (s) => { s.velocity[0] = Infinity; }],
    ['orientation', (s) => { s.orientation[3] = NaN; }], ['rates', (s) => { s.rates[2] = NaN; }],
    ['motor', (s) => { if (s.power) s.power.rpm = NaN; else s.rotor!.rpm = NaN; }],
  ];
  for (const a of flyable) for (const [what, spoil] of wrong) {
    const { model, sim } = flying(a), step = model.step.bind(model);
    let steps = 0;
    model.step = (...args) => { step(...args); if (++steps === 3) spoil(model.state); };
    sim.advance(0.1, () => NEUTRAL);
    assert.equal(steps, 3, `${a.id}, ${what}`);
    model.step = step;
    model.reset([0, 0, 0]);
    sim.advance(0.1, () => NEUTRAL);
    assert.ok(finiteState(model.state), `${a.id}, ${what}: flies on once put back`);
  }
});

test('controls that are no number stop the flight within a frame, not hang it', () => {
  for (const a of flyable) {
    const { model, sim } = flying(a);
    let read = 0;
    sim.advance(0.1, () => { read++; return { ...NEUTRAL, roll: NaN, throttle: NaN }; });
    assert.ok(!finiteState(model.state) && read < 5, `${a.id}: ${read} steps`);
  }
});

test('an elapsed that is no number passes no time, and the next frame flies', () => {
  const { sim } = flying(flyable[0]);
  for (const bad of [NaN, Infinity, -Infinity]) sim.advance(bad, () => NEUTRAL);
  assert.equal(sim.time, 0);
  assert.equal(sim.ahead, 0);
  sim.advance(STEP * 2.5, () => NEUTRAL);
  assert.ok(Math.abs(sim.time - STEP * 2) < 1e-12);
});

test('a step that throws is not flown again, and what it left of its frame adds up to no leap later', () => {
  const { model, sim } = flying(flyable[0]), step = model.step.bind(model);
  let fail = true, steps = 0;
  model.step = (...args) => { steps++; if (fail) throw new Error('step'); step(...args); };
  for (let i = 0; i < 100; i++) assert.throws(() => sim.advance(0.1, () => NEUTRAL), /step/);
  assert.equal(steps, 100);
  fail = false;
  sim.advance(0.1, () => NEUTRAL);
  assert.ok(steps - 100 <= MAX_ADVANCE / STEP + 1, `${steps - 100} steps at once`);
});
