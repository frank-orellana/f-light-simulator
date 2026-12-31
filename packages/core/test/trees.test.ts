import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type FileTree } from '../src/map.ts';
import { forestOf, impostorGrid, TREE_KINDS, treeGrid, treeLook, treeRandom, treeShape, treeSolids, type SpeciesKinds } from '../src/trees.ts';
import { touch } from '../src/world.ts';

/** A tree of this kind, 15 m tall at the origin, after others far away that fill the list up to it. */
function tree(kind: string) {
  const trees: FileTree[] = [];
  for (let i = 0; i < 500; i++) {
    for (const code of [0, 1, 4]) {
      const one = { x: 0, z: 0, height: 15, kind: code };
      if (TREE_KINDS[treeShape(i, one).kind] === kind) return { shape: treeShape(i, one), trees: [...trees, one] };
    }
    trees.push({ x: 1000, z: 1000, height: 5, kind: 0 });
  }
  throw new Error(`no ${kind}`);
}
const solidIn = (kind: string) => {
  const inTree = treeGrid(tree(kind).trees, () => 0), out = touch();
  return { out, at: (x: number, y: number, z: number) => inTree([x, y, z], out) };
};
/** The share of a circle round the trunk, r m out at height y, that is solid. */
function ring(kind: string, r: number, y: number) {
  const { at } = solidIn(kind);
  return Array.from({ length: 72 }, (_, k) => at(Math.cos(k * Math.PI / 36) * r, y, Math.sin(k * Math.PI / 36) * r)).filter(Boolean).length / 72;
}

test('every kind of tree has a solid trunk, and nothing solid above its top or beyond its leaves', () => {
  for (const kind of TREE_KINDS) {
    const { at, out } = solidIn(kind);
    assert.ok(at(0, 0.2, 0), kind);
    assert.equal(out.surface, 'tree');
    assert.ok(Math.abs(Math.hypot(...out.normal) - 1) < 1e-6 && out.depth > 0, kind);
    for (const y of [16.5, 20]) assert.ok(!at(0, y, 0), `${kind} at ${y} m`);
    for (let y = 1; y < 15; y++) assert.equal(ring(kind, 13, y), 0, `${kind}: 13 m out, ${y} m up`);
  }
});

test('a spruce narrows to its tip: beside the tip is air, its low branches are not', () => {
  assert.equal(ring('spruce', 2.9, 13.5), 0);
  assert.ok([2.5, 3, 3.5].some((r) => ring('spruce', r, 3) > 0.1));
});

test('under a spreading crown is air, and the crown is solid far out', () => {
  assert.equal(ring('spread', 2.8, 4.8), 0);
  assert.ok(ring('spread', 5, 11) > 0.5);
});

test('a leaf cluster is solid where it is drawn: turned, tilted and scaled with its tree', () => {
  // Rotated here step by step (roll, pitch, then yaw), as Babylon's RotationYawPitchRoll does.
  for (const kind of TREE_KINDS) {
    const { shape: { yaw, pitch, roll, size } } = tree(kind), { at } = solidIn(kind);
    for (const [cx, cy, cz] of treeSolids(kind).leaves) {
      let x = cx * size[0], y = cy * size[1], z = cz * size[2];
      [x, y] = [x * Math.cos(roll) - y * Math.sin(roll), x * Math.sin(roll) + y * Math.cos(roll)];
      [y, z] = [y * Math.cos(pitch) - z * Math.sin(pitch), y * Math.sin(pitch) + z * Math.cos(pitch)];
      [x, z] = [x * Math.cos(yaw) + z * Math.sin(yaw), z * Math.cos(yaw) - x * Math.sin(yaw)];
      if (y > 0) assert.ok(at(x, y, z), kind); // not those in the ground
    }
  }
});

test('the way out of a tree leads out of the part that was hit', () => {
  const { at, out } = solidIn('spruce');
  assert.ok(at(0.1, 0.5, 0.05));
  assert.ok(Math.abs(out.normal[1]) < 0.2, 'sideways from the trunk');
  const { normal: [x, y, z], depth } = out, far = depth + 0.01;
  assert.ok(!at(0.1 + x * far, 0.5 + y * far, 0.05 + z * far));
});

