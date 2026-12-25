import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks } from 'node:module';
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/(aircraftShade|awayWalls|pool)$/.test(id) ? `${id}.ts` : id, context) });
const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
const { Scene } = await import('@babylonjs/core/scene');
const { FreeCamera } = await import('@babylonjs/core/Cameras/freeCamera');
const { StandardMaterial } = await import('@babylonjs/core/Materials/standardMaterial');
const { Vector3 } = await import('@babylonjs/core/Maths/math.vector');
const { CreateBox } = await import('@babylonjs/core/Meshes/Builders/boxBuilder');
const { createBatch, isBatched } = await import('../src/render/batch.ts');

test('A batch draws once each those of its meshes that are shown and in sight, nearest first, and none that is gone', async () => {
  const engine = new NullEngine(), scene = new Scene(engine), camera = new FreeCamera('eye', Vector3.Zero(), scene);
  camera.setTarget(new Vector3(0, 0, 1));
  const material = new StandardMaterial('walls', scene), batch = createBatch('walls', scene);
  const box = (name: string, z: number) => {
    const mesh = CreateBox(name, { size: 1 }, scene);
    mesh.position.z = z;
    mesh.material = material;
    mesh.freezeWorldMatrix();
    batch.add(mesh);
    return mesh;
  };
  const far = box('far', 50), near = box('near', 10), hidden = box('hidden', 20);
  box('behind', -20);
  hidden.setEnabled(false);
  scene.getActiveMeshCandidates = () => { const data = scene.meshes.filter((m) => !isBatched(m)); return { data, length: data.length }; };
  const drawn: number[] = [], draw = engine.drawElementsType.bind(engine);
  engine.drawElementsType = (...args: Parameters<typeof draw>) => { drawn.push(args[2]); draw(...args); };
  // Each told by how much of it there is to draw.
  far.subMeshes[0].indexCount = 3;
  near.subMeshes[0].indexCount = 6;
  hidden.subMeshes[0].indexCount = 9;
  const frame = async () => {
    for (let tries = 0; tries < 50; tries++) { // until its shaders are made
      drawn.length = 0;
      scene.render();
      if (drawn.length) return drawn;
      await new Promise((done) => { setTimeout(done, 10); });
    }
    return drawn;
  };
  assert.deepEqual(await frame(), [6, 3]);
  near.dispose();
  hidden.setEnabled(true);
  assert.deepEqual(await frame(), [9, 3]);
  scene.dispose();
});
