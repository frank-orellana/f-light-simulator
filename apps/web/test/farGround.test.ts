import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks } from 'node:module';
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/(farGround|slices)$/.test(id) ? `${id}.ts` : id, context) });
const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
const { Scene } = await import('@babylonjs/core/scene');
const { FreeCamera } = await import('@babylonjs/core/Cameras/freeCamera');
const { StandardMaterial } = await import('@babylonjs/core/Materials/standardMaterial');
const { Vector3 } = await import('@babylonjs/core/Maths/math.vector');
const { terrainMeshes } = await import('../src/render/terrain.ts');
const { createBuildQueue } = await import('../src/render/buildQueue.ts');

test('The ground is drawn exactly nearby and coarser far away, and stays where it is once that is made', () => {
  const scene = new Scene(new NullEngine()), size = 33, count = 8, chunk = 512;
  const heights = Float32Array.from({ length: size * size }, (_, k) => 40 + 3 * Math.sin(k % size) + 3 * Math.sin(Math.floor(k / size) * 1.3));
  const terrain = { count, chunk, step: 0.01, chunks: Array.from({ length: count * count }, () => ({ size, heights })) };
  const builds = createBuildQueue();
  const blocks = terrainMeshes(scene, terrain, new StandardMaterial('ground', scene), builds);
  for (const { mesh } of blocks) mesh.freezeWorldMatrix(); // as field.ts does
  const [{ mesh, pick }] = blocks, exact = mesh.subMeshes[0].indexCount, box = () => mesh.getBoundingInfo().boundingBox.centerWorld.asArray().map(Math.round);
  const place = box();
  const camera = new FreeCamera('eye', Vector3.Zero(), scene), drawnFrom = (x: number) => {
    camera.position.set(x, 100, -1024);
    camera.computeWorldMatrix();
    const out = { start: 0, count: exact };
    pick!(camera, out);
    return out.count;
  };
  assert.deepEqual([place[0], place[2]], [-1024, -1024]);
  const isMade = () => mesh.getIndices()!.length > exact, build = () => { for (let i = 0; i < 2000 && !isMade(); i++) builds.run(); };
  drawnFrom(-1024);
  build();
  assert.ok(!isMade(), 'nothing is made for where the camera is beside it');
  assert.equal(drawnFrom(3000), exact, 'exact until it is made');
  build();
  assert.ok(isMade());
  assert.deepEqual([box()[0], box()[2]], [-1024, -1024], 'where it was');
  assert.equal(mesh.subMeshes[0].indexCount, exact, 'exact for whatever asks no batch');
  const [near, far, farther] = [drawnFrom(-1024), drawnFrom(3000), drawnFrom(60000)];
  assert.ok(near === exact && far < near && farther <= far, `${near}, ${far}, ${farther}`);
  const corners = mesh.getTotalVertices();
  assert.ok((mesh.getIndices() as Uint32Array).every((i) => i < corners));
});
