import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as fc from 'fast-check';
import {
  decodeMountains, earthDrop, encodeMountains, fogSlope, inSectors, MOUNTAIN_COLUMNS, MOUNTAIN_FAR, MOUNTAIN_LOWEST, MOUNTAIN_NEAR, MOUNTAIN_ROWS, mountainDistance, mountainMesh, mountainRidges, mountainSectors,
  ridgeSlope, skylineClear, TAPER, tapered,
} from '../src/farMountains.ts';

/** A skyline every half degree: 0.1 but for [from, to, angle] stretches. */
const skyline = (...parts: [number, number, number][]) => {
  const line = new Float64Array(720).fill(0.1);
  for (const [from, to, angle] of parts) for (let b = from; b < to; b += 0.5) line[((b + 360) % 360) * 2] = angle;
  return line;
};

test('no mountains without a wide enough stretch over 0.75 degrees', () => {
  assert.deepEqual(mountainSectors(skyline()), []);
  assert.deepEqual(mountainSectors(skyline([10, 200, 0.74])), []);
  assert.deepEqual(mountainSectors(skyline([10, 11.5, 3])), []); // 1.5 degrees wide
  assert.deepEqual(mountainSectors(skyline([10, 11.5, 3], [11.5, 40, 0.5])), []); // wide only where it is low
});

test('a sector goes on as far as the ridge stays over 0.4 degrees, across north too', () => {
  assert.deepEqual(mountainSectors(skyline([100, 102, 0.8])), [{ start: 100, width: 2 }]);
  assert.deepEqual(mountainSectors(skyline([100, 104, 1], [90, 100, 0.41], [104, 105, 0.39])), [{ start: 90, width: 14 }]);
  assert.deepEqual(mountainSectors(skyline([-3, 5, 1], [5, 8, 0.5])), [{ start: 357, width: 11 }]);
  assert.deepEqual(mountainSectors(skyline([-1, 1, 1])), [{ start: 359, width: 2 }]);
  assert.deepEqual(mountainSectors(skyline([10, 20, 1], [20, 30, 0.5], [30, 40, 1])), [{ start: 10, width: 30 }]);
  assert.deepEqual(mountainSectors(skyline([0, 360, 1])), [{ start: 0, width: 360 }]);
});

test('inSectors goes round north', () => {
  const sectors = [{ start: 350, width: 20 }];
  assert.ok(inSectors(sectors, 355) && inSectors(sectors, 5) && !inSectors(sectors, 15) && inSectors(sectors, 12, 3) && inSectors(sectors, 348, 3));
});

test('a mountain file reads back as written; a broken one throws', () => {
  fc.assert(fc.property(
    fc.integer({ min: 1, max: 3 }).chain((parts) => fc.record({
      parts: fc.constant(parts),
      points: fc.array(fc.tuple(fc.nat(parts * (MOUNTAIN_COLUMNS + 1) - 1), fc.nat(MOUNTAIN_ROWS), fc.integer({ min: -32768, max: 32767 })), { minLength: 3, maxLength: 40 }),
      picks: fc.array(fc.nat(2), { maxLength: 10 }),
    })), ({ parts, points, picks }) => {
      const given = {
        sectors: Array.from({ length: parts }, (_, i) => ({ start: i * 90.5, width: 60 })),
        columns: Uint16Array.from(points, (p) => p[0]), rows: Uint16Array.from(points, (p) => p[1]), heights: Int16Array.from(points, (p) => p[2]),
        triangles: Uint16Array.from(picks.flatMap((k) => [k, (k + 1) % 3, (k + 2) % 3])),
      };
      const bytes = encodeMountains(given);
      assert.deepEqual(decodeMountains(bytes.buffer as ArrayBuffer), given);
      assert.throws(() => decodeMountains(bytes.slice(0, -1).buffer));
    }));
  assert.throws(() => decodeMountains(new ArrayBuffer(12)));
});

test('vertices stand at their bearing and distance, from 12 to 120 km', () => {
  assert.equal(mountainDistance(0), MOUNTAIN_NEAR);
  assert.ok(Math.abs(mountainDistance(MOUNTAIN_ROWS) - MOUNTAIN_FAR) < 1e-6);
  const { positions, uvs, sides } = mountainMesh({
    sectors: [{ start: 90, width: 90 }, { start: 270, width: 30 }],
    columns: Uint16Array.of(0, MOUNTAIN_COLUMNS, MOUNTAIN_COLUMNS + 1), rows: Uint16Array.of(0, MOUNTAIN_ROWS, 0), heights: Int16Array.of(500, 0, -20), triangles: new Uint16Array(),
  });
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.02, `${a} ${b}`);
  [12000, 500, 0, 0, 0, -120000, -12000, -20, 0].forEach((v, i) => near(positions[i], v));
  [0, 0, 0.75, 1, 0.75, 0].forEach((v, i) => near(uvs[i], v));
  assert.deepEqual([...sides], [0, 90, 90, 0, 0, 30]);
  near(earthDrop(120_000), 983.2);
});

