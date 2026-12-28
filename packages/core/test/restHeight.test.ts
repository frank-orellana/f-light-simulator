import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFlightModel, findAircraft } from '../src/aircraft.ts';

// The height shown is the position above the aircraft's lowest point at rest: standing on its wheels, skids or frame's legs,
// or floating on the water. At rest that height reads 0, so the readout must take the rest height off the position.
const KINDS: [id: string, afloat: boolean][] = [
  ['cadet', false], ['tourer', false], ['floatplane', true], ['floatplane', false],
  ['heliTrainer', false], ['heliPiston', false], ['whoop', false], ['racer', false],
];

for (const [id, afloat] of KINDS) {
  test(`${id}${afloat ? ' afloat' : ''}: at rest its height reads 0`, () => {
    const model = createFlightModel(findAircraft(id)!.flight!);
    model.reset([0, 0, 0], 0, afloat ? { afloat: true } : undefined);
    const rest = model.restHeight(afloat);
    assert.ok(rest > 0, `rest height ${rest}`);
    assert.ok(Math.abs(model.state.position[1] - rest) < 1e-9, `position ${model.state.position[1]} is not its rest height ${rest}`);
  });
}

test('a seaplane afloat rests on its floats, not its wheels', () => {
  const model = createFlightModel(findAircraft('floatplane')!.flight!);
  assert.notEqual(model.restHeight(true), model.restHeight(false));
});
