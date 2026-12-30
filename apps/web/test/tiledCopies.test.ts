// A map's trees are kept once, whatever the number of tiles they are in: each tile's mesh still has its own trees, whole, in the order they came.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder.js';
import { Scene } from '@babylonjs/core/scene.js';

// The game's own imports leave Babylon's .js out, which Vite adds and Node does not.
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/\w+$/.test(id) ? `${id}.ts` : id, context) });
const { closeUp, Copies, tiled } = await import('../src/render/tiles.ts');

const SIDE = 250, LOOKS = 3;
const scene = new Scene(new NullEngine());
const model = (name: string) => { const m = MeshBuilder.CreateBox(name, {}, scene); m.material = new StandardMaterial(name, scene); return m; };
/** What a mesh's copies are drawn from. */
const drawn = (mesh: Mesh) => {
  const { _thinInstanceDataStorage: at, _userThinInstanceBuffersStorage: own } = mesh as unknown as { _thinInstanceDataStorage: { matrixData: Float32Array }; _userThinInstanceBuffersStorage: { data: { tint: Float32Array } } };
  return { matrices: [...at.matrixData], tints: [...own.data.tint] };
};

const trees = Array.from({ length: 3000 }, (_, i) => {
  const x = Math.sin(i * 7.3) * 1100, z = Math.cos(i * 3.1) * 1100;
  return {
    x, z, kind: i % 3, matrix: Matrix.Compose(new Vector3(3 + i % 5, 9, 4), Quaternion.RotationYawPitchRoll(i, 0.04, 0.02), new Vector3(x, i % 40, z)),
    looks: Array.from({ length: LOOKS }, (_, look) => [i / 3000, look / 3, 0.3, i % 3]),
  };
});
const copies = new Copies(trees.length, LOOKS);
trees.forEach((t, i) => { copies.set(i, t.matrix, t.looks); });
/** What each tile should hold, worked out plainly, by its name. */
function expected(name: string, look: number, side: number, own: typeof trees) {
  const tiles = new Map<string, { matrices: number[]; tints: number[] }>();
  for (const t of own) {
    const key = `${name}@${Math.floor(t.x / side)},${Math.floor(t.z / side)}`;
    if (!tiles.has(key)) tiles.set(key, { matrices: [], tints: [] });
    tiles.get(key)!.matrices.push(...t.matrix.m);
    tiles.get(key)!.tints.push(...t.looks[look].map(Math.fround));
  }
  return [...tiles];
}

test('two sizes of tiles share the copies, and each shows its own in every look', () => {
  for (const [name, side] of [['near', SIDE], ['far', 2 * SIDE]] as const) {
    const set = tiled(model(name), 900, side, copies, 'tint'), steps = set.steps();
    trees.forEach((t, i) => { set.add(t.x, t.z, i); });
    let step = steps.next(), made = 0;
    for (; !step.done; step = steps.next()) made++;
    const { meshes, show } = step.value;
    assert.ok(made === meshes.length && made > 10);
    for (const look of [0, 2, 1, 0]) {
      show(look);
      assert.deepEqual(meshes.map((m) => [m.name, drawn(m)]), expected(name, look, side, trees));
    }
  }
});

test('close-up tiles made after the season changed, or left and come back to, hold the same copies', () => {
  const tiles = closeUp([[model('a')], [model('b'), model('leaves')], [model('c')]], 5000, SIDE, copies, 'tint');
  trees.forEach((t, i) => { tiles.add(t.x, t.z, t.kind, i); });
  const check = (made: Mesh[], look: number) => {
    const want = new Map([['a', 0], ['b', 1], ['leaves', 1], ['c', 2]].flatMap(([name, kind]) => expected(name as string, look, SIDE, trees.filter((t) => t.kind === kind))));
    assert.equal(made.length, want.size);
    for (const mesh of made) assert.deepEqual(drawn(mesh), want.get(mesh.name));
  };
  tiles.show(2);
  const { made } = tiles.move([{ x: 0, z: 0 }]);
  check(made, 2);
  tiles.show(1);
  check(made, 1);
  assert.equal(tiles.move([{ x: 90000, z: 0 }]).gone.length, made.length);
  tiles.show(0);
  check(tiles.move([{ x: 0, z: 0 }]).made, 0);
  tiles.dispose();
});
