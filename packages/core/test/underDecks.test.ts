import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AIRCRAFT, createFlightModel } from '../src/aircraft.ts';
import { NEUTRAL } from '../src/input.ts';
import { FLAT_WORLD, type World } from '../src/world.ts';

/** Flat grass with a bridge 40 m over it, everywhere. */
const UNDER: World = { ...FLAT_WORLD, heightAt: (_x, _z, below = Infinity) => (below >= 40 ? 40 : 0) };

test('every aircraft flies under a bridge as it does in the open', () => {
  for (const { id, flight } of AIRCRAFT) {
    if (!flight) continue;
    const [open, under] = [FLAT_WORLD, UNDER].map((world) => {
      const model = createFlightModel(flight);
      model.reset([0, 0, 0], 0, { agl: 3, speed: 15 });
      model.state.position[1] = 3; // reset knows no world
      for (let i = 0; i < 120; i++) model.step({ ...NEUTRAL, throttle: 0.6, roll: 0.2 }, 1 / 240, world);
      return [...model.state.position, ...model.state.orientation];
    });
    assert.deepEqual(under, open, id);
  }
});
