import assert from 'node:assert/strict';
import { test } from 'node:test';
import { geoToLocal } from '../src/place/simCore.ts';
import { treesOffWalls } from '../src/place/steep.ts';

const origin = { lat: 36.06, lon: -112.14 };
/** Ground that rises to the east by slope(x), whatever the north. */
const rising = (slope: number) => async (lat: number, lon: number) => slope * geoToLocal({ ...origin, elevation: 0 }, lat, lon)[0];
const trees = [{ x: 0, z: 0 }, { x: 500, z: -300 }];
const where = (t: { x: number; z: number }) => [t.x, t.z] as const;

test('treesOffWalls: a wooded slope keeps its trees, a wall has none', async () => {
  assert.deepEqual(await treesOffWalls(origin, trees, where, rising(0.9)), trees); // 42°
  assert.deepEqual(await treesOffWalls(origin, trees, where, rising(1.2)), []); // 50°
});

test('treesOffWalls: only the trees on the wall go, the ones above and below it stay', async () => {
  const cliff = async (lat: number, lon: number) => Math.min(80, Math.max(0, 4 * (await rising(1)(lat, lon) - 100)));
  const row = [50, 110, 160].map((x) => ({ x, z: 20 }));
  assert.deepEqual(await treesOffWalls(origin, row, where, cliff), [row[0], row[2]]);
});
