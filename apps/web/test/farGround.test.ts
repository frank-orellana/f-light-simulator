import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks } from 'node:module';
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/(farGround|pool|slices)$/.test(id) ? `${id}.ts` : id, context) });
const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
const { Scene } = await import('@babylonjs/core/scene');
const { FreeCamera } = await import('@babylonjs/core/Cameras/freeCamera');
const { StandardMaterial } = await import('@babylonjs/core/Materials/standardMaterial');
const { Vector3 } = await import('@babylonjs/core/Maths/math.vector');
const { terrainMeshes } = await import('../src/render/terrain.ts');
const { createBuildQueue } = await import('../src/render/buildQueue.ts');
const { atOnce } = await import('../src/render/slices.ts');

test('The ground is drawn exactly nearby and coarser far away, and stays where it is once that is made', () => {
  const engine = new NullEngine(), scene = new Scene(engine), size = 33, count = 4, chunk = 512;
  const heights = Float32Array.from({ length: size * size }, (_, k) => 40 + 3 * Math.sin(k % size) + 3 * Math.sin(Math.floor(k / size) * 1.3));
  const terrain = { count, chunk, step: 0.01, chunks: Array.from({ length: count * count }, () => ({ size, heights })) };
  // The graphics card's memory for corners and indices.
  const sent: number[] = [];
  Object.assign(engine, { _gl: { bindBuffer() {}, bufferSubData: (_: number, at: number, data: Uint16Array) => { data.forEach((v, i) => { sent[at / 2 + i] = v; }); } } });
  const builds = createBuildQueue();
  const blocks = atOnce(terrainMeshes(scene, terrain, new StandardMaterial('ground', scene), builds));
  for (const { mesh } of blocks) mesh.freezeWorldMatrix(); // as field.ts does
  const [{ mesh, pick }] = blocks, { indexStart, indexCount: exact } = mesh.subMeshes[0], box = () => mesh.getBoundingInfo().boundingBox.centerWorld.asArray().map(Math.round);
  const place = box();
  let drawn = { start: 0, count: 0, mesh };
  const camera = new FreeCamera('eye', Vector3.Zero(), scene), drawnFrom = (x: number) => {
    camera.position.set(x, 100, -512);
    camera.computeWorldMatrix();
    const out = { start: indexStart, count: exact, mesh };
    pick!(camera, out);
    drawn = out;
    return out.count;
  };
  assert.deepEqual([place[0], place[2]], [-512, -512]);
  const before = sent.length, meshes = scene.meshes.length, isMade = () => sent.length > before, build = () => { for (let i = 0; i < 2000 && !isMade(); i++) builds.run(); };
  drawnFrom(-512);
  build();
  assert.ok(!isMade(), 'nothing is made for where the camera is beside it');
  assert.equal(drawnFrom(3000), exact, 'exact until it is made');
  build();
  assert.ok(isMade());
  assert.equal(scene.meshes.length, meshes, 'no camera looks through more meshes');
  assert.equal(mesh.subMeshes[0].indexCount, exact, 'exact for whatever asks no batch');
  const [near, far, farther] = [drawnFrom(-512), drawnFrom(3000), drawnFrom(60000)];
  assert.ok(near === exact && far < near && farther <= far, `${near}, ${far}, ${farther}`);
  const { verticesStart, verticesCount } = drawn.mesh.subMeshes[0];
  assert.ok(drawn.mesh !== mesh && drawn.mesh.geometry === mesh.geometry, 'in the same buffers, so in the same draw');
  assert.ok(sent.slice(drawn.start, drawn.start + drawn.count).every((i) => i >= verticesStart && i < verticesStart + verticesCount));
});
