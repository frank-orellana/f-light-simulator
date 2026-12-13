import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeWorldTrees, encodeWorldTrees, WORLD_TREE_ZOOM, worldTreeTilesAround, type WorldTree,
} from '../src/worldTrees.ts';
import { tileOf, tileRect } from '../src/worldTiles.ts';

test('FLWT world trees round-trip encodes and decodes positions, heights and kinds', () => {
  const input: WorldTree[] = [
    { u: 0, v: 0, height: 4.2, kind: 0 },
    { u: 0.5, v: 0.25, height: 18.7, kind: 1 },
    { u: 1, v: 1, height: 24.0, kind: 5 },
  ];
  const encoded = encodeWorldTrees(input);
  assert.equal(encoded.byteLength, 8 + input.length * 8);
  const decoded = decodeWorldTrees(encoded);
  assert.equal(decoded.length, input.length);
  for (let i = 0; i < input.length; i++) {
    assert.ok(Math.abs(decoded[i].u - input[i].u) < 1e-4);
    assert.ok(Math.abs(decoded[i].v - input[i].v) < 1e-4);
    assert.ok(Math.abs(decoded[i].height - input[i].height) < 0.06);
    assert.equal(decoded[i].kind, input[i].kind);
  }
});

test('FLWT handles empty tree tiles and rejects bad headers', () => {
  const empty = encodeWorldTrees([]);
  assert.equal(empty.byteLength, 8);
  assert.deepEqual(decodeWorldTrees(empty), []);
  assert.throws(() => decodeWorldTrees(new Uint8Array([1, 2, 3, 4, 1, 0, 0, 0])), /bad magic/);
  assert.throws(() => decodeWorldTrees(new Uint8Array([0x46, 0x4c, 0x57, 0x54, 99, 0, 0, 0])), /unsupported version/);
});

test('worldTreeTilesAround covers reach without missing the centre tile or exceeding reach', () => {
  const origin = { lat: 42.097499, lon: -70.67302, elevation: 2.7 };
  const reach = 2500;
  const tiles = worldTreeTilesAround(origin, 0, 0, reach);
  assert.ok(tiles.length >= 9);
  const centre = tileOf(origin.lat, origin.lon, WORLD_TREE_ZOOM);
  assert.ok(tiles.some((t) => t.z === centre.z && t.x === centre.x && t.y === centre.y));
  for (const tile of tiles) {
    const r = tileRect(origin, tile);
    const dx = Math.max(r.x0, 0, -r.x1);
    const dz = Math.max(r.z0, 0, -r.z1);
    assert.ok(Math.hypot(dx, dz) <= reach);
  }
});
