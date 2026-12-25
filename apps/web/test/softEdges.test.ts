import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : id, context) });
const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
const { Scene } = await import('@babylonjs/core/scene');
const { FreeCamera } = await import('@babylonjs/core/Cameras/freeCamera');
const { Vector3 } = await import('@babylonjs/core/Maths/math.vector');
const { setSteadyTrees, softEdges } = await import('../src/render/softEdges.ts');

for (const antialias of [true, false]) test(`Trees' edges are soft where the player chose, in antialiased pictures only (canvas ${antialias ? 'is' : 'is not'})`, () => {
  const engine = new NullEngine(), scene = new Scene(engine), flat = new FreeCamera('eye', Vector3.Zero(), scene);
  const inside = engine as unknown as { _gl: unknown; _currentRenderTarget: unknown };
  inside._gl = { getContextAttributes: () => ({ antialias }) };
  const headset = new FreeCamera('headset', Vector3.Zero(), scene), eye = new FreeCamera('left', Vector3.Zero(), scene);
  headset.getClassName = () => 'WebXRCamera';
  eye.rigParent = headset;
  const where = () => [flat, headset, eye].map((camera) => { scene.activeCamera = camera; return softEdges(scene); });
  assert.deepEqual(where(), [false, false, false], 'nothing chosen');
  setSteadyTrees(scene, 'vr');
  assert.deepEqual(where(), [false, true, true]);
  setSteadyTrees(scene, 'always');
  assert.deepEqual(where(), [antialias, true, true]);
  inside._currentRenderTarget = {}; // the radio's picture
  scene.activeCamera = flat;
  assert.equal(softEdges(scene), false);
  setSteadyTrees(scene, 'off');
  assert.deepEqual(where(), [false, false, false]);
});
