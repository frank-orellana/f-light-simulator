// Houses are baked into one mesh a tile: every face must still point out, where instances put it.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Scene } from '@babylonjs/core/scene.js';
import { FACADES } from '@f-light/core/cityModels';
import type { Structure } from '@f-light/core/map';

registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/(facades|haze)$/.test(id) ? `${id}.ts` : id, context) });
const { roofLine } = await import('@f-light/core/roofs');
const { Houses } = await import('../src/render/houses.ts');
const { paintOf, wholeAt } = await import('../src/render/buildingPaint.ts');
const { facadeOf, wallLot, CONCRETE_UNITS, CONCRETE_WALL, wallCorner, wallPictures, WALL_UNITS } = await import('../src/render/facades.ts');

test('a tile of houses is one mesh, its faces out, its roofs marked', () => {
  const scene = new Scene(new NullEngine()), tile = new Houses(250, 250);
  const shared = { width: 8, length: 12, foot: 3, ground: 4, top: 9, eave: 0.4, facade: 'boards' as const, wall: [1, 0.5, 0], roof: [0.2, 0.2, 0.2] };
  tile.add({ ...shared, x: 300, z: 200, heading: 0.7, ridge: 12 });
  const p = tile.mesh('one', scene, new StandardMaterial('houses', scene));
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

test('lean-to and round roofs close, and doors stand on their walls, all facing out', () => {
  const scene = new Scene(new NullEngine()), material = new StandardMaterial('houses', scene);
  for (const shape of ['lean', 'round'] as const) {
    const tile = new Houses(0, 0);
    tile.add({
      x: 0, z: 0, heading: 0, width: 12, length: 20, foot: 0, ground: 1, top: 5, ridge: 8, shape, eave: 0, facade: 'hall', wall: [1, 1, 1], roof: [0.2, 0.2, 0.2], door: [0.5, 0.5, 0.5],
      doors: ([0, 1, 2, 3] as const).map((side) => ({ side, along: 2, width: 9, height: 3 })),
    });
    const mesh = tile.mesh('one', scene, material), at = mesh.getVerticesData('position')!, normals = mesh.getVerticesData('normal')!, colours = mesh.getVerticesData('color')!, indices = mesh.getIndices()!;
    const corner = (i: number) => [at[3 * i], at[3 * i + 1], at[3 * i + 2]];
    let inside = 0; // six times what the walls, the roof and an open floor hold
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => corner(indices[t + k])), n = [0, 1, 2].map((k) => normals[3 * indices[t] + k]);
      const u = b.map((v, i) => v - a[i]), v = c.map((w, i) => w - a[i]);
      const face = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      assert.ok(n.reduce((s, w, i) => s + w * (a[i] + b[i] + c[i] - [0, 9, 0][i]), 0) > 0, `${shape}: face ${t / 3} points out`);
      assert.ok(n.reduce((s, w, i) => s + w * face[i], 0) < 0, `${shape}: face ${t / 3} is drawn from outside`);
      if (Math.abs(colours[4 * indices[t]] - 1) < 0.01 || Math.abs(colours[4 * indices[t]] - 0.2) < 0.01) inside -= a.reduce((s, w, i) => s + w * face[i], 0);
    }
    // The floor is at 0, so it adds nothing. An arch's area: between the chord and its corners.
    const line = roofLine(shape, 12, 3), over = line.slice(1).reduce((s, [x, y], i) => s + (x - line[i][0]) * (y + line[i][1]) / 2, 0);
    assert.ok(Math.abs(inside / 6 - (12 * 5 + over) * 20) < 0.1, `${shape} is closed: ${inside / 6}`);
    const doors = Array.from({ length: at.length / 3 }, (_, i) => i).filter((i) => Math.abs(colours[4 * i] - 0.5) < 0.06);
    assert.equal(doors.length, 4 * 2 * 4); // two leaves each
    for (const i of doors) {
      const [x, y, z] = corner(i);
      assert.ok(Math.abs(Math.abs(x) - 6.05) < 1e-4 || Math.abs(Math.abs(z) - 10.05) < 1e-4);
      assert.ok([1, 4].some((h) => Math.abs(y - h) < 1e-5));
    }
  }
});

test('a lean-to reaches past its low wall, not into what stands at its high one', () => {
  const scene = new Scene(new NullEngine()), tile = new Houses(0, 0);
  tile.add({ x: 0, z: 0, heading: 0, width: 10, length: 20, foot: 0, ground: 0, top: 4, ridge: 6, shape: 'lean', eave: 0.5, facade: 'plain', wall: [1, 1, 1], roof: [0.2, 0.2, 0.2] });
  const mesh = tile.mesh('one', scene, new StandardMaterial('houses', scene)), at = mesh.getVerticesData('position')!, colours = mesh.getVerticesData('color')!;
  const roof = Array.from({ length: at.length / 3 }, (_, i) => i).filter((i) => colours[4 * i + 3] === 0).map((i) => [at[3 * i], at[3 * i + 1], Math.abs(at[3 * i + 2])].map((v) => Math.round(v * 1000) / 1000));
  assert.deepEqual(new Set(roof.map(String)), new Set(['-5.5,3.9,10.5', '5,6,10.5']));
});