test('the fogged ground is as high as its steepest ridge, seen from the eye', () => {
  const ridge = (x: number, z: number) => (z > 10_000 && z < 11_000 && Math.abs(x) < 2000 ? 400 : z > 11_250 ? undefined : 0);
  assert.ok(Math.abs(fogSlope(ridge, [0, 150, 0], 0) - 250 / 10_250) < 1e-9);
  assert.ok(Math.abs(fogSlope(ridge, [0, 150, 0], Math.PI / 2) + 150 / 11_500) < 1e-9);
  assert.equal(fogSlope(() => undefined, [0, 150, 0], 1), -1);
});

test('the skyline is as steep as its highest ridge along a bearing, from wherever the eye is', () => {
  // A 3 km top 40 km to the north, and a lower one behind it.
  const ridges = mountainRidges({ positions: Float32Array.of(0, 3000, 40_000, 0, 3500, 80_000) });
  const close = (x: number, y: number, z: number, bearing: number, slope: number) => {
    const got = ridgeSlope(ridges, [x, y, z], bearing);
    assert.ok(Math.abs(got - slope) < slope * 0.2, `${got} ${slope}`); // the rows are 7% apart, and a ridge fills those beside its own
  };
  close(0, 0, 0, 0, 3000 / 40_000);
  close(0, 1000, 0, 0, 2000 / 40_000);
  close(0, 0, 10_000, 0, 3000 / 30_000);
  close(0, 0, -30_000, 0, 3000 / 70_000); // from beyond the field
  assert.equal(ridgeSlope(ridges, [0, 0, 0], Math.PI / 2), -1); // none there
  assert.equal(ridgeSlope(ridges, [0, 0, 0], Math.PI), -1);
});

test('the skyline is read from the cells its bearing goes through, from any place', () => {
  const ridges = Float32Array.from({ length: 256 * 33 }, (_, i) => (i % 7 ? 300 + (i * 7919) % 3000 : -Infinity));
  /** The cell by its distance and bearing, as mountainRidges fills them. */
  const cell = (x: number, z: number) => {
    const row = Math.round(Math.log(Math.hypot(x, z) / MOUNTAIN_NEAR) / Math.log(MOUNTAIN_FAR / MOUNTAIN_NEAR) * 32);
    return Math.min(32, Math.max(0, row)) * 256 + (Math.round(Math.atan2(x, z) / (2 * Math.PI) * 256) + 256) % 256;
  };
  const slope = (x: number, y: number, z: number, bearing: number) => {
    let most = -1;
    for (let row = 0; row <= 32; row++) {
      const d = mountainDistance(row * MOUNTAIN_ROWS / 32), px = x + Math.sin(bearing) * d, pz = z + Math.cos(bearing) * d;
      if (Math.hypot(px, pz) >= mountainDistance(-0.5 * MOUNTAIN_ROWS / 32)) most = Math.max(most, (ridges[cell(px, pz)] - y) / d); // nearer the field there are none
    }
    return most;
  };
  const place = fc.double({ min: -60_000, max: 60_000, noNaN: true });
  fc.assert(fc.property(place, place, fc.double({ min: 0, max: 5000, noNaN: true }), fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }), (x, z, y, bearing) => {
    assert.equal(ridgeSlope(ridges, [x, y, z], bearing), slope(x, y, z, bearing));
  }), { numRuns: 2000 });
  ridgeSlope(ridges, [0, 0, -MOUNTAIN_NEAR], 0); // through the very middle: comes to an end
});

test('a skyline low over the haze is not drawn at all, a high one wholly', () => {
  assert.equal(skylineClear(0.005), 0);
  assert.equal(skylineClear(0.05), 1);
});

test('no range breaks off: how clear it is changes little from bearing to bearing, and is never more than it was', () => {
  fc.assert(fc.property(fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { minLength: 20, maxLength: 60 }), (clear) => {
    const out = clear.map((_, i) => tapered(clear, i));
    out.forEach((v, i) => assert.ok(v <= clear[i] && v >= 0 && Math.abs(v - out[(i + 1) % out.length]) <= 1 / TAPER + 1e-9));
  }));
  assert.equal(tapered(new Float32Array(40).fill(1), 3), 1);
});

test('a skirt hangs from the low edge of a mountain, and from no other', () => {
  // A peak with low ground on three sides, its foot left out; the fourth vertex is high, at the sector's side.
  const { positions, indices, uvs } = mountainMesh({
    sectors: [{ start: 0, width: 90 }], columns: Uint16Array.of(256, 200, 300, 256), rows: Uint16Array.of(100, 50, 50, 150),
    heights: Int16Array.of(900, 100, 120, 800), triangles: Uint16Array.of(0, 3, 1, 0, 1, 2),
  });
  assert.equal(indices.length, 6 + 6);
  assert.equal(positions.length / 3, 6);
  assert.deepEqual([...indices.subarray(3, 9)], [2, 1, 4, 2, 4, 5], 'before its own triangle, the other way round along the edge');
  assert.deepEqual([...uvs.subarray(8, 12)], [...uvs.subarray(2, 6)]);
  for (const v of [4, 5]) assert.ok(positions[v * 3 + 1] < MOUNTAIN_LOWEST * 2 * MOUNTAIN_NEAR, 'below all that is seen, from the other side of the field too');
});
