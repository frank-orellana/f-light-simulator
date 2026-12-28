import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_WATER_DEPTH, MIN_WATER_DEPTH } from '../src/map.ts';
import { tileName, tileOf, tileRect, WorldGround } from '../src/worldTiles.ts';
import { decodeWorldWater, encodeWorldWater, isWorldWater, WATER_SIDE, wetCell, wetShare } from '../src/worldWater.ts';

const N = WATER_SIDE;
/** A lake with an island in it, and a river one cell wide at the tile's east edge. */
const lake = (i: number, j: number) => (i >= 100 && i < 300 && j >= 200 && j < 400 && !(i >= 180 && i < 220 && j >= 280 && j < 320)) || i === N - 1;
const cells = Uint8Array.from({ length: N * N }, (_, k) => +lake(k % N, Math.floor(k / N)));

test('a water tile comes back as it was, in few bytes', () => {
  const bytes = encodeWorldWater(cells);
  assert.ok(isWorldWater(bytes) && bytes.length < 1200, `${bytes.length}`);
  const tile = decodeWorldWater(bytes.slice().buffer);
  for (let j = 0; j < N; j += 3) for (let i = 0; i < N; i += 3) assert.equal(wetCell(tile, i, j), lake(i, j), `${i}, ${j}`);
  assert.ok(wetCell(tile, N - 1, 5) && !wetCell(tile, N - 2, 5));
  assert.equal(wetShare(tile), cells.reduce((sum, wet) => sum + wet, 0) / N ** 2);
  for (const all of [0, 1]) assert.equal(wetCell(decodeWorldWater(encodeWorldWater(new Uint8Array(N * N).fill(all)).slice().buffer), 500, 1023), all === 1);
  assert.throws(() => decodeWorldWater(bytes.slice(0, 100).buffer));
  assert.throws(() => decodeWorldWater(new ArrayBuffer(64)));
});

test('the ground knows its water: shallow by the shore, deep beyond, nothing said where no tile is', () => {
  const origin = { lat: 47.45, lon: 8.55, elevation: 430 }, ground = new WorldGround(origin), key = tileOf(origin.lat, origin.lon, 12);
  assert.equal(ground.waterDepthAt(0, 0), undefined);
  ground.setWater(key, decodeWorldWater(encodeWorldWater(cells).slice().buffer));
  const r = tileRect(origin, key), at = (i: number, j: number) => ground.waterDepthAt(r.x0 + (i + 0.5) / N * (r.x1 - r.x0), r.z0 + (j + 0.5) / N * (r.z1 - r.z0));
  assert.equal(at(50, 50), 0, 'dry');
  assert.equal(at(200, 300), 0, 'the island');
  assert.equal(at(140, 240), MAX_WATER_DEPTH);
  const shore = at(100, 250)!;
  assert.ok(shore >= MIN_WATER_DEPTH && shore < 1, `${shore}`);
  ground.setWater(key, undefined);
  assert.equal(at(140, 240), undefined, tileName(key));
});
