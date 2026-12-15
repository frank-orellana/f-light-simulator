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

test('withBuildings: a hangar door faces the nearest runway or taxiway', async () => {
  const { withBuildings, doorSide } = await import('../src/buildings.ts');
  const taxiway = { kind: 'taxiway' as const, x: 0, z: 0, width: 10, length: 400, top: 0.05, surface: 'asphalt' as const };
  // Not turned: local x is east. A hangar east of the taxiway opens to the west (-1).
  const map = { structures: [taxiway] } as unknown as Parameters<typeof withBuildings>[0];
  const out = withBuildings(map, [[60, 20, 20, 30, 0, 6, 8, 'hangar'], [-50, 0, 20, 30, 0, 6, 8, 'hangar'], [60, 60, 8, 12, 0, 3, 5, 'house']]);
  const doors = out.structures.slice(1).map((s) => s.door);
  assert.deepEqual(doors, [-1, 1, undefined], 'east of it opens west, west of it opens east, houses have none');
  // Turned half round, the same hangar's local x points west: the door is then on +x.
  const turned = { kind: 'hangar' as const, x: 60, z: 20, width: 20, length: 30, heading: Math.PI, top: 6, surface: 'concrete' as const };
  assert.equal(doorSide(turned, [taxiway]), 1);
  // The nearer of two: a runway just north of a hangar turned to run east-west.
  const runway = { kind: 'runway' as const, x: 0, z: 100, width: 30, length: 900, heading: Math.PI / 2, top: 0.05, surface: 'asphalt' as const };
  const eastWest = { kind: 'hangar' as const, x: 300, z: 70, width: 15, length: 25, heading: Math.PI / 2, top: 6, surface: 'concrete' as const };
  // heading 90°: local x = (cos, -sin) = south; the runway lies north, so the door is on -x.
  assert.equal(doorSide(eastWest, [taxiway, runway]), -1);
});