test('a finished tile stays as it is while others are gathered in its lists', () => {
  const scene = new Scene(new NullEngine()), material = new StandardMaterial('houses', scene), KINDS = ['position', 'normal', 'color', 'wallAt'];
  const gather = (seed: number, count: number) => {
    const tile = new Houses(0, 0);
    for (let i = 0; i < count; i++) {
      const r = (k: number) => Math.abs(Math.sin(seed * 7 + i * 1.7 + k)), top = 5 + 40 * r(1);
      tile.add({
        x: 200 * r(2), z: 200 * r(3), heading: 3 * r(4), width: 5 + 20 * r(5), length: 5 + 30 * r(6), foot: 1, ground: 2, top, ridge: i % 3 ? top + 4 : undefined, eave: 0.3,
        facade: FACADES[i % FACADES.length], wall: [r(7), r(8), r(9)], roof: [r(10), r(11), r(12)],
      });
    }
    return tile;
  };
  const data = (tile: InstanceType<typeof Houses>) => { const mesh = tile.mesh('tile', scene, material); return [...KINDS.map((kind) => mesh.getVerticesData(kind)!), mesh.getIndices()!]; };
  const first = data(gather(1, 300)), copy = first.map((list) => Array.from(list));
  // Two at once, as the map's own are, and one larger than any before.
  const together = [gather(2, 50), gather(1, 300)], [, again] = together.map(data);
  data(gather(3, 4000));
  for (const [i, list] of copy.entries()) {
    assert.ok(list.every((v, k) => v === first[i][k]), `list ${i} was written over`);
    assert.ok(list.length === again[i].length && list.every((v, k) => v === again[i][k]), `list ${i}: the same houses, another mesh`);
  }
  assert.throws(() => { together[0].add({} as never); }, 'nor is anything added to one that is finished');
});

test('each wall knows where its corners are, from the ground up, and roofs have no windows', () => {
  const scene = new Scene(new NullEngine()), tile = new Houses(0, 0);
  tile.add({ x: 0, z: 0, heading: 1, width: 9, length: 21, foot: 2, ground: 3, top: 33, eave: 0, facade: 'office', wall: [1, 1, 1], roof: [0, 0, 0] });
  const wall = tile.mesh('one', scene, new StandardMaterial('houses', scene)).getVerticesData('wallAt')!;
  const corners = Array.from({ length: wall.length / 4 }, (_, i) => Array.from(wall.slice(4 * i, 4 * i + 4)));
  const walls = corners.slice(0, 16), kinds = corners.map((c) => c[3] % 8);
  assert.deepEqual([...new Set(walls.map((c) => c[2]))].sort((a, b) => a - b), [4, 10]); // windows on 9 and 21 m
  for (const [along, up, windows, tall] of walls) {
    const margin = 0.4 * windows / (windows === 4 ? 9 - 0.8 : 21 - 0.8);
    assert.ok([-margin, windows + margin].some((at) => Math.abs(along / WALL_UNITS - at) < 0.01), `${along}`);
    assert.ok([-8 / 30, 8].some((at) => Math.abs(up / WALL_UNITS - at) < 0.01), `${up}`); // a metre of it is in the ground
    assert.equal(Math.floor(tall / 8), 8); // floors on 30 m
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

test('a building more in the middle of the map\'s list changes no other\'s colours', () => {
  const at = (x: number, more: Partial<Structure> = {}): Structure => ({ kind: 'house', x, z: 30, heading: 0, width: 8, length: 12, top: 5, ridge: 8, surface: 'concrete', ...more });
  const colours = (list: Structure[]) => new Map(list.flatMap((s, i) => {
    if (s.joined) return [];
    const whole = wholeAt(list, i);
    return [[s.x, paintOf({ kind: 'house', ...whole, flat: false }, whole.n, wallLot(whole.n, whole.tall), [0, 0, 0])] as const];
  }));
  const town = Array.from({ length: 60 }, (_, i) => at(20 * i)), before = colours(town);
  const after = colours([...town.slice(0, 9), at(5000), at(5000, { z: 40, joined: true }), ...town.slice(9)]);
  assert.equal(after.size, 61);
  for (const [x, own] of before) assert.deepEqual(after.get(x), own);
  const kinds = new Set([...before.values()].map((p) => `${p.wall} ${p.roof}`));
  assert.ok(kinds.size > 12, `neighbours differ: ${kinds.size} kinds of colours on 60`);
});

test('a wall too short for windows, and a roof, have none', () => {
  assert.ok(wallCorner(0, 0, 1.5, 9, 'office')[2] < 0);
  assert.ok(wallCorner(0, 0, 40, 9, 'plain')[2] < 0);
});

test('a wall of concrete has no windows, is told from a plain one and says how far along it is', () => {
  const at = (along: number) => wallCorner(along, 4, 40, 9, 'concrete');
  assert.equal(at(3)[2], CONCRETE_WALL);
  assert.ok(wallCorner(3, 4, 40, 9, 'plain')[2] > CONCRETE_WALL / 2 - 1);
  assert.equal(at(3)[3] % 8, 0); // the picture of a plain wall
  assert.equal(at(5)[0] - at(3)[0], 2 * CONCRETE_UNITS);
});

test('a kind\'s picture has as much glass as its window is large', () => {
  const data = wallPictures(), side = 128, kind = FACADES.indexOf('office');
  let glass = 0;
  for (let i = kind * side * side; i < (kind + 1) * side * side; i++) glass += data[4 * i] / 255;
  assert.ok(Math.abs(glass / side / side - 0.76 * 0.56) < 0.002);
});
