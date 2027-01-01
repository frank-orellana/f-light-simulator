import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/\w+$/.test(id) ? `${id}.ts` : id, context) });
const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
const { Scene } = await import('@babylonjs/core/scene');
const { FreeCamera } = await import('@babylonjs/core/Cameras/freeCamera');
const { StandardMaterial } = await import('@babylonjs/core/Materials/standardMaterial');
const { Matrix, Vector3 } = await import('@babylonjs/core/Maths/math.vector');
const { CreateBox } = await import('@babylonjs/core/Meshes/Builders/boxBuilder');
const { createTreeBatches, skipTiles } = await import('../src/render/treeBatch.ts');
const { freezeStill, instances } = await import('../src/render/tiles.ts');
const { cellsOf, cutTrees, drawCells, drawOnly, setCells } = await import('../src/render/treeCells.ts');

const cutAll = (at: readonly (readonly [number, number])[]) => {
  const order = Uint32Array.from(at, (_, i) => i), steps = cutTrees(order, (tree, axis) => at[tree][axis]);
  for (;;) { const { done, value } = steps.next(); if (done) return { order, ends: value }; }
};

test('A tile is cut by how many trees it has: few stay whole, each is in one cell, and no cell is wider than its cut', () => {
  const spread = (n: number) => Array.from({ length: n }, (_, i) => [(i * 0.618) % 1, (i * 0.755) % 1] as const);
  assert.deepEqual(cutAll(spread(900)).ends, [900]);
  assert.deepEqual(cutAll([]).ends, []);
  const at = spread(30_000), { order, ends } = cutAll(at);
  assert.equal(ends.length, 16);
  assert.equal(ends.at(-1), at.length);
  assert.deepEqual([...order].sort((a, b) => a - b), at.map((_, i) => i));
  ends.forEach((end, i) => {
    const cell = [...order.subarray(ends[i - 1] ?? 0, end)].map((tree) => at[tree]);
    for (const axis of [0, 1]) assert.equal(new Set(cell.map((p) => Math.floor(p[axis] * 4))).size, 1);
  });
  // All in one corner: its cells are there, none where there are no trees.
  assert.equal(cutAll(at.map(([u, v]) => [u / 4, v / 4] as const)).ends.length, 1);
});

/** Trees in a row along x, a cell of each length, the cells apart. */
function row(scene: InstanceType<typeof Scene>, counts: number[], apart: number, z: number) {
  const own = CreateBox('tree', { size: 2 }, scene), mesh = CreateBox(`oak@${z}`, { size: 2 }, scene), ends: number[] = [];
  own.setEnabled(false);
  mesh.material = new StandardMaterial('leaves', scene);
  const places = counts.flatMap((n, i) => { ends.push((ends.at(-1) ?? 0) + n); return Array.from({ length: n }, (_, k) => Matrix.Translation((i - (counts.length - 1) / 2) * apart + k * 0.01, 0, 0)); });
  const matrices = new Float32Array(16 * places.length);
  places.forEach((m, i) => m.copyToArray(matrices, 16 * i));
  mesh.position.set(0, 0, z);
  instances(mesh, matrices);
  mesh.thinInstanceSetBuffer('tint', new Float32Array(4 * places.length), 4, false);
  freezeStill(mesh);
  setCells(mesh, matrices, ends, own);
  return mesh;
}

test('A camera that no trees are gathered for draws the cells it sees: near ones each on its own, far neighbours in one draw, their crowns in the box', async () => {
  const engine = new NullEngine(), scene = new Scene(engine), camera = new FreeCamera('eye', Vector3.Zero(), scene);
  camera.setTarget(new Vector3(0, 0, 1));
  camera.maxZ = 5000;
  skipTiles(camera, () => false);
  const batches = createTreeBatches(scene), drawn: number[] = [], draw = engine.drawElementsType.bind(engine);
  engine.drawElementsType = (...args: Parameters<typeof draw>) => { drawn.push(args[3] ?? 0); draw(...args); };
  const counts = async (mesh: ReturnType<typeof row>) => {
    batches.add(mesh, 'oak');
    scene.getActiveMeshCandidates = () => { const data = scene.meshes.filter((m) => m.getClassName() === 'TreeHost'); return { data, length: data.length }; };
    for (let tries = 0; tries < 50; tries++) {
      drawn.length = 0;
      scene.render();
      if (drawn.length) break;
      await new Promise((done) => { setTimeout(done, 10); });
    }
    mesh.dispose();
    batches.look();
    return [...drawn];
  };
  const near = row(scene, [1, 2, 3, 4, 5], 60, 100), [cell] = cellsOf(near)!;
  assert.ok(cell.x0 === -121 && cell.x1 === -119 && cell.y1 === 1 && cell.z0 === 99, 'a crown wide past the trunk');
  assert.deepEqual(await counts(near), [3, 2, 4], 'the outer ones out of sight');
  assert.deepEqual(await counts(row(scene, [1, 2, 3, 4, 5], 500, 1000)), [9]);
  scene.dispose();
});

test('A shadow map draws the cells in it, all of them where nobody asks for some', () => {
  const engine = new NullEngine(), scene = new Scene(engine), mesh = row(scene, [1, 2, 3, 4], 100, 0), cells = cellsOf(mesh)!, drawn: number[] = [];
  engine.drawElementsType = (...[, , , n]: Parameters<typeof engine.drawElementsType>) => { drawn.push(n ?? 0); };
  mesh.geometry!._bind = () => {};
  const all = () => { drawn.length = 0; drawCells(mesh, cells, {} as never, engine, 0); return [...drawn]; };
  assert.deepEqual(all(), [10]);
  drawOnly((c) => c.count !== 2, () => { assert.deepEqual(all(), [1, 7]); });
  assert.deepEqual(all(), [10]);
  scene.dispose();
});
