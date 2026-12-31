import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dryShores } from '../src/place/lakeShore.ts';

const N = 20;
const all = (is: (i: number, j: number) => boolean) => Uint8Array.from({ length: N * N }, (_, at) => +is(at % N, Math.floor(at / N)));

test("a low lake's outline is dry where the ground is higher; what is lower stays, as the river under its dam", async () => {
  const wet = all((i) => i !== 10), before = wet.slice();
  // Left of the dry column a lake at 328 m with a slope at its west; right of it a river that falls 1 m a cell, with no slope to dry.
  const dried = await dryShores(wet, N, async (i, j) => (i < 4 ? 328 + (4 - i) * 4 : i < 10 ? 328 : 200 + j));
  assert.equal(dried, 4 * N);
  for (let at = 0; at < wet.length; at++) assert.equal(wet[at], at % N < 4 ? 0 : before[at]);
});

test('water below the level of the lake that it is one body with stays', async () => {
  const wet = all(() => true);
  assert.equal(await dryShores(wet, N, async (i) => (i < 15 ? 328 : 197)), 0);
});

test('the sea measured at low water keeps its flats and beaches', async () => {
  const wet = all(() => true);
  assert.equal(await dryShores(wet, N, async (i) => (i < 15 ? -2 : 1.8)), 0);
});
