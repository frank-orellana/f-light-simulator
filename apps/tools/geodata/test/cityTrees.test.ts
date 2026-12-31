import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CITY_TREES, joinTrees, listedBlocker, listedTrees, treeHeight, treeKind, type TreeList } from '../src/place/cityTrees.ts';
import { DEFAULT_SOURCES } from '../src/defaultSources.ts';
import { tileBounds, tileOf, TREE_SPECIES } from '../src/place/simCore.ts';

const nowhere = () => false;
const at = ([x, z]: [number, number]) => [x, z] as const;
const tree = (x: number, z: number, more = {}) => ({ x, z, height: 10, kind: 0, seed: 1, around: 8, ...more });

test('city trees: a species becomes one of ours; a pit or a stump is no tree', () => {
  const name = (s: string) => { const kind = treeKind(s); return kind === undefined ? undefined : TREE_SPECIES[kind]; };
  assert.equal(name('Quercus palustris Oak, Pin'), 'broadleaf');
  assert.equal(name('Pinus radiata :: Monterey Pine'), 'conifer');
  assert.equal(name('Acer rubrum "Maple, Red"'), 'swamp broadleaf');
  assert.equal(name('Taxodium distichum'), 'swamp conifer');
  assert.equal(name(' Empty Pit/Planting Site'), undefined);
  assert.equal(name('Planting site (plant) :: Planting Site (plant)'), undefined);
});

test('city trees: height by the trunk, and by a scan that fits it', () => {
  const oak = (trunk: number, scanned?: number) => treeHeight({ species: 'Quercus rubra', trunk, scanned });
  for (const [trunk, height] of [[20, 7.4], [48, 14.2], [100, 22.7]]) assert.ok(Math.abs(oak(trunk) - height) < 1.5, `${trunk} cm: ${oak(trunk)}`);
  assert.ok(treeHeight({ species: 'Prunus serrulata', trunk: 60 }) <= 8);
  assert.ok(treeHeight({ species: 'Phoenix canariensis :: Canary Island Date Palm', trunk: 90 }) <= 8);
  assert.equal(oak(254), oak(0)); // 100 inches: a slip of the pen
  assert.equal(oak(48, 16), 16);
  assert.ok(oak(5, 17) < 6); // a sapling under its neighbour's crown
  assert.equal(oak(0, 17), 17);
  assert.ok(oak(0) > 4 && oak(0) < 8);
});

test('city trees: the list wins where it knows, made-up trees stay elsewhere', () => {
  const made: [number, number][] = [[3, 0], [20, 0], [60, 0]];
  assert.deepEqual(joinTrees(made, at, [tree(0, 0)], 16, nowhere).made, [[20, 0], [60, 0]]);
  assert.deepEqual(joinTrees(made, at, [tree(0, 0, { around: 25 })], 16, nowhere).made, [[60, 0]]);
  // One that has no room itself still says that no other stands there.
  const none = joinTrees(made, at, [tree(0, 0)], 16, () => true);
  assert.deepEqual([none.made.length, none.listed.length], [2, 0]);
});

test('city trees: a blocked tree steps aside, or goes', () => {
  const road = (half: number) => (x: number) => Math.abs(x) < half;
  const [aside] = joinTrees([], at, [tree(2, 0)], 16, road(3)).listed;
  assert.ok(aside && Math.abs(aside.x) >= 3 && Math.hypot(aside.x - 2, aside.z) <= 3);
  assert.equal(joinTrees([], at, [tree(0, 0)], 16, road(5)).listed.length, 0);
});

test('city trees: one crown is one tree, and woods are as dense as ours', () => {
  const aerial = { aerial: true, around: 30 };
  const one = joinTrees([], at, [tree(0, 0, { ...aerial, height: 8 }), tree(4, 0, { ...aerial, height: 20 }), tree(3, 0)], 16, nowhere).listed;
  assert.deepEqual(one.map((t) => t.x), [3]); // the one that was visited
  const wood = Array.from({ length: 10_000 }, (_, i) => tree(i % 100 * 3, Math.floor(i / 100) * 3, { ...aerial, wood: true, height: 10 + i * 7919 % 13 }));
  for (const spacing of [9, 16]) {
    const grid = (300 / spacing) ** 2, n = joinTrees([], at, wood, spacing, nowhere).listed.length;
    assert.ok(n > 0.6 * grid && n < 1.1 * grid, `${spacing} m: ${n} of ${Math.round(grid)}`);
  }
});

test('city trees: a street keeps them off as wide as it is drawn', () => {
  const blocked = listedBlocker({ extent: 4096, buildings: [], green: [], water: [], roads: [{ line: [[100, 0], [100, 4096]], half: 20, paved: 14, drawn: 9 }] });
  assert.equal(blocked(108, 50), true);
  assert.equal(blocked(111, 50), false);
});

test('city trees: read for the tiles in a list, with the source to credit', async () => {
  const tile = tileOf(42.355, -71.065, 14), b = tileBounds(tile);
  const list: TreeList = { source: 'x', south: 42, north: 43, west: -72, east: -71, read: async () => [
    { lat: 42.355, lon: -71.065, species: 'Quercus', trunk: 30, around: 8 }, { lat: 42.355, lon: -71.065, species: 'Stump', trunk: 0, around: 8 }] };
  const local = (lat: number, lon: number) => [lon - b.west, lat - b.south] as const;
  const { trees, sources } = await listedTrees([tile], local, [list]);
  assert.deepEqual([trees.length, sources], [1, ['x']]);
  assert.ok(trees[0].seed >= 0 && trees[0].seed <= 255);
  assert.deepEqual((await listedTrees([tileOf(47.4, 8.5, 14)], local, [list])).trees, []);
});

test('city trees: each list has its row, whose terms let the game ship it', () => {
  for (const { source } of CITY_TREES) {
    const row = DEFAULT_SOURCES.find((s) => s.id === source);
    assert.ok(row, source);
    assert.equal(row.commercial_redistribution, 'yes');
  }
});
