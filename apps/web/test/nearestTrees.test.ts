// The few nearest trees are models: how many must not depend on the wood, and moving must not make them pop.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera.js';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
import { Scene } from '@babylonjs/core/scene.js';

// The game's own imports leave Babylon's .js out, which Vite adds and Node does not.
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/\w+$/.test(id) ? `${id}.ts` : id, context) });
const { NearestPlaces, nearestTrees, newSight, sightOf } = await import('../src/render/nearestTrees.ts');

/** Places all over a square, the same every time. */
function wood(count: number, size: number) {
  let seed = 1;
  const next = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  return Float32Array.from({ length: 3 * count }, (_, i) => i % 3 === 1 ? 10 * next() : size * (next() - 0.5));
}

test('the nearest places are those that measuring every one gives, near to far', () => {
  const places = wood(4000, 600), search = new NearestPlaces(places, 12);
  for (const [x, y, z] of [[0, 2, 0], [-250, 40, 120], [299, 0, -299], [330, 5, 0], [900, 0, 0]]) {
    const all = Array.from({ length: 4000 }, (_, i) => Math.hypot(places[3 * i] - x, places[3 * i + 1] - y, places[3 * i + 2] - z)).sort((a, b) => a - b).filter((d) => d < 80);
    const n = search.search(x, y, z, 12, 80);
    assert.equal(n, Math.min(12, all.length));
    for (let i = 0; i < n; i++) {
      const id = search.found[i];
      assert.ok(Math.abs(Math.hypot(places[3 * id] - x, places[3 * id + 1] - y, places[3 * id + 2] - z) - all[i]) < 1e-6);
    }
    assert.ok(Math.abs(search.radius - (all[12] ?? 80)) < 1e-6, 'and how far the first one left out is');
  }
  assert.equal(new NearestPlaces(new Float32Array(0), 12).search(0, 0, 0, 12, 80), 0);
});

test('the hand-over lies between two trees, past the first that are always models', () => {
  // From the air, all about as far away.
  const places = wood(4000, 600), search = new NearestPlaces(places, 12), n = search.search(0, 50, 0, 12, 80);
  search.gap(n, 8);
  assert.ok(search.end > search.start && search.end <= search.radius);
  const far = Array.from(search.found.subarray(0, n), (id) => Math.hypot(places[3 * id], places[3 * id + 1] - 50, places[3 * id + 2]));
  assert.ok(far.every((d) => d <= search.start + 1e-4 || d >= search.end - 1e-4), 'no tree is half and half');
  assert.ok(far.filter((d) => d <= search.start + 1e-4).length >= 8);
});

test('the farthest model moves no faster than the camera, so no tree pops', () => {
  const search = new NearestPlaces(wood(4000, 600), 12), step = 0.25;
  let before: number | undefined;
  for (let x = -200; x < 200; x += step) {
    search.search(x, 3, 0.3 * x, 12, 80);
    if (before !== undefined) assert.ok(Math.abs(search.radius - before) <= step * Math.hypot(1, 0.3) + 1e-4);
    before = search.radius;
  }
});

/** Turned by `turn` about the vertical, 0.9 rad to each side and 0.5 up and down. */
const facing = (turn: number) => Float32Array.of(Math.sin(turn), 0, Math.cos(turn), 0, 1, 0, Math.cos(0.9), Math.sin(0.9), Math.cos(0.5), Math.sin(0.5));
const ahead = facing(0);

test('most of the models are ahead and reach farther there, and the closest all round stay', () => {
  const places = wood(8000, 800), search = new NearestPlaces(places, 64);
  const round = search.search(0, 2, 0, 64, 150) && search.radius;
  const n = search.search(0, 2, 0, 64, 150, ahead), found = [...search.found.subarray(0, n)];
  const away = (i: number) => Math.hypot(places[3 * i], places[3 * i + 1] - 2, places[3 * i + 2]);
  const inView = (i: number) => {
    const z = places[3 * i + 2];
    return Math.abs(places[3 * i]) < z * Math.tan(0.9) && Math.abs(places[3 * i + 1] - 2) < z * Math.tan(0.5);
  };
  assert.equal(n, 64);
  assert.ok(search.radius > 1.3 * round, `${search.radius} m ahead, ${round} m all round`);
  assert.ok(found.filter(inView).length > 0.5 * n);
  for (let i = 0; i < 8000; i++) {
    if (away(i) < 7 || inView(i) && away(i) < search.radius - 1e-3) assert.ok(found.includes(i), `tree ${i}, ${away(i)} m away`);
  }
});

