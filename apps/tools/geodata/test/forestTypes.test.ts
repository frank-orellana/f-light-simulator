import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plantTreeRecords, type TreeGround } from '../src/place/features.ts';
import { coniferShare } from '../src/place/forestTypes.ts';
import { ESA_WORLDCOVER_FOREST } from '../src/place/recipes.ts';

test('the share of conifers is the mean of the forest round a place; unknown cells say nothing', () => {
  assert.ok(Math.abs(coniferShare(() => 1, 100, 100)! - 0.95) < 1e-9);
  const half = coniferShare((i) => (i < 100 ? 1 : i > 100 ? 4 : 0), 100, 100)!;
  assert.ok(Math.abs(half - (0.95 + 0.08) / 2) < 1e-9);
  assert.ok(Math.abs(coniferShare((i) => (i > 110 ? 2 : 255), 100, 100)! - 0.02) < 1e-9, 'the nearest forest, where there is none here');
  assert.equal(coniferShare(() => 0, 100, 100), undefined);
});

test('the map says which trees, not where: the same places, other kinds; mangroves stay as they are', () => {
  const ground: TreeGround = { forest: ESA_WORLDCOVER_FOREST, treeless: () => false, onBuilding: () => false, classAt: (x) => (x < 0 ? 95 : 10) };
  const share = (trees: ReturnType<typeof plantTreeRecords>) => trees.filter((t) => t.species % 2).length / trees.length;
  const plain = plantTreeRecords(ground, 400), pines = plantTreeRecords({ ...ground, conifersAt: () => 0.95 }, 400);
  assert.deepEqual(pines.map((t) => [t.x, t.z, t.height]), plain.map((t) => [t.x, t.z, t.height]));
  assert.ok(Math.abs(share(plain.filter((t) => t.x >= 0)) - 0.35) < 0.05);
  assert.ok(share(pines.filter((t) => t.x >= 0)) > 0.9);
  assert.ok(share(pines.filter((t) => t.x < 0)) < 0.1);
  assert.deepEqual(plantTreeRecords({ ...ground, conifersAt: () => undefined }, 400), plain, 'unknown: the usual mix');
});
