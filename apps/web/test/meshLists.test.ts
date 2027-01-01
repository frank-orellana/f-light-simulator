import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks } from 'node:module';
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/(aircraftShade|awayWalls|batch|cameras|pool|views)$/.test(id) ? `${id}.ts` : id, context) });
const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
const { Scene } = await import('@babylonjs/core/scene');
const { FreeCamera } = await import('@babylonjs/core/Cameras/freeCamera');
const { Vector3 } = await import('@babylonjs/core/Maths/math.vector');
const { CreateBox } = await import('@babylonjs/core/Meshes/Builders/boxBuilder');
const { TransformNode } = await import('@babylonjs/core/Meshes/transformNode');
const { COCKPIT_LAYER, DEFAULT_LAYERS, EXTERIOR_LAYER } = await import('../src/render/cameras.ts');
const { setBatched } = await import('../src/render/batch.ts');
const { createMeshLists, watchMeshes } = await import('../src/render/meshLists.ts');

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

test('The lists are made again only for a mesh that is in them: not as those that a batch draws come and go', async () => {
  const scene = new Scene(new NullEngine()), lists = createMeshLists(), watch = watchMeshes(scene, lists);
  /** Babylon tells of a new mesh a moment after it. */
  const told = () => new Promise((done) => { setTimeout(done, 5); });
  const box = (name: string) => CreateBox(name, { size: 1 }, scene);
  const wall = box('wall');
  await told();
  assert.equal(watch.changed(), true, 'a mesh came');
  lists.fill([wall], scene.meshes);
  assert.equal(watch.changed(), false);
  const tile = box('tile');
  setBatched(tile);
  await told();
  assert.equal(watch.changed(), false, 'one that a batch draws came');
  tile.dispose();
  assert.equal(watch.changed(), false, 'and went');
  const radio = box('radio');
  radio.layerMask = 0x20000000;
  setBatched(radio);
  await told();
  assert.equal(watch.changed(), true, 'on a layer of its own it is listed, batch or not');
  setBatched(wall);
  assert.equal(watch.changed(), true, 'one in the list was given to a batch');
  lists.fill([], scene.meshes);
  const late = box('late');
  await told();
  assert.equal(watch.changed(), true);
  lists.fill([late], scene.meshes);
  late.dispose();
  assert.equal(watch.changed(), true, 'one in the list went');
  watch.dispose();
  scene.dispose();
});
