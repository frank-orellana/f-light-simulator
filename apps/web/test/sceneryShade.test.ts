// What only casts shadows is shown while its map is drawn, and never stays in sight.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera.js';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore.js';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import type { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
import { Scene } from '@babylonjs/core/scene.js';

registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/\w+$/.test(id) ? `${id}.ts` : id, context) });
const { createSceneryShade, receiveShade } = await import('../src/render/sceneryShade.ts');
const { noShine } = await import('../src/render/noShine.ts');
const receive = (material: InstanceType<typeof StandardMaterial>) => receiveShade(material, false);

test('hidden casters are hidden again, also when asking for the map binds it', () => {
  const scene = new Scene(new NullEngine()), tree = MeshBuilder.CreateBox('caster', {}, scene);
  tree.material = new StandardMaterial('m', scene);
  tree.setEnabled(false);
  let shown = 0;
  tree.onEnabledStateChangedObservable.add((on) => { if (on) shown++; });
  new FreeCamera('camera', new Vector3(0, 2, -5), scene);
  const shade = createSceneryShade(scene, new DirectionalLight('sun', new Vector3(-1, -2, 1), scene), false);
  for (let i = 0; i < 6; i++) shade.update(() => ({ trees: [tree], buildings: [] }), 1, Vector3.Zero(), () => 0);
  assert.ok(shown > 0, 'shown for the maps');
  assert.equal(tree.isEnabled(false), false, 'and hidden again');
});

test('Babylon is given one of each group of casters alike, not all', () => {
  const scene = new Scene(new NullEngine()), wall = new StandardMaterial('wall', scene), roof = new StandardMaterial('roof', scene);
  const box = (name: string, material: StandardMaterial) => {
    const mesh = MeshBuilder.CreateBox(name, {}, scene);
    mesh.material = material;
    return mesh;
  };
  const buildings = [box('a', wall), box('b', wall), box('c', roof), box('d', wall)];
  new FreeCamera('camera', new Vector3(0, 2, -5), scene);
  const shade = createSceneryShade(scene, new DirectionalLight('sun', new Vector3(-1, -2, 1), scene), false);
  shade.update(() => ({ trees: [], buildings }), 1, Vector3.Zero(), () => 0);
  const lists = scene.textures.map((map) => (map as RenderTargetTexture).renderList?.map((mesh) => mesh.name)).filter((list) => list?.length);
  assert.ok(lists.length > 0, 'a map has casters');
  for (const list of lists) assert.deepEqual(list, ['a', 'c']);
});

test('in VR the large map is drawn anew in strips, in a map that is shown once it is whole', async () => {
  const engine = new NullEngine(), scene = new Scene(engine), box = MeshBuilder.CreateBox('a', {}, scene), strips: number[][] = [];
  box.material = new StandardMaterial('m', scene);
  Object.assign(engine, { enableScissor: (...at: number[]) => { strips.push(at); }, disableScissor: () => {} });
  new FreeCamera('camera', new Vector3(0, 2, -5), scene);
  const shade = createSceneryShade(scene, new DirectionalLight('sun', new Vector3(-1, -2, 1), scene), false), maps = () => scene.textures.length;
  let now = 0;
  const fly = async (x: number, frames: number, inParts: boolean) => { for (let i = 0; i < frames; i++) { shade.update(() => ({ trees: [box], buildings: [] }), 1, new Vector3(x, 0, 0), () => 0, inParts, now += 14); scene.render(); await new Promise((r) => setTimeout(r)); } };
  await fly(0, 10, true);
  assert.deepEqual([strips.length, maps()], [0, 3], 'the first whole: there is none to show meanwhile');
  await fly(130, 10, true);
  assert.deepEqual([strips, maps()], [[0, 128, 256, 384].map((from) => [0, from, 512, 128]), 4]);
  await fly(1000, 10, true);
  assert.equal(strips.length, 4, 'after a jump at once');
  await fly(1000, 1, false);
  assert.equal(maps(), 3, 'the second is let go of outside VR');
});

test('turning the shadows on takes no light from a mesh: Babylon would not draw it until its new shader is made', () => {
  const scene = new Scene(new NullEngine()), sun = new DirectionalLight('sun', new Vector3(-1, -2, 1), scene);
  const ground = MeshBuilder.CreateBox('ground', {}, scene);
  ground.material = new StandardMaterial('m', scene);
  new FreeCamera('camera', new Vector3(0, 2, -5), scene);
  scene.render();
  const defines = ground.subMeshes[0].materialDefines!;
  assert.equal(defines._areLightsDisposed, false);
  createSceneryShade(scene, sun, false);
  assert.deepEqual(ground.lightSources, [sun]);
  assert.equal(defines._areLightsDisposed, false);
});

test('the shadow shader has no function that takes an array: Chrome 160 on Android refuses one longer than its textures', () => {
  const shader = ShaderStore.IncludesShadersStore.shadowsFragmentFunctions!;
  assert.match(shader, /float computeShadowWithPCF3\(/, 'what draws our shadows is there');
  assert.doesNotMatch(shader, /^float \w+\([^)]*\[/m);
  assert.equal(shader.match(/^#if/gm)?.length, shader.match(/^#endif/gm)?.length, 'and every #if ends');
});

test('its lights are not the scene\'s: Babylon\'s glTF loader would have every shader made again for that many', () => {
  const scene = new Scene(new NullEngine()), sun = new DirectionalLight('sun', new Vector3(-1, -2, 1), scene);
  const shade = createSceneryShade(scene, sun, false);
  assert.deepEqual(scene.lights, [sun]);
  shade.dispose();
  assert.deepEqual(scene.lights, [sun]);
});

test('the same plugins make the same shader, whichever a material was given first', () => {
  const scene = new Scene(new NullEngine());
  const names = [[noShine, receive], [receive, noShine]].map((plugins, i) => {
    const material = new StandardMaterial(`m${i}`, scene);
    for (const plugin of plugins) plugin(material);
    return material.pluginManager!['_plugins'].map((plugin) => plugin.name);
  });
  assert.deepEqual(names[0], names[1]);
});
