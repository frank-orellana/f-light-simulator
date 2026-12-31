// A place's skyline: the tall buildings of a city's tile near the field, as what stands for them far away.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { farOnly, REACH, skylineTile } from '../src/place/skyline.ts';
import { covered, COVER, emptyCover, LANDMARK, setCover, tileOf, tileRect, type CityBuilding } from '../src/place/simCore.ts';

const origin = { lat: 42.363, lon: -71.006, elevation: 5 };
const face = (corners: number[]) => ({ corners, start: 0, length: 10 });
/** A wall of 40 m; its small part; and what stands for it, on other points. */
const building: CityBuilding = {
  u: 0.5, v: 0.5, tall: LANDMARK + 1, facade: 'glass', wall: [1, 2, 3], roof: [4, 5, 6],
  points: [0, 0, 0, 40, 0, 0, 40, 61, 40, 0, 61, 40, -20, 0, -20, 20, 0, -20, 20, 61, 20],
  faces: [face([0, 1, 2]), face([0, 2, 3]), face([1, 2, 3]), face([4, 5, 6])], large: 2, own: 3,
};
/** The tile at metres east of the origin. */
const tileAt = (x: number) => tileOf(origin.lat, origin.lon + x / (111320 * Math.cos(origin.lat * Math.PI / 180)), 14);
const all = () => { const cover = emptyCover(); for (let y = 0; y < COVER; y++) for (let x = 0; x < COVER; x++) setCover(cover, (x + 0.5) / COVER, (y + 0.5) / COVER); return cover; };

test('a building is only its far shape, with the points of that', () => {
  const far = farOnly(building);
  assert.deepEqual(far.points, building.points.slice(12));
  assert.deepEqual(far.faces, [face([0, 1, 2])]);
  assert.deepEqual([far.large, far.own, far.tall, far.facade], [1, 1, building.tall, 'glass']);
});

test('one without a far shape stands as it is, less its small parts', () => {
  const far = farOnly({ ...building, faces: building.faces.slice(0, 3) });
  assert.deepEqual(far.faces.map((f) => f.corners), [[0, 1, 2], [0, 2, 3]]);
  assert.deepEqual([far.large, far.own], [2, 2]);
});

test('of a tile only what is tall and near; it covers only its own ground', () => {
  const tile = tileAt(-3500), { x0, x1 } = tileRect(origin, tile);
  const found = skylineTile(origin, tile, { cover: all(), buildings: [building, { ...building, tall: LANDMARK }] })!;
  assert.equal(found.buildings.length, 1);
  assert.ok(covered(found.cover, 0.5, 0.5 - 10 / (x1 - x0)) && !covered(found.cover, 0.2, 0.2));
  // Where the city's own cover ends, its skyline's does too.
  assert.ok(!covered(skylineTile(origin, tile, { cover: emptyCover(), buildings: [building] })!.cover, 0.5, 0.5));
  const away = tileAt(-REACH - 2 * (x1 - x0));
  assert.ok(tileRect(origin, away).x1 < x0);
  assert.equal(skylineTile(origin, away, { cover: all(), buildings: [building] }), undefined);
});

test('a part made by hand with nothing for far away is no part of the skyline', () => {
  const nothing: CityBuilding = { ...building, faces: [...building.faces.slice(0, 2), face([0, 0, 0])], large: 2, own: 2 };
  assert.equal(skylineTile(origin, tileAt(-3500), { cover: all(), buildings: [nothing] }), undefined);
});
