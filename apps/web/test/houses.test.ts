// Houses are baked into one mesh a tile: every face must still point out, where instances put it.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Scene } from '@babylonjs/core/scene.js';
import { FACADES } from '@f-light/core/cityModels';

registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/(facades|haze)$/.test(id) ? `${id}.ts` : id, context) });
const { Houses, houseMaterial } = await import('../src/render/houses.ts');
const { facadeOf, wallLot } = await import('../src/render/facades.ts');

test('a tile of houses is one mesh, its faces out, its roofs marked', () => {
  const scene = new Scene(new NullEngine()), tile = new Houses(250, 250);
  const shared = { width: 8, length: 12, foot: 3, ground: 4, top: 9, eave: 0.4, facade: 'boards' as const, wall: [1, 0.5, 0], roof: [0.2, 0.2, 0.2] };
  tile.add({ ...shared, x: 300, z: 200, heading: 0.7, ridge: 12 });
  const p = tile.mesh('one', scene, houseMaterial(new StandardMaterial('houses', scene)));
  const at = p.getVerticesData('position')!, normals = p.getVerticesData('normal')!, colours = p.getVerticesData('color')!, indices = p.getIndices()!;
  assert.equal(at.length / 3, 4 * 4 + 2 * 4 + 2 * 3);
  // Its long axis turned from +z towards +x (core Structure.heading).
  const along = (i: number) => (at[3 * i] - 50) * Math.sin(0.7) + (at[3 * i + 2] + 50) * Math.cos(0.7);
  const ways = Array.from({ length: at.length / 3 }, (_, i) => along(i));
  assert.ok(Math.abs(Math.max(...ways) - 6.4) < 1e-5 && Math.abs(Math.min(...ways) + 6.4) < 1e-5);
  const heights = Array.from({ length: at.length / 3 }, (_, i) => at[3 * i + 1]);
  assert.ok(Math.abs(Math.min(...heights) - 3) < 1e-5 && Math.abs(Math.max(...heights) - 12) < 1e-5);
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((axis) => at[3 * indices[t + k] + axis]));
    const u = b.map((v, i) => v - a[i]), v = c.map((w, i) => w - a[i]);
    const face = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const n = [0, 1, 2].map((axis) => normals[3 * indices[t] + axis]);
    const out = [a[0] + b[0] + c[0] - 150, a[1] + b[1] + c[1] - 24, a[2] + b[2] + c[2] + 150];
    const dot = (p: number[], q: number[]) => p.reduce((s, w, i) => s + w * q[i], 0);
    assert.ok(dot(n, out) > 0, `face ${t / 3} points out`);
    assert.ok(dot(n, face) / Math.hypot(...n) / Math.hypot(...face) < -0.99, `face ${t / 3} is lit as it lies`);
  }
  const roofs = Array.from({ length: at.length / 3 }, (_, i) => i).filter((i) => colours[4 * i + 3] === 0);
  assert.equal(roofs.length, 8);
  assert.ok(roofs.every((i) => Math.abs(colours[4 * i] - 0.2) < 0.003));
});

test('each wall knows where its corners are, from the ground up, and roofs have no windows', () => {
  const scene = new Scene(new NullEngine()), tile = new Houses(0, 0);
  tile.add({ x: 0, z: 0, heading: 1, width: 9, length: 21, foot: 2, ground: 3, top: 33, eave: 0, facade: 'office', wall: [1, 1, 1], roof: [0, 0, 0] });
  const wall = tile.mesh('one', scene, houseMaterial(new StandardMaterial('houses', scene))).getVerticesData('wallAt')!;
  const corners = Array.from({ length: wall.length / 4 }, (_, i) => Array.from(wall.slice(4 * i, 4 * i + 4)));
  const walls = corners.slice(0, 16), kinds = corners.map((c) => c[3] % 8);
  assert.deepEqual([...new Set(walls.map((c) => c[2]))].sort((a, b) => a - b), [300, 700]); // 9 and 21 m, in 3 cm
  for (const [along, up, length, tall] of walls) {
    assert.ok(along === 0 || along === length);
    assert.ok(up === -33 || up === 1000, `${up}`); // a metre of it is in the ground
    assert.equal(Math.floor(tall / 8), 150); // 30 m, in 20 cm
  }
  assert.deepEqual([...new Set(kinds.slice(0, 16))], [FACADES.indexOf('office')]);
  assert.deepEqual([...new Set(kinds.slice(16))], [0]);
});

test('a tower that is on the map twice has the same walls both times', () => {
  const lots = [wallLot(12, 61.2), wallLot(4031, 61.2)];
  assert.equal(lots[0], lots[1]);
  for (const chance of [0.1, 0.5, 0.9]) assert.equal(facadeOf({ kind: 'building', tall: 61.2, area: 400, flat: true }, chance), facadeOf({ kind: 'building', tall: 61.2, area: 4000, flat: true }, chance));
  assert.notEqual(wallLot(12, 6), wallLot(13, 6));
});
