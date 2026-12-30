import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dropSmallPatches, plantTreeRecords, type TreeGround } from '../src/place/features.ts';
import { decodeTrees } from '@f-light/core/treeFile';
import { encodeTreeFile, TREE_SPECIES } from '../src/place/simCore.ts';

/** Forest everywhere (class 1), nothing treeless, no buildings. */
const woods: TreeGround = {
  forest: { 1: { place: 0, conifers: 0.5, density: 1, height: [10, 20] } },
  treeless: () => false,
  classAt: () => 1,
  onBuilding: () => false,
};

test('plantTreeRecords: the trees fill the square round its centre, and none grow outside it', () => {
  const pilot: [number, number] = [-40, 1150]; // Lake Tahoe's start: 1.15 km north of its reference point
  const trees = plantTreeRecords(woods, 1000, pilot);
  assert.ok(trees.length > 40000, `${trees.length} trees`);
  for (const t of trees) {
    assert.ok(Math.abs(t.x - pilot[0]) <= 1009 && Math.abs(t.z - pilot[1]) <= 1009, `${t.x}, ${t.z}`);
  }
  // Round the pilot there are trees; round the origin's square's far side (1 km south), none.
  assert.ok(trees.some((t) => Math.hypot(t.x - pilot[0], t.z - pilot[1]) < 30));
  assert.ok(!trees.some((t) => t.z < -100));
});

test('plantTreeRecords: no centre is the origin, as before; the same square gives the same trees', () => {
  const atOrigin = plantTreeRecords(woods, 200);
  assert.deepEqual(plantTreeRecords(woods, 200, [0, 0]), atOrigin);
  assert.deepEqual(plantTreeRecords(woods, 200), atOrigin);
  // Moved with its centre, every tree moves with it.
  const moved = plantTreeRecords(woods, 200, [500, -300]);
  assert.equal(moved.length, atOrigin.length);
  moved.forEach((t, i) => {
    assert.ok(Math.abs(t.x - atOrigin[i].x - 500) < 1e-9 && Math.abs(t.z - atOrigin[i].z + 300) < 1e-9);
    assert.equal(t.seed, atOrigin[i].seed);
  });
});

test('plantTreeRecords: reaching farther adds trees and moves none, less far leaves some out', () => {
  const pilot: [number, number] = [-40, 1150];
  const near = plantTreeRecords(woods, 1000, pilot), far = plantTreeRecords(woods, 1500, pilot), farther = plantTreeRecords(woods, 2000, pilot);
  assert.deepEqual(far.slice(0, near.length), near);
  assert.deepEqual(plantTreeRecords(woods, 600, pilot), near.filter((t) => Math.abs(t.x - pilot[0]) <= 609 && Math.abs(t.z - pilot[1]) <= 609));
  const at = (t: { x: number; z: number }) => `${t.x},${t.z}`;
  const all = new Set(farther.map(at));
  assert.equal(all.size, farther.length);
  assert.ok(far.every((t) => all.has(at(t))));
  assert.ok(Math.abs(far.length / near.length - 1.5 ** 2) < 0.05, `${far.length} of ${near.length}`);
});

test('plantTreeRecords: treeless ground and buildings keep their trees out', () => {
  const trees = plantTreeRecords({ ...woods, treeless: (x) => x < 0, onBuilding: (_x, z) => z < 0 }, 200);
  assert.ok(trees.length > 0 && trees.every((t) => t.x >= 0 && t.z >= 0));
});

test('a tree file counted from the pilot holds trees farther than its offsets reach from the origin', () => {
  const pilot: [number, number] = [0, 2500];
  const trees = plantTreeRecords(woods, 1000, pilot);
  assert.throws(() => encodeTreeFile({ origin: { x: 0, z: 0 }, tileSize: 125, species: [...TREE_SPECIES], trees }));
  const file = encodeTreeFile({ origin: { x: pilot[0], z: pilot[1] }, tileSize: 125, species: [...TREE_SPECIES], trees });
  const back = decodeTrees(file);
  assert.equal(back.length, trees.length);
  const far = back.reduce((m, t) => Math.max(m, t.z), 0);
  assert.ok(far > 3400 && far < 3510, `${far}`);
});

test('dropSmallPatches: small patches by the runway go, large ones and those elsewhere stay', () => {
  // The runway is the two left columns. A small patch touching it, a small one away, a large one touching it.
  const rows = ['##....', '......', '....##', '......', '######', '######'];
  const wet = Uint8Array.from(rows.join(''), (c) => Number(c === '#'));
  dropSmallPatches(wet, 6, 4, (i) => i < 2);
  const left = rows.map((_, j) => [...wet.slice(j * 6, j * 6 + 6)].map((w) => (w ? '#' : '.')).join(''));
  assert.deepEqual(left, ['......', '......', '....##', '......', '######', '######']);
});
