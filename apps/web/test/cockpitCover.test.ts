// The drawing of what the cockpit hides lets go of an aircraft's parts once they are gone: they stayed in memory for as long as the page was open.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { Scene } from '@babylonjs/core/scene.js';

registerHooks({ resolve: (id, context, next) => {
  if (id === '../platform/errors') return { url: 'data:text/javascript,export const reportAsyncError = (e) => { throw e; };', shortCircuit: true };
  return next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.{1,2}\/.*(?<!\.\w+)$/.test(id) ? `${id}.ts` : id, context);
} });
const { createCockpitCover } = await import('../src/render/cockpitCover.ts');
setFlagsFromString('--expose-gc');
const clean = runInNewContext('gc') as () => void;
Object.assign(globalThis, { WebGL2RenderingContext: {} });

test('ten aircraft flown from the cockpit, one after the other: the drawing keeps none that is gone', async () => {
  const engine = new NullEngine(), scene = new Scene(engine), plane = new TransformNode('plane', scene), camera = new FreeCamera('camera', Vector3.Zero(), scene);
  Object.defineProperty(engine, 'webGLVersion', { value: 2 });
  let drawn = 0;
  Object.assign(engine, { _readPixelsAsync: async (..._: unknown[]) => { drawn++; } });
  plane.rotationQuaternion = new Quaternion();
  const cover = createCockpitCover(scene, plane, () => false), seen: WeakRef<object>[] = [];
  const fly = async () => {
    const part = CreateBox('part', { size: 0.1 }, scene);
    part.material = new StandardMaterial('part', scene);
    part.parent = plane;
    cover.changed();
    for (let frame = 0; frame < 20 && drawn < seen.length + 1; frame++) { // its program first
      cover.update(1, camera);
      await new Promise((done) => { setTimeout(done); });
    }
    seen.push(new WeakRef(part));
    part.material.dispose();
    part.dispose();
  };
  for (let i = 0; i < 10; i++) await fly();
  assert.equal(drawn, 10);
  await new Promise((done) => { setTimeout(done); }); // a weak reference just read holds on till here
  clean();
  const held = seen.filter((part) => part.deref()).length;
  assert.ok(held <= 1, `${held} of 10 still held`); // the last one's drawing lists it till the next
  scene.dispose();
});
