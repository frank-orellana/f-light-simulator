// The few nearest trees are models: how many must not depend on the wood, and moving must not make them pop.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
import { Scene } from '@babylonjs/core/scene.js';

// The game's own imports leave Babylon's .js out, which Vite adds and Node does not.
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/\w+$/.test(id) ? `${id}.ts` : id, context) });
const { NearestPlaces, nearestTrees } = await import('../src/render/nearestTrees.ts');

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

test('the nearest trees are drawn by count, sent to the graphics card only when they change', () => {
  const scene = new Scene(new NullEngine()), kinds = [0, 1].map((k) => {
    const mesh = MeshBuilder.CreateBox(`tree${k}`, {}, scene);
    mesh.material = new StandardMaterial(`leaves${k}`, scene);
    return [mesh];
  });
  let asked = 0;
  const treeAt = (i: number) => {
    asked++;
    return { kind: i % 2, matrix: Matrix.Translation(5 * (i % 20), 0, 5 * Math.floor(i / 20)), looks: [[0, 1, 0, 1], [1, 0, 0, 1]] };
  };
  const trees = nearestTrees(kinds, 8, new StandardMaterial('pictures', scene), 400, treeAt);
  let sent = 0;
  for (const [mesh] of kinds) {
    const send = mesh.thinInstanceBufferUpdated.bind(mesh);
    mesh.thinInstanceBufferUpdated = (kind) => { sent++; send(kind); };
  }
  for (let i = 0; i < 400; i++) trees.add(treeAt(i).matrix);
  trees.build();
  const drawn = () => kinds.reduce((sum, [mesh]) => sum + (mesh.isVisible ? mesh.thinInstanceCount : 0), 0);

  trees.update(new Vector3(21, 2, 21), new Vector3(71, 2, 71));
  assert.equal(drawn(), 8, 'six round the camera and two round the aircraft');
  trees.update(new Vector3(21, 2, 21), new Vector3(21, 2, 21));
  assert.equal(drawn(), 6, 'a tree near both is drawn once');
  sent = asked = 0;
  trees.update(new Vector3(21.01, 2, 21), new Vector3(21, 2, 21));
  assert.equal(sent, 0, 'the same trees: nothing to send');
  trees.show(1);
  trees.update(new Vector3(21, 2, 21), new Vector3(21, 2, 21));
  assert.ok(sent > 0, 'another season: other tints');
  assert.equal(asked, 0, 'a tree still near is not made again');

  trees.update(new Vector3(5000, 2, 0), new Vector3(5000, 2, 0));
  assert.equal(drawn(), 0, 'none within reach');
  trees.showAll(false);
  trees.update(new Vector3(21, 2, 21), new Vector3(21, 2, 21));
  assert.equal(drawn(), 0);
  trees.dispose();
  assert.equal(scene.meshes.length, 0);
});