test('from the air the ground under the picture takes few of the models', () => {
  // 55 m up, looking 14 degrees down: the picture's lower edge meets the ground 64 m ahead, the margin's 40 m, a tree's crown there some 20 m.
  const places = wood(8000, 800), search = new NearestPlaces(places, 64), down = 0.25;
  const sight = Float32Array.of(0, -Math.sin(down), Math.cos(down), 0, Math.cos(down), Math.sin(down), Math.cos(0.98), Math.sin(0.98), Math.cos(0.62), Math.sin(0.62));
  const n = search.search(0, 55, 0, 64, 300, sight), found = [...search.found.subarray(0, n)];
  assert.equal(n, 64);
  assert.ok(found.filter((i) => places[3 * i + 2] > 20).length > 0.95 * n, 'nearly all of them ahead');
});

test('turning the camera moves the hand-over little by little', () => {
  const search = new NearestPlaces(wood(8000, 800), 64), step = 0.01;
  let before: number | undefined;
  for (let turn = 0; turn < 6.28; turn += step) {
    search.search(0, 2, 0, 64, 150, facing(turn));
    if (before !== undefined) assert.ok(Math.abs(search.radius - before) < 4 * step * search.radius);
    before = search.radius;
  }
});

test('the nearest trees are drawn by count, sent to the graphics card only when they change', () => {
  const scene = new Scene(new NullEngine()), kinds = [0, 1].map((k) => {
    const mesh = MeshBuilder.CreateBox(`tree${k}`, {}, scene);
    mesh.material = new StandardMaterial(`leaves${k}`, scene);
    return [mesh];
  });
  const camera = new FreeCamera('camera', Vector3.Zero(), scene);
  let asked = 0;
  const treeAt = (i: number) => {
    asked++;
    return { kind: i % 2, matrix: Matrix.Translation(5 * (i % 20), 0, 5 * Math.floor(i / 20)), looks: [[0, 1, 0, 1], [1, 0, 0, 1]] };
  };
  const trees = nearestTrees(kinds, 8, new StandardMaterial('pictures', scene), 400, treeAt, 150);
  let sent = 0;
  for (const [mesh] of kinds) {
    const send = mesh.thinInstanceBufferUpdated.bind(mesh);
    mesh.thinInstanceBufferUpdated = (kind) => { sent++; send(kind); };
  }
  for (let i = 0; i < 400; i++) trees.add(treeAt(i).matrix);
  trees.build();
  const drawn = () => kinds.reduce((sum, [mesh]) => sum + (mesh.isVisible ? mesh.thinInstanceCount : 0), 0);

  trees.update(new Vector3(21, 2, 21), new Vector3(91, 2, 91), camera);
  assert.equal(drawn(), 8, 'six round the camera and two round the aircraft');
  trees.update(new Vector3(21, 2, 21), new Vector3(21, 2, 21), camera);
  assert.equal(drawn(), 8, 'all of them round the camera, with the aircraft there');
  const sight = sightOf(camera, newSight());
  assert.deepEqual([...sight.subarray(0, 6)], [0, 0, 1, 0, 1, 0]);
  assert.ok(sight[8] < Math.cos(camera.fov / 2) && sight[6] < sight[8], 'wider than the picture, and as wide as it is');
  sent = asked = 0;
  trees.update(new Vector3(21.01, 2, 21), new Vector3(21, 2, 21), camera);
  assert.equal(sent, 0, 'the same trees: nothing to send');
  trees.show(1);
  trees.update(new Vector3(21, 2, 21), new Vector3(21, 2, 21), camera);
  assert.ok(sent > 0, 'another season: other tints');
  assert.equal(asked, 0, 'a tree still near is not made again');

  trees.update(new Vector3(5000, 2, 0), new Vector3(5000, 2, 0), camera);
  assert.equal(drawn(), 0, 'none within reach');
  trees.showAll(false);
  trees.update(new Vector3(21, 2, 21), new Vector3(21, 2, 21), camera);
  assert.equal(drawn(), 0);
  trees.dispose();
  assert.equal(scene.meshes.length, 0);
});
