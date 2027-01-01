// A shader readied before there is an aircraft, as behind the menu, is the one drawn with once there is.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera.js';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
import { Scene } from '@babylonjs/core/scene.js';

registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/\w+$/.test(id) ? `${id}.ts` : id, context) });
const { createSun } = await import('../src/render/sun.ts');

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
