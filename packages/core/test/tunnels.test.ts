import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tileOf, tileRect, WorldGround } from '../src/worldTiles.ts';
import { cutGround, inMouth, placeIn, roadAt, TUNNELS, tunnelWalls, vaultAt } from '../src/tunnels.ts';
import { fieldWorld, touch } from '../src/world.ts';
import type { FieldMap } from '../src/map.ts';

const [tunnel] = TUNNELS, [mouth] = tunnel.mouths, origin = { lat: mouth[0] - 0.02, lon: mouth[1] + 0.01, elevation: 4 };
const ground = new WorldGround(origin), [b] = ground.bores;
/** A hill over it, up to 100 m, its feet a little before the mouths. */
const hill = (x: number, z: number) => {
  const along = (x - b.x) * b.ux + (z - b.z) * b.uz, into = Math.min(along + 12, b.length + 12 - along);
  return Math.min(100, 50 + Math.max(0, into) * 1.2);
};
const size = 129;
for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1], [-1, 0], [0, -1], [-1, -1], [1, -1], [-1, 1]]) {
  const t = tileOf(mouth[0], mouth[1], 14), tile = { z: 14, x: t.x + i, y: t.y + j }, r = tileRect(origin, tile);
  ground.show(tile, { size, heights: Float32Array.from({ length: size * size }, (_, k) => hill(r.x0 + (k % size) / (size - 1) * (r.x1 - r.x0), r.z0 + Math.floor(k / size) / (size - 1) * (r.z1 - r.z0))) });
}
const map = { origin, world: ground, structures: [], trees: [], hills: { from: 0, ramp: 1, height: 0 }, start: [0, 0, 0] } as unknown as FieldMap;
const world = fieldWorld(map);
ground.setSolids('tunnel', tunnelWalls(b, (x, z) => ground.heightAt(x, z)!).solids);
const at = (along: number, across: number, over: number) => { const [x, z] = placeIn(b, along, across); return world.touchAt([x, roadAt(b, along) + over, z], touch()); };

test('a tunnel can be flown through from end to end, and its road stood on', () => {
  for (let s = -tunnel.cutting[0] + 1; s < b.length + tunnel.cutting[1]; s += 1) {
    for (const t of [-8, -4, 0, 4, 8]) for (const over of [0.3, 2, vaultAt(b, t) - 0.3]) assert.ok(at(s, t, over).depth <= 0, `${s} m in, ${t} across, ${over} up`);
    const on = at(s, 0, -0.05);
    assert.ok(Math.abs(on.depth - 0.05) < 1e-6 && on.normal[1] === 1 && on.surface === 'asphalt');
    const [x, z] = placeIn(b, s, 0);
    assert.ok(Math.abs(world.heightAt(x, z, roadAt(b, s) + 3) - roadAt(b, s)) < 1e-6);
  }
});

test('its walls and vault are hit from inside, and the hill over it from outside', () => {
  const wall = at(80, 10.3, 2), other = at(80, -10.3, 2), vault = at(80, 0, tunnel.crown + 0.4);
  const inward = (n: readonly number[]) => -n[0] * b.uz + n[2] * b.ux;
  assert.ok(Math.abs(wall.depth - 0.3) < 1e-6 && inward(wall.normal) < -0.99);
  assert.ok(Math.abs(other.depth - 0.3) < 1e-6 && inward(other.normal) > 0.99);
  assert.ok(vault.depth > 0.3 && vault.normal[1] < -0.9);
  const [x, z] = placeIn(b, 80, 0), top = world.heightAt(x, z);
  assert.ok(Math.abs(top - (100 - origin.elevation)) < 0.5, 'from above, the hill');
  assert.ok(world.touchAt([x, top - 0.1, z], touch()).normal[1] > 0.9);
  // The mouths' walls, beside and over the opening.
  for (const s of [0.5, b.length - 0.5]) for (const [t, over] of [[13, 3], [-13, 3], [0, tunnel.crown + 1.5]]) assert.ok(at(s, t, over).depth > 0, `${s} m in, ${t} across`);
});

test('the ground is cut only in its way, and what is left has the same data at its corners', () => {
  const n = 40, step = 8, positions: number[] = [], uvs: number[] = [], indices: number[] = [], [mx, mz] = placeIn(b, b.length / 2, 0);
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const x = (i - n / 2) * step, z = (j - n / 2) * step;
    positions.push(x, hill(x + mx, z + mz) - origin.elevation, z);
    uvs.push(i / n, j / n);
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i; indices.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2); }
  const area = (list: readonly number[]) => { let sum = 0; for (let t = 0; t < list.length; t += 3) { const [p, q, r] = [0, 1, 2].map((k) => 3 * list[t + k]); const a = ((positions[q + 2] - positions[p + 2]) * (positions[r] - positions[p]) - (positions[q] - positions[p]) * (positions[r + 2] - positions[p + 2])) / 2; assert.ok(a > -1e-9, 'none turned over'); sum += a; } return sum; };
  const before = area(indices), kept = cutGround(ground.bores, mx, mz, [{ data: positions, size: 3 }, { data: uvs, size: 2 }], indices)!;
  const gone = before - area(kept);
  assert.ok(gone > 100 && gone < 900, `${gone} m²: the slopes before the mouths`);
  for (const k of kept) assert.ok(Math.abs(uvs[2 * k] - (positions[3 * k] / step + n / 2) / n) < 1e-9 && Math.abs(uvs[2 * k + 1] - (positions[3 * k + 2] / step + n / 2) / n) < 1e-9);
  for (let t = 0; t < kept.length; t += 3) {
    const [x, y, z] = [0, 1, 2].map((d) => (positions[3 * kept[t] + d] + positions[3 * kept[t + 1] + d] + positions[3 * kept[t + 2] + d]) / 3);
    const along = (x + mx - b.x) * b.ux + (z + mz - b.z) * b.uz, across = (z + mz - b.z) * b.ux - (x + mx - b.x) * b.uz, over = y - roadAt(b, along);
    assert.ok(!(along > 0 && along < b.length && Math.abs(across) < 10 && over > 0.01 && over < tunnel.crown), 'none left inside');
  }
  assert.equal(cutGround(ground.bores, mx + 1000, mz, [{ data: positions, size: 3 }], indices.slice(0, 30)), undefined);
});

test('houses and trees stay out of the mouths and off the road before them, not off the hill', () => {
  const stands = (along: number, across: number) => inMouth(ground.bores, ...placeIn(b, along, across));
  assert.ok(stands(-2, 19) && stands(-2, -19) && stands(b.length + 2, 15) && stands(-40, 5) && stands(b.length + 30, -12));
  assert.ok(!stands(80, 0) && !stands(-40, 20) && !stands(-200, 0));
});
