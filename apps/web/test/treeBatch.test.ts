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
const { isBatched } = await import('../src/render/batch.ts');
const { instances } = await import('../src/render/tiles.ts');
const { asBuilt, createTreeOrder } = await import('../src/render/treeOrder.ts');

test('Tiles of trees are drawn by one mesh, those shown, in reach and in sight, nearest first, but what a camera skips', async () => {
  const engine = new NullEngine(), scene = new Scene(engine), camera = new FreeCamera('eye', Vector3.Zero(), scene);
  camera.setTarget(new Vector3(0, 0, 1));
  const material = new StandardMaterial('leaves', scene), batches = createTreeBatches(scene);
  /** Told by how many trees it has. */
  const tile = (trees: number, z: number, reach = 1000, x = 0, apart = 0.01) => {
    const mesh = CreateBox(`oak@${z}`, { size: 1 }, scene);
    mesh.material = material;
    instances(mesh, Array.from({ length: trees }, (_, i) => Matrix.Translation(x + i * apart, 0, z)));
    mesh.thinInstanceSetBuffer('tint', new Float32Array(4 * trees), 4, true);
    mesh.addLODLevel(reach, null);
    mesh.freezeWorldMatrix();
    batches.add(mesh, 'oak');
    assert.ok(isBatched(mesh));
    return mesh;
  };
  tile(5, 300);
  const near = tile(2, 10), hidden = tile(3, 20);
  tile(7, -20); // behind
  tile(8, 200, 100); // out of reach
  tile(9, 60, 1000, 60, 20); // beside what is seen, only the ball around them in it
  hidden.setEnabled(false);
  const others = scene.meshes.length;
  scene.getActiveMeshCandidates = () => { const data = scene.meshes.filter((m) => !isBatched(m)); return { data, length: data.length }; };
  const drawn: number[] = [], draw = engine.drawElementsType.bind(engine);
  engine.drawElementsType = (...args: Parameters<typeof draw>) => { drawn.push(args[3] ?? 0); draw(...args); };
  const frame = async () => {
    for (let tries = 0; tries < 50; tries++) { // until its shaders are made
      drawn.length = 0;
      scene.render();
      if (drawn.length) return [...drawn];
      await new Promise((done) => { setTimeout(done, 10); });
    }
    return drawn;
  };
  assert.deepEqual(await frame(), [2, 5]);
  assert.equal(others, 7, 'one mesh for them all');
  near.dispose();
  batches.look();
  hidden.setEnabled(true);
  batches.look();
  assert.deepEqual(await frame(), [3, 5]);
  skipTiles(camera, (_, eye) => eye.z === 0 && _ === hidden);
  assert.deepEqual(await frame(), [5]);
  batches.dispose();
  assert.equal(scene.meshes.length, 5);
  scene.dispose();
});

test('The trees of a tile near the eye go to the GPU from near to far, and as they were built once their colours are set anew', () => {
  const engine = new NullEngine(), scene = new Scene(engine), eye = { x: 100, z: 0 };
  new FreeCamera('eye', Vector3.Zero(), scene);
  const mesh = CreateBox('oak', { size: 1 }, scene), order = createTreeOrder(scene);
  instances(mesh, [10, 90, 50].map((x) => Matrix.Translation(x, 0, 0)));
  mesh.thinInstanceSetBuffer('tint', new Float32Array([1, 2, 3].flatMap((c) => [c, c, c, c])), 4, true);
  const sent: number[][] = [];
  engine.updateDynamicVertexBuffer = (_, data) => { sent.push([...(data as Float32Array)]); };
  const places = (data: number[]) => data.filter((_, i) => i % 16 === 12), see = () => { sent.length = 0; order.sees(mesh, eye); scene.render(); };
  see();
  assert.deepEqual(places(sent[0]), [90, 50, 10]);
  assert.deepEqual(sent[1].filter((_, i) => i % 4 === 0), [2, 3, 1], 'each keeps its colour');
  see();
  assert.equal(sent.length, 0, 'not again for an eye that stays');
  asBuilt(mesh);
  assert.deepEqual(places(sent[0]), [10, 90, 50]);
  eye.x = 0;
  see();
  assert.deepEqual(places(sent[0]), [10, 50, 90]);
  order.dispose();
});
