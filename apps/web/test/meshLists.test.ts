import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks } from 'node:module';
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/(cameras|views)$/.test(id) ? `${id}.ts` : id, context) });
const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
const { Scene } = await import('@babylonjs/core/scene');
const { FreeCamera } = await import('@babylonjs/core/Cameras/freeCamera');
const { Vector3 } = await import('@babylonjs/core/Maths/math.vector');
const { CreateBox } = await import('@babylonjs/core/Meshes/Builders/boxBuilder');
const { TransformNode } = await import('@babylonjs/core/Meshes/transformNode');
const { COCKPIT_LAYER, DEFAULT_LAYERS, EXTERIOR_LAYER } = await import('../src/render/cameras.ts');
const { createMeshLists } = await import('../src/render/meshLists.ts');

test('The cockpit goes with the aircraft only in the views that show it, and is where it should be in the first frame of those', () => {
  const engine = new NullEngine(), scene = new Scene(engine), camera = new FreeCamera('eye', new Vector3(0, 0, -10), scene), lists = createMeshLists();
  const plane = new TransformNode('plane', scene), radio = 0x20000000;
  const part = (name: string, layer: number) => {
    const mesh = CreateBox(name, { size: 1 }, scene);
    mesh.parent = plane;
    mesh.layerMask = layer;
    return mesh;
  };
  const wing = part('wing', DEFAULT_LAYERS), windows = part('windows', EXTERIOR_LAYER), dial = part('dial', COCKPIT_LAYER), screen = part('screen', radio);
  lists.fill([wing, windows, dial, screen], scene.meshes);
  scene.getActiveMeshCandidates = () => lists.of(scene.activeCamera);
  const at = (mesh: typeof dial) => mesh.getBoundingInfo().boundingBox.centerWorld.z;
  /** What it draws, the aircraft having flown on to there. */
  const frame = (layers: number, z: number) => {
    plane.position.z = z;
    camera.layerMask = layers;
    scene.render();
    const { data, length } = scene.getActiveMeshes();
    return data.slice(0, length).map(({ name }) => name);
  };
  const OUTSIDE = DEFAULT_LAYERS | EXTERIOR_LAYER, INSIDE = DEFAULT_LAYERS | COCKPIT_LAYER;
  assert.deepEqual(frame(OUTSIDE, 1), ['wing', 'windows']);
  const before = at(dial);
  assert.deepEqual(frame(OUTSIDE, 2), ['wing', 'windows']);
  assert.deepEqual([at(wing), at(windows), at(dial)], [2, 2, before], 'seen from outside, the dial is not worked out');
  assert.deepEqual(frame(INSIDE, 3), ['wing', 'dial']);
  assert.deepEqual([at(wing), at(windows), at(dial)], [3, 3, 3], 'on board, what is seen from outside still casts the shadow');
  assert.deepEqual(frame(radio, 4), ['screen']);
  scene.dispose();
});
