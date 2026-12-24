import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Street } from '../src/streetFile.ts';
import { decodeStreetTile, encodeStreetTile, streetBox, streetTileOrigin, WORLD_STREET_ZOOM } from '../src/worldStreets.ts';
import { tileOf, tileRect } from '../src/worldTiles.ts';

// Far enough north of the tile for a metre east to differ between the two.
const origin = { lat: 42.5, lon: -71.00638888, elevation: 5 };
const tile = tileOf(42.355, -71.06, WORLD_STREET_ZOOM), next = { ...tile, x: tile.x + 1 };
const across = (t: typeof tile): Street[] => {
  const r = tileRect(streetTileOrigin(t), t);
  return [{ kind: 'minor', width_m: 7.5, points: [[r.x0, 0], [r.x1, 0]] }];
};

test('a street over two tiles meets at their edge in the map\'s frame, wherever the map is', () => {
  const [a] = decodeStreetTile(encodeStreetTile(across(tile)), tile, origin);
  const [b] = decodeStreetTile(encodeStreetTile(across(next)), next, origin);
  const r = tileRect(origin, tile);
  assert.ok(Math.abs(a.points[0][0] - r.x0) < 0.1 && Math.abs(a.points[1][0] - r.x1) < 0.1);
  assert.ok(Math.hypot(a.points[1][0] - b.points[0][0], a.points[1][1] - b.points[0][1]) < 0.15);
  assert.deepEqual([a.kind, a.width_m], ['minor', 7.5]);
});

test('what the map has itself is left out, and only that', () => {
  const file = encodeStreetTile(across(tile)), r = tileRect(origin, tile), z = (r.z0 + r.z1) / 2;
  const own = (x0: number, x1: number): Street[] => [
    { kind: 'minor', width_m: 7.5, points: [[x0, z - 50], [x1, z + 50]] }];
  const parts = (streets: Street[]) => decodeStreetTile(file, tile, origin, streetBox(streets)).map((s) => s.points.map(([x]) => Math.round(x - r.x0)));
  const side = Math.round(r.x1 - r.x0);
  assert.deepEqual(parts([]), [[0, side]]);
  assert.deepEqual(parts(own(r.x0 - 500, r.x0 + 300)), [[300, side]]);
  assert.deepEqual(parts(own(r.x0 + 300, r.x0 + 400)), [[0, 300], [400, side]]);
  assert.deepEqual(parts(own(r.x0 - 500, r.x1 + 500)), []);
  assert.deepEqual(parts(own(r.x1 + 10, r.x1 + 500)), [[0, side]], 'a map beside it');
});
