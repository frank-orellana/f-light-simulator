// The streamed forests' tiles are planted with next to no garbage (treeTile.ts, worldTreeLook.ts). This checks them against
// how they were before (copied below, with a matrix a tree): the same trees to the last number, in the same order.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { forestOf, treeRandom, type SpeciesKinds } from '@f-light/core/trees';
import type { WorldTree } from '@f-light/core/worldTrees';
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : id, context) });
const { Matrix, Quaternion, Vector3 } = await import('@babylonjs/core/Maths/math.vector');
const { byModel, standingTree, TreeTile } = await import('../src/render/treeTile.ts');
const { LOOKS, lookOf } = await import('../src/render/worldTreeLook.ts');

type Spot = readonly [number, number, number];
const OAK = { summer: [0.24, 0.36, 0.13], autumn: [[0.46, 0.27, 0.1], [0.52, 0.2, 0.08], [0.38, 0.3, 0.13]] };
const MAPLE = { summer: [0.27, 0.41, 0.15], autumn: [[0.9, 0.42, 0.08], [0.78, 0.14, 0.07], [0.9, 0.62, 0.12]] };
const BIRCH = { summer: [0.34, 0.47, 0.17], autumn: [[0.88, 0.72, 0.16], [0.8, 0.62, 0.12]] };
const RED_MAPLE = { summer: [0.22, 0.33, 0.13], autumn: [[0.76, 0.1, 0.07], [0.86, 0.26, 0.06], [0.62, 0.09, 0.1]] };
const PINE = { summer: [0.12, 0.25, 0.12], autumn: [[0.12, 0.24, 0.11]] };
const CEDAR = { summer: [0.1, 0.21, 0.13], autumn: [[0.11, 0.2, 0.12]] };
const BROADLEAF = [
  [OAK, OAK, OAK, OAK, OAK, MAPLE, MAPLE, MAPLE, BIRCH, BIRCH],
  [RED_MAPLE, RED_MAPLE, RED_MAPLE, RED_MAPLE, RED_MAPLE, RED_MAPLE, BIRCH],
  [OAK],
];
const packed = (matrices: readonly InstanceType<typeof Matrix>[]) => {
  const all = new Float32Array(16 * matrices.length);
  matrices.forEach((m, i) => m.copyToArray(all, 16 * i));
  return all;
};
function plantedBefore(trees: readonly WorldTree[], seedBase: number, spots: readonly Spot[]) {
  const turn = new Quaternion(), matrices: InstanceType<typeof Matrix>[] = [], byKind: InstanceType<typeof Matrix>[][] = KINDS.map(() => []), summer: number[] = [], autumn: number[] = [];
  trees.forEach((t, i) => {
    const rn = (k: number) => treeRandom(seedBase + i, k);
    const conifer = t.kind % 2 === 1, where = Math.min(2, Math.floor(t.kind / 2)), yaw = rn(1) * Math.PI * 2, lean = rn(2) * 0.08, leanTo = rn(3) * Math.PI * 2;
    const leaves = conifer ? (where === 1 ? CEDAR : PINE) : BROADLEAF[where][Math.floor(rn(4) * BROADLEAF[where].length)];
    const shade = 0.82 + rn(5) * 0.36, late = rn(6) < 0.25 ? 0.5 : 1, turned = leaves.autumn[Math.floor(rn(7) * leaves.autumn.length)];
    const sum = leaves.summer.map((c) => c * shade), aut = turned.map((c, k) => (leaves.summer[k] + (c - leaves.summer[k]) * late) * shade);
    const k = KINDS.indexOf(conifer ? (where === 1 || rn(8) < 0.5 ? 'spruce' : 'tall') : where === 2 ? 'bush' : leaves === BIRCH ? 'tall' : rn(8) < 0.3 ? 'spread' : 'round');
    const h = t.height, wide = h * (0.85 + rn(9) * 0.3);
    Quaternion.RotationYawPitchRollToRef(yaw, lean * Math.cos(leanTo), lean * Math.sin(leanTo), turn);
    const matrix = Matrix.Compose(new Vector3(wide, h, wide * (0.85 + rn(11) * 0.3)), turn, new Vector3(...spots[i]));
    matrices.push(matrix);
    byKind[k].push(matrix);
    summer.push(sum[0], sum[1], sum[2], k);
    autumn.push(aut[0], aut[1], aut[2], k);
  });
  return { matrices: packed(matrices), summer: Float32Array.from(summer), autumn: Float32Array.from(autumn), byKind: byKind.map(packed) };
}

/** The five kinds the old planting knew, whatever the game's trees are now. */
const KINDS = ['round', 'tall', 'spread', 'spruce', 'bush'], BROAD = { spread: 3, round: 7 };
const SPECIES: SpeciesKinds = { oak: BROAD, maple: BROAD, redMaple: BROAD, birch: { tall: 1 }, pine: { spruce: 1, tall: 1 }, cedar: { spruce: 1 }, scrub: { bush: 1 } };
const FOREST = forestOf(KINDS, KINDS.map(() => 1), SPECIES);

