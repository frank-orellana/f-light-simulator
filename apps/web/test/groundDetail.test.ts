import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks } from 'node:module';
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : id, context) });
const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
const { Scene } = await import('@babylonjs/core/scene');
const { FreeCamera } = await import('@babylonjs/core/Cameras/freeCamera');
const { StandardMaterial } = await import('@babylonjs/core/Materials/standardMaterial');
const { Vector3 } = await import('@babylonjs/core/Maths/math.vector');
const { CreateGround } = await import('@babylonjs/core/Meshes/Builders/groundBuilder');
const { detailGround } = await import('../src/render/groundDetail.ts');

test('The pattern of frozen ground stays where it is on the map as the floating origin goes with the camera', async () => {
  const scene = new Scene(new NullEngine(), { useFloatingOrigin: true }), camera = new FreeCamera('eye', new Vector3(0, 50, 0), scene);
  camera.setTarget(Vector3.Zero());
  const material = new StandardMaterial('grass', scene), ground = CreateGround('ground', { width: 9000, height: 9000 }, scene), sent: number[] = [];
  material.freeze();
  detailGround(material, 'medium', 'grass');
  assert.ok(material.isFrozen, 'else all of it is worked out and sent again each frame');
  ground.material = material;
  ground.freezeWorldMatrix();
  await scene.whenReadyAsync();
  const buffer = (material as unknown as { _uniformBuffer: { updateVector3(name: string, value: { x: number }): void } })._uniformBuffer, { updateVector3 } = buffer;
  buffer.updateVector3 = function (name, value) { if (name === 'detailOrigin') sent.push(value.x); updateVector3.call(this, name, value); };
  for (const x of [100, 200, 200, 300]) {
    camera.position.x = x;
    scene.render();
  }
  assert.deepEqual(sent, [100, 200, 200, 300]);
  scene.dispose();
});
