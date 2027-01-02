import assert from 'node:assert/strict';
import { test } from 'node:test';
import { raise, type Standing } from '../src/place/mapHeights.ts';
import type { Footprint, Part } from '../src/place/footprints.ts';

const SIDE = 448;
/** A scan of 448 x 448 m, on ground 20 m over the sea: roofs of a height over that ground. */
function scanOf(...roofs: { x0: number; z0: number; x1: number; z1: number; high: (x: number, z: number) => number }[]): Standing {
  const top = new Float32Array(SIDE * SIDE).fill(NaN);
  for (const r of roofs) for (let z = r.z0; z < r.z1; z++) for (let x = r.x0; x < r.x1; x++) top[z * SIDE + x] = 20 + r.high(x, z);
  return { width: SIDE, height: SIDE, top, ground: () => Promise.resolve(20) };
}
const part = (over: Partial<Part> = {}): Part => ({ x: 100, z: 100, width: 30, length: 40, heading: 0, eave: 5, ...over });
const building = (p: Part): Footprint => ({ measured: false, parts: [p] });
const block = { x0: 85, z0: 80, x1: 115, z1: 120 };

test('a building of no known height is as high as the scan has it', async () => {
  const b = building(part());
  await raise(b, scanOf({ ...block, high: () => 22 }));
  assert.equal(b.parts[0].eave, 22);
  assert.equal(b.parts[0].roof, undefined);
});

test('a scan that is older than a building, or has a lower one there, changes nothing', async () => {
  for (const scan of [scanOf(), scanOf({ ...block, high: () => 3 }), scanOf({ ...block, x1: 97, high: () => 30 })]) {
    const b = building(part()), was = structuredClone(b);
    await raise(b, scan);
    assert.deepEqual(b, was);
  }
});
