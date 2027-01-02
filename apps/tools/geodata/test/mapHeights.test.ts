import assert from 'node:assert/strict';
import { test } from 'node:test';
import { largest, raise, restsOfMap, type Standing } from '../src/place/mapHeights.ts';
import type { Footprint, Part } from '../src/place/footprints.ts';
import { emptyCover, setCover } from '../src/place/simCore.ts';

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

test('what the city\'s model lacks of a building that the scan has is a box of its own; what the scan has not stays out', async () => {
  // The model has the west 40 m of a building of 100 x 40 m.
  const cover = emptyCover(), long = part({ x: 200, z: 200, width: 100, length: 40 });
  for (let z = 180; z < 220; z++) for (let x = 150; x < 190; x++) setCover(cover, (x + 0.5) / SIDE, (z + 0.5) / SIDE);
  const rests = await restsOfMap([long], cover, scanOf({ x0: 150, z0: 180, x1: 250, z1: 220, high: () => 15 }), SIDE, SIDE);
  assert.equal(rests.length, 1);
  assert.ok(Math.abs(rests[0].x - 220) < 3 && Math.abs(rests[0].width - 60) < 3, JSON.stringify(rests));
  assert.equal(rests[0].eave, 15);
  assert.deepEqual(await restsOfMap([long], cover, scanOf({ x0: 150, z0: 180, x1: 190, z1: 220, high: () => 15 }), SIDE, SIDE), []);
  assert.deepEqual(await restsOfMap([long], emptyCover(), scanOf({ x0: 150, z0: 180, x1: 250, z1: 220, high: () => 15 }), SIDE, SIDE), [], 'the game shows the whole of it');
});

test('a wing round a court is boxes round it', async () => {
  // The model has the south 20 m of a building of 100 x 100 m with a court of 60 x 50 m.
  const cover = emptyCover(), court = part({ x: 200, z: 200, width: 100, length: 100 }), scan = scanOf({ x0: 150, z0: 150, x1: 250, z1: 250, high: () => 15 });
  for (let z = 150; z < 184; z++) for (let x = 150; x < 250; x++) setCover(cover, (x + 0.5) / SIDE, (z + 0.5) / SIDE);
  for (let z = 184; z < 230; z++) for (let x = 170; x < 230; x++) scan.top[z * SIDE + x] = NaN;
  const rests = await restsOfMap([court], cover, scan, SIDE, SIDE), area = rests.reduce((m, r) => m + r.width * r.length, 0);
  assert.equal(rests.length, 3);
  assert.ok(Math.abs(area - (66 * 100 - 60 * 46)) < 400, String(area));
});

test('the largest rectangle of open cells', () => {
  const rows = ['.##.', '.###', '.###', '#..#'];
  assert.deepEqual(largest(rows.flatMap((r) => [...r].map((c) => c === '#')), 4), { i: 1, j: 0, w: 2, l: 3 });
});
