import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildingCover, type BuildingRow } from '../src/buildings.ts';

test('buildingCover: a point on a turned building or near its walls is covered, others are not', () => {
  // 10 m wide, 30 m long, turned to run east-west (heading 90°), centred at (100, 40).
  const rows: BuildingRow[] = [[100, 40, 10, 30, Math.PI / 2, 4, 0, 'building']];
  const covered = buildingCover(rows, 1);
  assert.equal(covered(100, 40), true);
  assert.equal(covered(114, 40), true, 'along the length, inside');
  assert.equal(covered(115.8, 40), true, 'within the margin of the end wall');
  assert.equal(covered(117, 40), false, 'past the margin');
  assert.equal(covered(100, 45.5), true, 'within the margin of the side wall');
  assert.equal(covered(100, 47), false, 'across the width, outside');
  assert.equal(covered(100, 54), false, 'would be inside if the building were not turned');
  assert.equal(covered(-100, -40), false);
});

test('buildingCover: a building across a cell edge is found from both cells', () => {
  const covered = buildingCover([[50, 0, 8, 8, 0, 3, 0, 'house']], 0);
  assert.equal(covered(47, 0), true);
  assert.equal(covered(53, 0), true);
  assert.equal(buildingCover([], 1)(0, 0), false);
});