test("a file's tree looks the same wherever it is in the list: its seed, not its place, decides", () => {
  const oak = { x: 10, z: 20, height: 14, kind: 0, seed: 42 };
  const alone = treeShape(0, oak);
  for (const index of [1, 17, 5000]) assert.deepEqual(treeShape(index, oak), alone);
  // Another seed, another look; a tree with no seed (the map's own) still goes by its place.
  assert.notDeepEqual(treeShape(0, { ...oak, seed: 43 }), alone);
  const own = { x: 10, z: 20, height: 14, kind: 0 };
  assert.equal(treeLook(9, own), 9);
  assert.deepEqual(treeShape(9, own), treeShape(9, { ...own, seed: 9 }));
});

test("the solid trees follow the seed too: a tree moved in the list stays as solid where it was", () => {
  const far = { x: 1000, z: 1000, height: 5, kind: 0, seed: 1 };
  const tree = { x: 0, z: 0, height: 15, kind: 4, seed: 200 };
  const first = treeGrid([tree], () => 0), later = treeGrid([far, far, far, tree], () => 0);
  for (let y = 0.5; y < 15; y += 0.5) {
    for (const r of [0, 0.5, 1, 2, 3, 4]) {
      const a = first([r, y, 0], touch()), b = later([r, y, 0], touch());
      assert.equal(a, b, `${r} m out, ${y} m up`);
    }
  }
});

test('a place without end, or that is no number, is in no tree and does not hang', () => {
  const { at } = solidIn(TREE_KINDS[0]);
  for (const far of [Infinity, -Infinity, NaN, 1e300, -1e18]) {
    for (const [x, z] of [[far, 0], [0, far], [far, far]]) assert.equal(at(x, 1, z), false, `${x}, ${z}`);
  }
  assert.ok(at(0, 0.2, 0));
});

test('a forest may have any kinds: each species is drawn as those it names, as often as it says', () => {
  const species: SpeciesKinds = { oak: { b: 1 }, maple: { b: 1 }, redMaple: { b: 1 }, birch: { b: 1 }, pine: { a: 1, c: 3 }, cedar: { a: 1 }, scrub: { b: 1 } };
  const forest = forestOf(['a', 'b', 'c'], [1, 1, 2], species);
  assert.deepEqual([0, 0.24, 0.26, 0.999, 1].map((roll) => forest.kindOf('pine', roll)), [0, 0, 2, 2, 2]);
  const pines = Array.from({ length: 400 }, (_, i) => treeShape(i, { x: 0, z: 0, height: 10, kind: 1 }, forest));
  const tall = pines.filter((p) => p.kind === 2);
  assert.ok(Math.abs(tall.length / 400 - 0.75) < 0.1);
  assert.ok(tall.every((p) => p.size[1] === 5) && pines.every((p) => p.species === 'pine'));
  assert.throws(() => forestOf(['a'], [1], species), /none of a/);
  assert.throws(() => forestOf(['a', 'b', 'c'], [1, 1, 2], { ...species, cedar: undefined } as unknown as SpeciesKinds), /draw cedar as/);
  assert.throws(() => forestOf(['a', 'b', 'c'], [1, 1, 2], { ...species, scrub: {} }), /draw scrub as/);
});

test("the streamed forests' trees, numbered in the millions, keep the looks that the plain sum gives", () => {
  const plain = (index: number, k: number) => { const v = Math.sin((index + k * 0.137) * 12.9898) * 43758.5453; return v - Math.floor(v); };
  let worst = 0;
  for (let i = 0; i < 300_000; i++) {
    const index = i % 3 ? i * 12 : i, k = i % 12, is = treeRandom(index, k), was = plain(index, k);
    worst = Math.max(worst, Math.abs(is - was));
    // What is chosen by it, one of up to ten: which species, which model, which autumn colour.
    for (const choices of [10, 7, 4, 3, 2]) assert.equal(Math.floor(is * choices), Math.floor(was * choices), `${index}, ${k}`);
  }
  assert.ok(worst < 1e-10, `${worst}`);
});

test('impostorGrid lays out any number of kinds in a compact GPU-packable 2D grid', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 16].map(impostorGrid), [
    [1, 1], [2, 1], [2, 2], [2, 2], [3, 2], [3, 2], [4, 2], [4, 2], [5, 2], [5, 2], [4, 4], [4, 4],
  ]);
  for (let kinds = 1; kinds <= 25; kinds++) {
    const [cols, rows] = impostorGrid(kinds);
    assert.ok(cols >= rows && cols * rows >= kinds, `${kinds}: ${cols}x${rows}`);
    if (kinds <= 16) assert.ok(cols * 768 <= 4096 && rows * 768 <= 4096, `${kinds}: ${cols * 768}x${rows * 768}`);
  }
});
