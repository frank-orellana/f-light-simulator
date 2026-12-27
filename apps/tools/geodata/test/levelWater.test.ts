import { test } from 'node:test';
import assert from 'node:assert/strict';
import { easeBanks, levelSamples, WATER_TOLERANCE, waterWeights } from '../src/place/levelWater.ts';
import { levelChunk } from '../src/place/terrain.ts';

test('level ground is water; a slope and a lone pair are not', () => {
  // A river of 0.51 m between banks, two samples wide, and one that narrows to a single one.
  const heights = new Float32Array([
    4, 0.51, 0.51, 3, 5,
    5, 0.51, 0.51, 4, 6,
    6, 0.52, 0.51, 5, 7,
    7, 0.51, 6.00, 6, 8,
    8, 0.51, 7.00, 7, 9,
  ]);
  assert.deepEqual([...levelSamples(heights, 5)], [
    0, 1, 1, 0, 0,
    0, 1, 1, 0, 0,
    0, 1, 1, 0, 0,
    0, 0, 0, 0, 0,
    0, 0, 0, 0, 0,
  ]);
});

test('water strays by its own tolerance, and never by more than the ground', () => {
  const level = new Uint8Array([0, 1]);
  const [land, water] = waterWeights(level, 3);
  assert.equal(land, 1);
  assert.ok(Math.abs(3 / water - WATER_TOLERANCE) < 1e-6);
  assert.deepEqual([...waterWeights(level, 0.1)], [1, 1]);
});

test("an airport's levelling leaves the water beside it at its own height, but not under a runway", () => {
  // Land 2 to 4 m under the airport's height, sloping; a harbour from x = 200 on, 6 m under it; a level spot of an apron, 12 m wide;
  // a dry field, level and as low as water, and a level one above the airport.
  const size = 101, spacing = 4, raw = Float32Array.from({ length: size * size }, (_, n) => {
    const x = n % size * spacing, z = Math.floor(n / size) * spacing;
    return x === 320 && z === 320 ? -5.5 : x >= 200 ? -6 : x < 12 && z < 12 ? -2 : x < 100 && z >= 200 && z < 300 ? -4 : x < 100 && z >= 320 ? 9 : -2 - x * 0.01 - z * 0.001;
  });
  const axes = (x: number, z: number) => ({ along: x - 200, across: z - 80 }); // out over the harbour, to x = 300
  const runway = { id: '09/27', centre: [200, 80] as [number, number], heading: Math.PI / 2, length: 200, axes };
  // The place's water: the harbour alone.
  const water = { cell: 200, reach: 1000, rows: Array.from({ length: 10 }, (_, j) => j === 6 || j === 5 ? [6, 10] : []) };
  const { heights: ground, water: left } = levelChunk([{ name: 'X', x: 0, z: 0, radius: 2000, flatten: 0, blend: 300 }], [runway], water, -7, raw, size, spacing, 0, 0);
  const at = (x: number, z: number) => ground[z / spacing * size + x / spacing];
  assert.equal(at(240, 300), -6);
  assert.equal(at(400, 400), -6);
  assert.equal(at(320, 320), -5.5); // a mudflat
  assert.equal(at(196, 300), 0);
  assert.equal(at(4, 4), 0);
  assert.equal(left[75 * size + 60], 1);
  assert.equal(at(204, 300), 0); // the bank is in the water,
  assert.ok(at(216, 300) < 0 && at(216, 300) > -6);
  for (let n = 0; n < raw.length; n++) if (n % size * spacing < 200) assert.equal(ground[n], 0); // so no land sinks
  assert.equal(left[1 * size + 1], 0);
  assert.equal(at(48, 248), 0);
  assert.equal(at(48, 360), 0);
  assert.equal(at(280, 80), 0);
  assert.equal(at(400, 80), -6);
});

test('the mesh has room at a bank, but not on its land, the water farther out or the edge of its square', () => {
  const size = 17, heights = Float32Array.from({ length: size * size }, (_, n) => (n % size < 8 ? 0 : -5));
  const ease = (water: Uint8Array) => easeBanks(new Float32Array(size * size).fill(1), heights, water, size, 4, 0.3);
  const weights = ease(Uint8Array.from(heights, (h) => +(h < 0))), at = (i: number, j: number) => weights[j * size + i];
  assert.ok(Math.abs(at(8, 8) - 0.2) < 1e-6);
  assert.deepEqual([at(7, 8), at(14, 8), at(8, 0), at(8, 16)], [1, 1, 1, 1]);
  assert.ok(ease(new Uint8Array(size * size)).every((w) => w === 1), 'a slope with no water keeps to its own');
});
