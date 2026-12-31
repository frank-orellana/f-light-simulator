import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/\w+$/.test(id) ? `${id}.ts` : id, context) });
const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
const { Scene } = await import('@babylonjs/core/scene');
const { FreeCamera } = await import('@babylonjs/core/Cameras/freeCamera');
const { Vector3 } = await import('@babylonjs/core/Maths/math.vector');
const { DirectionalLight } = await import('@babylonjs/core/Lights/directionalLight');
const { Effect } = await import('@babylonjs/core/Materials/effect');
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
  const where = (far = true) => [flat, headset, eye].map((camera) => { scene.activeCamera = camera; return softEdges(scene, far); });
  assert.deepEqual(where(), [false, false, false], 'nothing chosen');
  setSteadyTrees(scene, 'vr');
  assert.deepEqual(where(), [false, true, true]);
  assert.deepEqual(where(false), [false, false, false], 'near trees in a headset');
  setSteadyTrees(scene, 'always');
  assert.deepEqual(where(), [antialias, true, true]);
  assert.deepEqual(where(false), [antialias, false, false], 'on a screen near trees too');
  inside._currentRenderTarget = {}; // the radio's picture
  scene.activeCamera = flat;
  assert.equal(softEdges(scene, true), false);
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
      defineSoft(defines, 'TREE_SOFT', softEdges(scene, true));
      soft = !!defines.TREE_SOFT;
    }
  }
  const material = new StandardMaterial('tree', scene);
  new Edges(material, 'Edges', 200, { TREE_SOFT: false }, true, true);
  freezeSoft(material, () => softEdges(scene, true));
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
  material.markDirty(true); // as sun.ts does
  assert.ok(await looked(), 'shadows come or go');
  await looked();
  assert.equal(await looked(), 0);
});

test('in a headset far trees alone are soft, and near ones stay frozen beside them', async () => {
  const engine = new NullEngine(), scene = new Scene(engine), canvas = engine as unknown as { _gl?: unknown };
  canvas._gl = { getContextAttributes: () => ({ antialias: true }) };
  setSteadyTrees(scene, 'vr');
  canvas._gl = undefined;
  new FreeCamera('headset', new Vector3(0, 0, -5), scene).getClassName = () => 'WebXRCamera';
  const looks = { near: 0, far: 0 }, drawn: Record<string, unknown> = {};
  for (const name of ['near', 'far'] as const) {
    const soft = () => softEdges(scene, name === 'far');
    class Edges extends MaterialPluginBase {
      override prepareDefines(defines: Record<string, unknown>) {
        looks[name]++;
        defineSoft(defines, 'TREE_SOFT', soft());
        drawn[name] = defines.TREE_SOFT;
      }
    }
    const material = new StandardMaterial(name, scene);
    new Edges(material, 'Edges', 200, { TREE_SOFT: false }, true, true);
    freezeSoft(material, soft);
    CreateBox(name, {}, scene).material = material;
  }
  for (let i = 0; i < 3; i++) {
    looks.near = looks.far = 0;
    scene.render();
    await scene.whenReadyAsync();
    scene.render();
  }
  assert.deepEqual(drawn, { near: false, far: true });
  assert.deepEqual(looks, { near: 0, far: 0 });
});

test('a frozen tree follows the sun when the season moves it', async () => {
  const scene = new Scene(new NullEngine()), sun = new DirectionalLight('sun', new Vector3(0, -1, 0), scene);
  new FreeCamera('eye', new Vector3(0, 0, -5), scene);
  const material = new StandardMaterial('tree', scene);
  freezeSoft(material, () => false);
  CreateBox('box', {}, scene).material = material;
  scene.render();
  await scene.whenReadyAsync();
  scene.render();
  const set = Effect.prototype.setFloat4, light: number[][] = [];
  Effect.prototype.setFloat4 = function (name, ...value) {
    if (name === 'vLightData0') light.push(value);
    return set.call(this, name, ...value);
  };
  try {
    sun.direction.set(0.6, -0.8, 0); // in place, as sun.ts does
    scene.render();
  } finally {
    Effect.prototype.setFloat4 = set;
  }
  assert.deepEqual(light, [[0.6, -0.8, 0, 1]]);
});
