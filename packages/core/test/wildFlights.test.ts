// Every aircraft flown with wild controls, in any attitude, wind and assist level: its flight stays numbers, and sane ones.
// fast-check makes up the flights; a failure prints its flight and its seed (the smallest such flight took it a minute to find).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fc from 'fast-check';
import { AIRCRAFT, createFlightModel, isFlyable } from '../src/aircraft.ts';
import { ASSIST_LEVELS } from '../src/assist.ts';
import { finiteState } from '../src/flightModel.ts';
import { AUX_CONTROLS, AUX_NAMES, type Controls } from '../src/input.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';
import { windyWorld } from '../src/wind.ts';
import { fieldWorld, FLAT_WORLD } from '../src/world.ts';

const STEP = 1 / 240, MOVES = 40;
/** No aircraft gets near it, m/s: the fastest dives at 100, in a wind of 40. */
const SANE = 200;
const town = fieldWorld(TOWN_AIRFIELD);

const real = (min: number, max: number) => fc.double({ min, max, noNaN: true });
const stick = fc.oneof(fc.constantFrom(-1, 0, 1), real(-1, 1));
/** A switch or lever set, each kind within what it reads. */
const aux = fc.constantFrom(...AUX_NAMES).chain((name) => {
  const spec = AUX_CONTROLS[name];
  const value = spec.kind === 'switch' ? fc.integer({ min: 0, max: spec.positions - 1 }) : 'centred' in spec ? real(-1, 1) : real(0, 1);
  return value.map((v) => ({ [name]: v }));
});
/** The controls held for a while, from one step to half a second. */
const move = fc.record({ roll: stick, pitch: stick, yaw: stick, throttle: fc.oneof(fc.constantFrom(0, 1), real(0, 1)), steps: fc.integer({ min: 1, max: 120 }), aux: fc.option(aux, { nil: undefined }) });
const flight = fc.record({
  assist: fc.constantFrom(...ASSIST_LEVELS), battery: fc.boolean(), town: fc.boolean(),
  wind: fc.option(fc.record({ speed: real(0, 30), from: real(0, 2 * Math.PI), gust: real(0, 10), seed: fc.integer({ min: 0, max: 99 }) }), { nil: undefined }),
  agl: real(20, 300), speed: real(0, 40), heading: real(0, 2 * Math.PI),
  turned: fc.option(fc.tuple(real(-1, 1), real(-1, 1), real(-1, 1), real(0.1, 1)), { nil: undefined }),
  moves: fc.array(move, { minLength: MOVES, maxLength: MOVES }),
});

for (const { id, flight: spec } of AIRCRAFT.filter(isFlyable)) {
  test(`${id}: wild flights stay finite and sane`, async () => {
    await fc.assert(fc.property(flight, (f) => {
      const model = createFlightModel(spec!, f.battery), ground = f.town ? town : FLAT_WORLD, world = f.wind ? windyWorld(ground, f.wind) : ground, s = () => model.state;
      model.assist = f.assist;
      model.reset([0, 0, 0], f.heading, { agl: f.agl, speed: f.speed });
      if (f.turned) { const size = Math.hypot(...f.turned); f.turned.forEach((v, i) => { s().orientation[i] = v / size; }); }
      let time = 0;
      const set: NonNullable<Controls['aux']> = {};
      for (const { steps, aux: one, ...sticks } of f.moves) {
        Object.assign(set, one);
        for (let i = 0; i < steps && !s().crashed; i++) {
          model.step({ ...sticks, aux: set }, STEP, world, time += STEP);
          assert.ok(finiteState(s()), `not a number after ${time} s`);
          assert.ok(Math.hypot(...s().velocity) < SANE, `${Math.hypot(...s().velocity)} m/s after ${time} s`);
        }
      }
    }), { numRuns: 60, endOnFailure: true });
  });
}
