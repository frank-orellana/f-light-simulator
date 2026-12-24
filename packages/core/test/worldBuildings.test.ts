import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeWorldBuildings, encodeWorldBuildings, isWorldBuildings, type WorldBuilding } from '../src/worldBuildings.ts';

test('FLWB world buildings round-trip encodes and decodes positions, dimensions, heights and kinds', () => {
  const input: WorldBuilding[] = [
    { u: 0.125, v: 0.875, width: 8.4, length: 14.2, heading: 0.42, eave: 5.5, ridge: 8.1, kind: 'house' },
    { u: 0.5, v: 0.5, width: 42.0, length: 120.5, heading: 2.35, eave: 18.0, ridge: 0, kind: 'building' },
    { u: 0.91, v: 0.09, width: 24.0, length: 36.0, heading: 1.57, eave: 7.2, ridge: 9.8, kind: 'hangar', joined: true },
  ];
  const encoded = encodeWorldBuildings(input);
  assert.equal(encoded.byteLength, 8 + 3 * 14);
  const decoded = decodeWorldBuildings(encoded);
  assert.equal(decoded.length, 3);
  for (let i = 0; i < input.length; i++) {
    assert.ok(Math.abs(decoded[i].u - input[i].u) < 1e-4);
    assert.ok(Math.abs(decoded[i].v - input[i].v) < 1e-4);
    assert.ok(Math.abs(decoded[i].width - input[i].width) <= 0.11);
    assert.ok(Math.abs(decoded[i].length - input[i].length) <= 0.11);
    assert.ok(Math.abs(decoded[i].heading - input[i].heading) < 1e-3);
    assert.ok(Math.abs(decoded[i].eave - input[i].eave) <= 0.11);
    assert.ok(Math.abs(decoded[i].ridge - input[i].ridge) <= 0.11);
    assert.equal(decoded[i].kind, input[i].kind);
    assert.equal(decoded[i].joined, input[i].joined);
  }
});

test('FLWB handles empty building tiles and rejects bad headers', () => {
  const empty = encodeWorldBuildings([]);
  assert.deepEqual(decodeWorldBuildings(empty), []);
  assert.throws(() => decodeWorldBuildings(new Uint8Array([1, 2, 3])), /short/);
  assert.throws(() => decodeWorldBuildings(new Uint8Array(8)), /magic/);
});

test('FLWB: a file of the format before is known, so that it is baked again', () => {
  const file = encodeWorldBuildings([]);
  assert.ok(isWorldBuildings(file));
  file[4] = 1;
  assert.ok(!isWorldBuildings(file) && !isWorldBuildings(new Uint8Array(3)));
});