/** What differs first, in words: a failed deepEqual of so many numbers takes gigabytes to report. */
function same(now: ArrayLike<number>, then: ArrayLike<number>, what: string) {
  assert.equal(now.length, then.length, `${what}: how many`);
  for (let i = 0; i < then.length; i++) if (now[i] !== then[i]) assert.fail(`${what}: ${i} is ${now[i]}, was ${then[i]}`);
}
const spotsOf = (count: number): Spot[] => Array.from({ length: count }, (_, i) => [900 * Math.sin(i * 1.7), 40 + 30 * Math.sin(i / 50), 900 * Math.cos(i * 2.3)]);

test('a forest stands as before, more trees than a tile has room for at first and every kind of the files', () => {
  for (const [count, seedBase] of [[1, 0], [1024, 31 * 4957 + 97 * 6059], [1025, 7], [5000, 31 * 2621 + 97 * 6332]]) {
    const trees = Array.from({ length: count }, (_, i): WorldTree => ({ u: 0, v: 0, height: 3 + (i * 7 % 220) / 10, kind: i % 6 })), spots = spotsOf(count);
    const tile = TreeTile.take(LOOKS.length), tree = standingTree(LOOKS.length);
    trees.forEach((t, i) => { lookOf(t, seedBase + i, FOREST, tree); tile.add(tree, ...spots[i]); });
    const now = tile.done(), then = plantedBefore(trees, seedBase, spots), models = byModel(now, KINDS.length).map((list) => list.matrices);
    same(now.matrices, then.matrices, `${count} trees, places`);
    same(now.tints[LOOKS.indexOf('summer')], then.summer, `${count} trees, summer`);
    same(now.tints[LOOKS.indexOf('autumn')], then.autumn, `${count} trees, autumn`);
    assert.equal(models.length, then.byKind.length);
    then.byKind.forEach((list, k) => { same(models[k], list, `${count} trees, ${KINDS[k]}`); });
  }
});

test('any models will do: as many as there are, any size, any number of looks', () => {
  for (const [models, looks] of [[1, 1], [3, 4], [40, 2]]) {
    const tile = TreeTile.take(looks), tree = standingTree(looks), spots = spotsOf(1500), then: InstanceType<typeof Matrix>[][] = Array.from({ length: models }, () => []);
    // The last model has no tree here, unless it is the only one.
    spots.forEach((spot, i) => {
      Object.assign(tree, { model: i % Math.max(1, models - 1), yaw: i, pitch: i / 1e4, roll: -i / 1e4, wide: 0.01 * i, tall: 30, deep: 1 });
      tree.tints.forEach((tint, look) => { tint[0] = look; tint[1] = i; tint[2] = 0.5; });
      tile.add(tree, ...spot);
      then[tree.model].push(Matrix.Compose(new Vector3(0.01 * i, 30, 1), Quaternion.RotationYawPitchRoll(i, i / 1e4, -i / 1e4), new Vector3(...spot)));
    });
    const planted = tile.done(), lists = byModel(planted, models).map((list) => list.matrices);
    assert.equal(planted.tints.length, looks);
    planted.tints.forEach((tint, look) => { same(tint, spots.flatMap((_, i) => [look, i, 0.5, i % Math.max(1, models - 1)]), `look ${look} of ${looks}`); });
    then.forEach((list, model) => { same(lists[model], packed(list), `model ${model} of ${models}`); });
  }
});

test('a tile keeps its trees when the next is planted with the same lists, and two under way at once are apart', () => {
  const plant = (tile: InstanceType<typeof TreeTile>, from: number, to: number, high: number) => {
    const tree = standingTree(1);
    for (let i = from; i < to; i++) { tree.model = i % 2; tree.tall = high; tile.add(tree, i, high, 0); }
  };
  const heights = ({ matrices, count }: ReturnType<InstanceType<typeof TreeTile>['done']>) => new Set(Array.from({ length: count }, (_, i) => matrices[16 * i + 5]));
  const [one, two] = [TreeTile.take(1), TreeTile.take(1)];
  assert.ok(one !== two);
  plant(one, 0, 10, 5); plant(two, 0, 10, 7); plant(one, 10, 2000, 5); plant(two, 10, 20, 7);
  const first = one.done(), second = two.done(), models = byModel(first, 2), was = structuredClone([first, models]);
  const again = TreeTile.take(1);
  assert.ok(again === one || again === two, 'one of them, used again');
  plant(again, 0, 3000, 11);
  assert.deepEqual([heights(first), heights(second), heights(again.done())], [new Set([5]), new Set([7]), new Set([11])]);
  assert.deepEqual([first.count, second.count], [2000, 20]);
  same(first.matrices, (was[0] as typeof first).matrices, 'the first tile');
  models.forEach(({ matrices }, k) => { same(matrices, (was[1] as typeof models)[k].matrices, `its model ${k}`); });
  // @ts-expect-error The type check fails if these can be written to.
  const write = () => { first.matrices[0] = 0; };
  assert.equal(typeof write, 'function'); // never called: only its types matter
});

test('each model\'s trees say where every cell\'s end, those of a cell with none of it too', () => {
  const tile = TreeTile.take(1), tree = standingTree(1);
  for (const model of [0, 1, 1, 1, 0]) { tree.model = model; tile.add(tree, 0, 0, 0); }
  assert.deepEqual(byModel(tile.done(), 3, [1, 4]).map(({ ends }) => ends), [[1, 1, 2], [0, 3, 3], [0, 0, 0]]);
});
