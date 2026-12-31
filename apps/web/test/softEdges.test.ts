import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/\w+$/.test(id) ? `${id}.ts` : id, context) });
const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
const { Scene } = await import('@babylonjs/core/scene');
const { FreeCamera } = await import('@babylonjs/core/Cameras/freeCamera');
const { Vector3 } = await import('@babylonjs/core/Maths/math.vector');
const { HemisphericLight } = await import('@babylonjs/core/Lights/hemisphericLight');
const { MaterialPluginBase } = await import('@babylonjs/core/Materials/materialPluginBase');
const { StandardMaterial } = await import('@babylonjs/core/Materials/standardMaterial');
const { CreateBox } = await import('@babylonjs/core/Meshes/Builders/boxBuilder');
const { defineSoft, freezeSoft, setSteadyTrees, softEdges } = await import('../src/render/softEdges.ts');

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

test('a frozen tree is looked at again only when its edges or the lights change', async () => {
  const engine = new NullEngine(), scene = new Scene(engine), canvas = engine as unknown as { _gl?: unknown };
  canvas._gl = { getContextAttributes: () => ({ antialias: true }) };
  setSteadyTrees(scene, 'off');
  canvas._gl = undefined;
  new FreeCamera('eye', new Vector3(0, 0, -5), scene);
  let looks = 0, soft = false;
  class Edges extends MaterialPluginBase {
    override prepareDefines(defines: Record<string, unknown>) {
      looks++;
      defineSoft(defines, 'TREE_SOFT', softEdges(scene));
      soft = !!defines.TREE_SOFT;
    }
  }
  const material = new StandardMaterial('tree', scene);
  new Edges(material, 'Edges', 200, { TREE_SOFT: false }, true, true);
  freezeSoft(material);
  CreateBox('box', {}, scene).material = material;
  /** Also while the shader is made. */
  const looked = async () => { looks = 0; scene.render(); await scene.whenReadyAsync(); scene.render(); return looks; };
  await looked();
  await looked();
  assert.equal(await looked(), 0, 'nothing changed');
  setSteadyTrees(scene, 'always');
  assert.ok(await looked() && soft);
  await looked();
  assert.equal(await looked(), 0);
  setSteadyTrees(scene, 'off');
  assert.ok(await looked() && !soft);
  new HemisphericLight('sky', Vector3.Up(), scene);
  assert.ok(await looked(), 'a light more');
  await looked();
  assert.equal(await looked(), 0);
});
