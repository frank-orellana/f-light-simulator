import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clipLine, decodeStreets, encodeStreets, type Street } from '../src/streetFile.ts';

const streets: Street[] = [
  { kind: 'motorway', width_m: 14, points: [[4000, -100], [4100.5, -99.9], [4200, 3000]], bridge: true },
  { kind: 'service', width_m: 4.5, points: [[3990, 12.3], [3991, 12.4]] },
  { kind: 'minor', width_m: 7.5, points: [[3990, 20], [3991, 30]], unpaved: true },
  { kind: 'minor', width_m: 7.5, points: [[3991, 30], [3995, 40]], bridge: true, unpaved: true },
];

test('a street file gives back its streets, counted from an origin far from the map\'s', () => {
  const read = decodeStreets(encodeStreets({ x: 4000, z: 0 }, streets));
  assert.deepEqual(read.map(({ kind, width_m, bridge, unpaved }) => ({ kind, width_m, bridge, unpaved })), [
    { kind: 'motorway', width_m: 14, bridge: true, unpaved: undefined }, { kind: 'service', width_m: 4.5, bridge: undefined, unpaved: undefined },
    { kind: 'minor', width_m: 7.5, bridge: undefined, unpaved: true }, { kind: 'minor', width_m: 7.5, bridge: true, unpaved: true }]);
  read.forEach((s, i) => s.points.forEach(([x, z], k) => {
    assert.ok(Math.abs(x - streets[i].points[k][0]) < 0.051 && Math.abs(z - streets[i].points[k][1]) < 0.051);
  }));
  assert.deepEqual(decodeStreets(encodeStreets({ x: 0, z: 0 }, [])), []);
});

test('a street file refuses what does not fit, and one cut off or of another version', () => {
  const line = (points: [number, number][]): Street => ({ kind: 'minor', width_m: 8, points });
  assert.throws(() => encodeStreets({ x: 0, z: 0 }, [line([[0, 0], [3300, 0]])]), /too far/);
  assert.throws(() => encodeStreets({ x: 0, z: 0 }, [line([[0, 0]])]), /1 points/);
  assert.throws(() => encodeStreets({ x: 0, z: 0 }, [line([[0, 0], [Number.NaN, 0]])]), /too far/);
  const file = encodeStreets({ x: 4000, z: 0 }, streets);
  for (const n of [2, 20, 30, file.length - 1]) assert.throws(() => decodeStreets(file.slice(0, n)));
  file[4] = 9;
  assert.throws(() => decodeStreets(file), /version/);
});

test('clipLine: a line leaving and coming back is two, and neighbours meet at the edge', () => {
  const rect = { x0: 0, z0: 0, x1: 10, z1: 10 };
  assert.deepEqual(clipLine([[5, 5], [15, 5], [15, 8], [5, 8]], rect), [[[5, 5], [10, 5]], [[10, 8], [5, 8]]]);
  assert.deepEqual(clipLine([[-5, 5], [15, 5]], rect), [[[0, 5], [10, 5]]], 'right through');
  assert.deepEqual(clipLine([[1, 1], [2, 2], [3, 1]], rect), [[[1, 1], [2, 2], [3, 1]]], 'all inside, as it was');
  assert.deepEqual(clipLine([[20, 0], [20, 10]], rect), []);
  assert.deepEqual(clipLine([[5, 5], [15, 5]], { ...rect, x0: 10, x1: 20 })[0][0], [10, 5]);
});
