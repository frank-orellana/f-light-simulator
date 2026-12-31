import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildingCover, fromRows, withBuildings, withDoors, type BuildingRow } from '../src/buildings.ts';
import { doorsOn, facing, paintsFor } from '../src/hangars.ts';
import type { FieldMap, Structure } from '../src/map.ts';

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

const paving = (s: Partial<Structure>): Structure => ({ kind: 'taxiway', x: 0, z: 0, width: 10, length: 400, top: 0.05, surface: 'asphalt', ...s });
const hangar = (s: Partial<Structure>): Structure => ({ kind: 'hangar', x: 60, z: 20, width: 20, length: 30, top: 6, surface: 'concrete', ...s });

test('withBuildings: a hangar opens towards the nearest runway or taxiway', () => {
  const taxiway = paving({});
  // Not turned: local x is east. A hangar east of the taxiway opens to the west (side 3).
  const map = { structures: [taxiway] } as unknown as FieldMap;
  const out = withBuildings(map, [[60, 20, 20, 30, 0, 6, 8, 'hangar'], [-50, 0, 20, 30, 0, 6, 8, 'hangar'], [60, 60, 8, 12, 0, 3, 5, 'house']]);
  assert.deepEqual(out.structures.slice(1).map((s) => s.doors?.map((d) => d.side)), [[3], [1], undefined], 'east of it opens west, west of it opens east, houses have none');
  // Turned half round, the same hangar's local x points west.
  assert.equal(facing(hangar({ heading: Math.PI }), [taxiway]), 1);
  // The nearer of two: a runway just north of a hangar turned to run east-west, whose local x is south.
  const runway = paving({ kind: 'runway', z: 100, width: 30, length: 900, heading: Math.PI / 2 });
  const eastWest = { x: 300, z: 70, width: 15, length: 25, heading: Math.PI / 2 };
  assert.equal(facing(hangar(eastWest), [taxiway, runway]), 3);
  // A gable end that faces it has the door as well: this one's length runs north.
  assert.equal(facing(hangar({ ...eastWest, heading: 0 }), [taxiway, runway]), 0);
});

test('doorsOn: a long narrow hangar is a row of small ones, on both sides where it is two deep', () => {
  const row = doorsOn(hangar({ width: 17, length: 87 }), 0);
  assert.deepEqual([...new Set(row.map((d) => d.side))], [1, 3]);
  assert.equal(row.length, 14);
  for (const { along, width } of row) assert.ok(Math.abs(along) + width / 2 < 87 / 2);
  // Its ridge across a row one deep: the doors are on the end walls, the long ones.
  assert.deepEqual([...new Set(doorsOn(hangar({ width: 60, length: 11 }), 2).map((d) => d.side))], [2]);
  assert.equal(doorsOn(hangar({}), 3).length, 1);
});

test('fromRows: what is known of a building\'s looks comes with it', () => {
  const [plain, lean] = fromRows([[0, 0, 8, 12, 0, 3, 5, 'house'], [0, 0, 8, 12, 0, 3, 5, 'building', 0, { roof: 'lean', walls: 'cream', cover: 'charcoal' }]]);
  assert.deepEqual([plain.roof, plain.walls, plain.joined], [undefined, undefined, undefined]);
  assert.deepEqual([lean.roof, lean.walls, lean.cover, lean.joined], ['lean', 'cream', 'charcoal', undefined]);
});

test('paintsFor: the same lot has the same paints, and different ones differ', () => {
  const lots = Array.from({ length: 60 }, (_, i) => paintsFor(i / 60));
  assert.deepEqual(paintsFor(0.4), paintsFor(0.4));
  assert.ok(new Set(lots.map((p) => p.walls)).size > 4 && new Set(lots.map((p) => p.cover)).size > 4);
  assert.equal(paintsFor(0.3, 'charcoal').cover, 'charcoal');
});

test('withDoors: hangars with doors keep them, and no paving means none', () => {
  const own = [{ side: 0 as const, along: 0, width: 5, height: 3 }];
  const map = { structures: [hangar({}), hangar({ doors: own }), paving({})] } as unknown as FieldMap;
  assert.deepEqual(withDoors(map).structures.map((s) => s.doors?.[0].side), [3, 0, undefined]);
  assert.equal(withDoors(withDoors(map)).structures[1].doors, own);
  assert.equal(withDoors({ ...map, structures: map.structures.slice(0, 1) }).structures[0].doors, undefined);
});

test('facing: not by the apron a hangar stands on, and not into the hangar before it', () => {
  const own = hangar({ x: 60, z: 0 }), apron = paving({ kind: 'apron', x: 60, width: 100, length: 100 });
  assert.equal(facing(own, [apron, paving({})]), 3); // the taxiway is west of it
  assert.equal(facing(own, [apron, paving({})], [own, hangar({ x: 35, z: 0 })]), 1);
});
