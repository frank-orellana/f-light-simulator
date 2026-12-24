import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildingAt, takeAway } from '../src/buildings.ts';
import { surfacesOf } from '../src/editor/levels.ts';
import type { FieldMap, Structure } from '../src/map.ts';
import { parseMapObjects, type MapObjects } from '../src/props.ts';
import { raceMap } from '../src/race/scenery.ts';
import type { RaceTrack } from '../src/race/track.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';
import { fieldWorld, mapStructures } from '../src/world.ts';

const house = TOWN_AIRFIELD.structures.findIndex((s) => s.kind === 'house');
const { x, z, top } = TOWN_AIRFIELD.structures[house];
const layer = (id: string, at: [number, number, number]): MapObjects =>
  parseMapObjects({ version: 1, map: 'town', objects: [], roads: [], removed: [{ id, kind: 'house', position: at }] });
const cleared: FieldMap = { ...TOWN_AIRFIELD, objects: layer('b1', [x, 0, z]) };

test('a building taken away is neither solid nor a level to stand on, and the rest stay', () => {
  const map = raceMap(cleared);
  assert.ok(fieldWorld(TOWN_AIRFIELD, []).heightAt(x, z) >= top);
  assert.ok(fieldWorld(map, []).heightAt(x, z) < 1);
  assert.equal(mapStructures(map).length, TOWN_AIRFIELD.structures.length - 1);
  assert.equal(map.structures.length, TOWN_AIRFIELD.structures.length, 'the others keep their places in the list');
  assert.equal(surfacesOf(TOWN_AIRFIELD, cleared.objects).levels(x, z).length, 1);
  assert.equal(raceMap(cleared), map, 'the same map again builds nothing anew');
  assert.deepEqual(raceMap(map).structures.map((s) => !!s.removed), map.structures.map((s) => !!s.removed));
});

test('a race takes a building away for itself, on top of what the map does', () => {
  const other = house + 1;
  const at = TOWN_AIRFIELD.structures[other];
  const race = { id: 'r', map: 'town', scenery: layer('b1', [at.x, 0, at.z]) } as RaceTrack;
  const gone = (map: FieldMap) => map.structures.flatMap((s, i) => (s.removed ? [i] : []));
  assert.deepEqual(gone(raceMap(cleared, race)), [house, other]);
  assert.deepEqual(gone(raceMap(cleared)), [house]);
  assert.deepEqual(gone(raceMap(TOWN_AIRFIELD, race)), [other]);
});

test('the point finds its building in a rebuilt place, turned or shifted, and nothing when it is gone', () => {
  const row = (bx: number, bz: number, heading = 0): Structure =>
    ({ kind: 'house', x: bx, z: bz, width: 4, length: 20, heading, top: 3, surface: 'concrete' });
  const rebuilt = [row(100, 0), row(1, 2)];
  assert.equal(buildingAt(rebuilt, 0, 0), 1);
  assert.equal(buildingAt([row(0, 0, Math.PI / 2)], 9, 0), 0);
  assert.equal(buildingAt([row(0, 0)], 9, 0), undefined);
  assert.equal(buildingAt([{ ...row(0, 0), kind: 'runway' }], 0, 0), undefined);
  assert.ok(!takeAway([row(100, 0)], [{ id: 'b', kind: 'house', position: [0, 0, 0] }]).some((s) => s.removed));
});

test('a building of several parts goes whole, whichever part is picked', () => {
  const box = (bx: number, joined?: true): Structure =>
    ({ kind: 'house', x: bx, z: 0, width: 4, length: 4, top: 3, surface: 'concrete', ...(joined ? { joined } : {}) });
  const list = [box(0), box(10), box(14, true), box(18, true), box(30)];
  for (const at of [10, 14, 18]) {
    const gone = takeAway([...list], [{ id: 'b', kind: 'house', position: [at, 0, 0] }]).map((s) => !!s.removed);
    assert.deepEqual(gone, [false, true, true, true, false]);
  }
});

test('refuse a removal that is broken', () => {
  const file = (removed: unknown) => () => parseMapObjects({ version: 1, map: 'town', removed });
  assert.throws(file([{ id: 'b1', kind: 'runway', position: [0, 0, 0] }]), /b1.kind runway/);
  assert.throws(file([{ id: 'b1', kind: 'house' }]), /b1.position/);
  assert.throws(file([1]), /removed\[0\]/);
  assert.ok(!('removed' in parseMapObjects({ version: 1, map: 'town', removed: [] })));
});
