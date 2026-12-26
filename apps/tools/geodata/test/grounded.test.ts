import assert from 'node:assert/strict';
import { test } from 'node:test';
import { grounded } from '../src/place/grounded.ts';

/** A box from height a to b, and a flat piece at `plate`. */
const model = (a: number, b: number, plate?: number) => {
  const points = [a, b].flatMap((z) => [[0, 0, z], [20, 0, z], [20, 20, z], [0, 20, z]] as [number, number, number][]);
  const triangles = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]] as [number, number, number][];
  if (plate !== undefined) {
    points.push([0, 0, plate], [5, 0, plate], [5, 5, plate]);
    triangles.push([8, 9, 10]);
  }
  return { points, triangles };
};
const range = ({ model: { points, triangles }, ground }: ReturnType<typeof grounded>) => {
  const z = triangles.flat().map((i) => points[i][2] - ground);
  return [Math.min(...z), Math.max(...z)];
};

test('a stray piece at sea level goes, and the building stands on its own foot', () => {
  assert.deepEqual(range(grounded(model(50, 73, 0), 2.5, 1)), [0, 23]);
  assert.deepEqual(range(grounded(model(50, 73, 0), 51, 1)), [-1, 22], 'on the recorded ground where that is near');
});

test('a foot that hangs a little over the ground comes down to it; a walkway and a part on another roof stay', () => {
  assert.deepEqual(range(grounded(model(32.5, 52.4), 28.5, 1)), [0, 23.9]);
  assert.deepEqual(range(grounded(model(35, 39), 30, 1)), [5, 9]);
  assert.deepEqual(range(grounded(model(95, 120), 30, 1)), [65, 90]);
  const sound = model(28, 40);
  assert.equal(grounded(sound, 28.5, 1).model, sound);
});
