import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agreedHeight, along, meshMountains, skylineAround } from '../src/place/farMountains.ts';
import { earthDrop, MOUNTAIN_ROWS, mountainDistance, mountainMesh, mountainSectors, type GeoPoint } from '../src/place/simCore.ts';

test('a false peak in one zoom is left out by the other', () => {
  // The spots found in the world's terrain tiles: the zoom that is wrong, then the one that is right.
  for (const [place, wrong, right] of [
    ['Boston z11 block', 32767, 254], ['Tahoe z10', 5492, 1899], ['Tahoe z10', 4065, 1898], ['Washington z10', 1042, 100],
    ['Washington z10', 937, 0], ['Boston z10', 1987, 254], ['Boston z10 at sea', 1187, 0], ['El Salvador z10', 582, 20],
  ] as const) {
    assert.equal(agreedHeight(wrong, right), right, place);
    assert.equal(agreedHeight(right, wrong), right, place);
  }
  assert.equal(agreedHeight(1899, -4079), 1899, 'a hole');
  assert.equal(agreedHeight(2100, 1950), 2100, 'a real summit, rounder in the coarse zoom');
});

const origin: GeoPoint = { lat: 13.44, lon: -89.06, elevation: 30 };
/** Flat land with cones on it: bearing (degrees), distance, height and foot (m). */
function land(...cones: [bearing: number, distance: number, height: number, foot: number][]) {
  const tops = cones.map(([b, d, h, foot]) => ({ at: along(origin, b * Math.PI / 180, d), h, foot }));
  return (lat: number, lon: number) => tops.reduce((most, { at, h, foot }) => {
    const away = Math.hypot((lat - at[0]) * 111_195, (lon - at[1]) * 111_195 * Math.cos(lat * Math.PI / 180));
    return Math.max(most, 30 + h * (1 - away / foot));
  }, 30);
}

test('the skyline: a volcano shows at its bearing and angle, flat land and what a nearer ridge hides do not', () => {
  const line = skylineAround(origin, land([90, 30_000, 2000, 9000]));
  const top = line.indexOf(Math.max(...line)) / 2;
  assert.ok(Math.abs(top - 90) < 9, `${top}`); // the viewpoints to the side see it a little to the side
  const angle = Math.atan((2000 - 150 - earthDrop(26_000)) / 26_000) * 180 / Math.PI; // from the nearest viewpoint
  assert.ok(Math.abs(line[top * 2] - angle) < 0.3, `${line[top * 2]} ${angle}`);
  assert.ok(line[270 * 2] < 0);
  assert.deepEqual(mountainSectors(skylineAround(origin, land())), []);
  assert.deepEqual(mountainSectors(skylineAround(origin, land([90, 60_000, 700, 9000]))), [], 'low hills far off');
  const hidden = skylineAround(origin, land([90, 60_000, 1200, 9000], [90, 9000, 900, 4000]));
  assert.ok(hidden[180] < 0.75, `${hidden[180]}`);
});

test('the mesh keeps to its triangles, has the summit, and is sorted from the far end', () => {
  const heightAt = land([80, 30_000, 2000, 9000], [100, 70_000, 3000, 15_000]), sectors = mountainSectors(skylineAround(origin, heightAt));
  assert.ok(sectors.length > 0);
  const fine = meshMountains(origin, sectors, heightAt, 3000), rough = meshMountains(origin, sectors, heightAt, 300);
  assert.ok(fine.triangles.length / 3 <= 3000 && rough.triangles.length / 3 <= 300);
  assert.ok(fine.triangles.length > rough.triangles.length);
  assert.ok(Math.abs(Math.max(...rough.heights) - (3000 - earthDrop(70_000))) < 250, `${Math.max(...rough.heights)}`);
  const away = (t: number) => [0, 1, 2].reduce((sum, k) => sum + mountainDistance(fine.rows[fine.triangles[t * 3 + k]]), 0);
  for (let t = 1; t < fine.triangles.length / 3; t++) assert.ok(away(t) <= away(t - 1) + 1e-6);
  assert.ok(Math.max(...fine.rows) <= MOUNTAIN_ROWS);
  const { positions } = mountainMesh(fine);
  for (let t = 0; t < fine.triangles.length; t += 3) { // all wound the same way, their normals up
    const [a, b, c] = [0, 1, 2].map((k) => fine.triangles[t + k] * 3);
    const up = (positions[b + 2] - positions[a + 2]) * (positions[c] - positions[a]) - (positions[b] - positions[a]) * (positions[c + 2] - positions[a + 2]);
    assert.ok(up > 0, `${t}: ${up}`);
  }
});
