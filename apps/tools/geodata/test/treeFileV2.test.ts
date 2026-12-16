import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeTreeFile, isTreeFileV2, treesInTile } from '../../../../packages/core/src/treeFile.ts';
import { treeFileFromQuads, TREE_V2_FORMAT, TREE_V2_SPECIES, TREE_V2_TILE } from '../src/place/treeFileV2.ts';

// v1 quads: x, z, height (dm), kind = shape + 2 x place.
const QUADS = [
  125, -40, 180, 0, // 12.5, -4.0: broadleaf, 18 m
  -1300, 2600, 220, 3, // -130, 260: swamp conifer
  1260, 10, 95, 4, // 126, 1: scrub broadleaf, in the tile east of the first
  50, 50, 300, 1, // 5, 5: conifer, same tile as the first
];
const SEEDS = [7, 200, 0, 255];

test('treeFileFromQuads: every v1 tree comes back from v2 with its place, height, species and seed', () => {
  const bytes = treeFileFromQuads(QUADS, SEEDS);
  assert.equal(isTreeFileV2(bytes), true);
  const file = decodeTreeFile(bytes);
  assert.deepEqual(file.origin, { x: 0, z: 0 });
  assert.equal(file.tileSize, TREE_V2_TILE);
  assert.deepEqual(file.species, [...TREE_V2_SPECIES]);
  assert.equal(file.trees.length, 4);
  const key = (t: { x: number; z: number }) => `${t.x},${t.z}`;
  const byPlace = new Map(file.trees.map((t) => [key(t), t]));
  for (let i = 0; i < 4; i++) {
    const t = byPlace.get(key({ x: QUADS[i * 4] / 10, z: QUADS[i * 4 + 1] / 10 }));
    assert.ok(t, `tree ${i}`);
    assert.equal(t.height, QUADS[i * 4 + 2] / 10);
    assert.equal(t.species, QUADS[i * 4 + 3]);
    assert.equal(t.seed, SEEDS[i]);
  }
});

test('treeFileFromQuads: species keep v1\'s meaning by name (shape + 2 x place)', () => {
  assert.equal(TREE_V2_SPECIES[0 + 2 * 0], 'broadleaf');
  assert.equal(TREE_V2_SPECIES[1 + 2 * 0], 'conifer');
  assert.equal(TREE_V2_SPECIES[1 + 2 * 1], 'swamp conifer');
  assert.equal(TREE_V2_SPECIES[0 + 2 * 2], 'scrub broadleaf');
  assert.equal(TREE_V2_FORMAT, 'FLTE');
});

test('treeFileFromQuads: trees are grouped by 125 m tile, so one tile can be read alone', () => {
  const file = decodeTreeFile(treeFileFromQuads(QUADS, SEEDS));
  assert.equal(file.tiles.length, 4);
  assert.deepEqual(treesInTile(file, 0, -1).map((t) => t.seed), [7]);
  assert.deepEqual(treesInTile(file, 0, 0).map((t) => t.seed), [255]);
  assert.deepEqual(treesInTile(file, 1, 0).map((t) => t.seed), [0]);
  assert.deepEqual(treesInTile(file, -2, 2).map((t) => t.seed), [200]);
  assert.deepEqual(treesInTile(file, 5, 5), []);
});

test('treeFileFromQuads: an empty place gives a valid file with no trees', () => {
  const file = decodeTreeFile(treeFileFromQuads([], []));
  assert.equal(file.trees.length, 0);
  assert.equal(file.tiles.length, 0);
});

test('treeFileFromQuads: refuses broken input', () => {
  assert.throws(() => treeFileFromQuads([1, 2, 3], []), /whole quads/);
  assert.throws(() => treeFileFromQuads(QUADS, [1, 2]), /seeds/);
  assert.throws(() => treeFileFromQuads([0, 0, 100, 6], [0]), /kind 6/);
  assert.throws(() => treeFileFromQuads([0, 0, 100, 0], [256]), /seed/);
});

test('treeFileFromQuads: a 2.5 km reach still fits v2\'s Int16 decimetres', () => {
  assert.doesNotThrow(() => treeFileFromQuads([25000, -25000, 100, 1], [1]));
  assert.throws(() => treeFileFromQuads([33000, 0, 100, 1], [1]), /too far/);
});
