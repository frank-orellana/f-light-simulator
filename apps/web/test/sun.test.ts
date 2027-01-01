import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks } from 'node:module';
import type { Effect } from '@babylonjs/core/Materials/effect';
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/\w+$/.test(id) && /\/web\/src\//.test(context.parentURL ?? '') ? `${id}.ts` : id, context) });
const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
const { Scene } = await import('@babylonjs/core/scene');
const { Vector3 } = await import('@babylonjs/core/Maths/math.vector');
const { FreeCamera } = await import('@babylonjs/core/Cameras/freeCamera');
const { StandardMaterial } = await import('@babylonjs/core/Materials/standardMaterial');
const { MeshBuilder } = await import('@babylonjs/core/Meshes/meshBuilder');
const { createSun } = await import('../src/render/sun.ts');

test('A shader still drawn with after the shadows are turned off gets no map, not what lies in its place', () => {
  const scene = new Scene(new NullEngine()), sun = createSun(scene), at = Vector3.Zero(), asked: [string, unknown][] = [];
  const effect = { setDepthStencilTexture: (name: string, map: unknown) => { asked.push([name, map]); }, setFloat3() {}, setFloat4() {} } as unknown as Effect;
  const light = scene.getLightByName('sun')!;
  light._uniformBuffer.bindToEffect(effect, 'Light1'); // as Babylon does before it asks
  const bind = () => { light.transferTexturesToEffect(effect, '1'); return asked.splice(0); };
  const shadows = (detail: 'aircraft' | 'off') => { sun.update(detail, false, [], at, undefined, at, () => 0); };
  shadows('aircraft');
  assert.deepEqual(bind(), [], 'its map is there: Babylon gives it');
  shadows('off');
  assert.deepEqual(bind(), [['shadowTexture1', null]]);
  scene.dispose();
});

// A shader readied before there is an aircraft, as behind the menu, is the one drawn with once there is.
test('the ground has its shadows before the aircraft is there', () => {
  const scene = new Scene(new NullEngine()), ground = MeshBuilder.CreateGround('ground', {}, scene), material = new StandardMaterial('ground', scene);
  new FreeCamera('camera', new Vector3(0, 2, -5), scene);
  ground.material = material;
  ground.receiveShadows = true;
  const sun = createSun(scene), at = Vector3.Zero(), flat = () => 0;
  const shader = (aircraft: Parameters<typeof sun.update>[2]) => {
    sun.update('aircraft', false, aircraft, at, undefined, at, flat);
    material.isReadyForSubMesh(ground, ground.subMeshes[0]);
    return ground.subMeshes[0].effect;
  };
  const before = shader([]);
  assert.match(before!.defines, /#define SHADOW1\b/);
  const wing = MeshBuilder.CreateBox('wing', {}, scene);
  assert.equal(shader([wing]), before);
  wing.dispose();
  assert.equal(shader([]), before);
  assert.deepEqual(scene.meshes, [ground], 'nothing of its own in the scene');
});

test('the shadow map covers the aircraft alone, however far it is from the map\'s middle', () => {
  const scene = new Scene(new NullEngine()), sun = createSun(scene), at = new Vector3(3000, 5, -2000);
  const wing = MeshBuilder.CreateBox('wing', {}, scene);
  wing.position.copyFrom(at);
  wing.computeWorldMatrix(true);
  sun.update('aircraft', false, [wing], at, undefined, at, () => 0);
  const light = scene.lights.find((l) => l.name === 'sun')!, list = light.getShadowGenerator()!.getShadowMap()!.renderList!;
  for (const mesh of list) assert.ok(Vector3.Distance(mesh.getBoundingInfo().boundingBox.centerWorld, at) < 1, mesh.name);
});
