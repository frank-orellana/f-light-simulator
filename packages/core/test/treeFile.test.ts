import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeTreeFile, decodeTrees, encodeTreeFile, TREE_FILE_VERSION, TREE_SPECIES, treesInTile, treeTileAt, type TreeFileInput, type TreeRecord,
} from '../src/treeFile.ts';

const SPECIES = ['oak', 'pine', 'redMaple'];
function forest(count: number): TreeFileInput {
  let seed = 3;
  const r = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  const trees: TreeRecord[] = [];
  for (let i = 0; i < count; i++) {
    trees.push({
      x: 120 + (r() - 0.5) * 2000, z: -40 + (r() - 0.5) * 2000, height: 3 + r() * 25,
      species: Math.floor(r() * SPECIES.length), seed: Math.floor(r() * 256),
    });
  }
  return { origin: { x: 120, z: -40 }, tileSize: 256, species: SPECIES, trees };
}

test('tree file: a header with the version, origin, tile size and species, and 8 bytes a tree', () => {
  const input = forest(500);
  const bytes = encodeTreeFile(input);
  assert.equal(String.fromCharCode(...bytes.subarray(0, 4)), 'FLTE');
  const file = decodeTreeFile(bytes);
  assert.equal(TREE_FILE_VERSION, 1);
  assert.deepEqual(file.origin, input.origin);
  assert.equal(file.tileSize, 256);
  assert.deepEqual(file.species, SPECIES);
  assert.equal(file.trees.length, 500);
  const header = 36 + Math.ceil(SPECIES.reduce((n, s) => n + 1 + s.length, 0) / 4) * 4;
  assert.equal(bytes.byteLength, header + file.tiles.length * 12 + 500 * 8);
});

test('tree file: every tree comes back, to the decimetre, with its species and seed', () => {
  const input = forest(800);
  const file = decodeTreeFile(encodeTreeFile(input));
  const key = (t: TreeRecord) => `${Math.round(t.x * 10)},${Math.round(t.z * 10)},${t.species},${t.seed}`;
  const back = new Map(file.trees.map((t) => [key(t), t]));
  for (const t of input.trees) {
    const r = { ...t, x: Math.round(t.x * 10) / 10, z: Math.round(t.z * 10) / 10 };
    const got = back.get(key(r));
    assert.ok(got, `tree at ${t.x}, ${t.z}`);
    assert.ok(Math.abs(got.x - t.x) <= 0.05 + 1e-9 && Math.abs(got.z - t.z) <= 0.05 + 1e-9);
    assert.ok(Math.abs(got.height - t.height) <= 0.05 + 1e-9);
  }
});

test('tree file: trees sorted by tile with an index; each tile holds exactly its own trees', () => {
  const file = decodeTreeFile(encodeTreeFile(forest(1000)));
  let next = 0;
  for (let i = 0; i < file.tiles.length; i++) {
    const tile = file.tiles[i];
    assert.equal(tile.first, next, 'tiles follow on');
    next += tile.count;
    if (i > 0) {
      const prev = file.tiles[i - 1];
      assert.ok(prev.iz < tile.iz || (prev.iz === tile.iz && prev.ix < tile.ix), 'sorted by iz then ix');
    }
    for (const t of treesInTile(file, tile.ix, tile.iz)) assert.deepEqual(treeTileAt(file, t.x, t.z), { ix: tile.ix, iz: tile.iz });
  }
  assert.equal(next, 1000);
  assert.ok(file.tiles.length >= 49, `about an 8 × 8 grid of tiles: ${file.tiles.length}`);
  assert.deepEqual(treesInTile(file, 100, 100), [], 'an empty tile');
});

test('tree file: a tile keeps its trees in the order given', () => {
  const trees: TreeRecord[] = [
    { x: 10, z: 10, height: 5, species: 0, seed: 1 },
    { x: 300, z: 10, height: 5, species: 0, seed: 2 },
    { x: 20, z: 20, height: 5, species: 0, seed: 3 },
    { x: -5, z: 10, height: 5, species: 0, seed: 4 },
  ];
  const file = decodeTreeFile(encodeTreeFile({ origin: { x: 0, z: 0 }, tileSize: 100, species: ['oak'], trees }));
  assert.deepEqual(file.trees.map((t) => t.seed), [4, 1, 3, 2]);
  assert.deepEqual(file.tiles.map((t) => [t.ix, t.iz, t.count]), [[-1, 0, 1], [0, 0, 2], [3, 0, 1]]);
});

test('tree file: trees that do not fit are refused, not wrapped', () => {
  const ok: TreeRecord = { x: 0, z: 0, height: 10, species: 0, seed: 0 };
  const file = (t: Partial<TreeRecord>) => encodeTreeFile({ origin: { x: 0, z: 0 }, tileSize: 100, species: ['oak'], trees: [{ ...ok, ...t }] });
  assert.throws(() => file({ x: 3300 }), /too far/);
  assert.throws(() => file({ height: -1 }), /height/);
  assert.throws(() => file({ species: 1 }), /species/);
  assert.throws(() => file({ seed: 256 }), /seed/);
  assert.doesNotThrow(() => file({ x: 3276.7, z: -3276.7, seed: 255 }));
});

test('tree file: a wrong magic, another version or a cut file is refused', () => {
  const bytes = encodeTreeFile(forest(20));
  assert.throws(() => decodeTreeFile(bytes.subarray(0, 20)), /truncated/);
  assert.throws(() => decodeTreeFile(bytes.subarray(0, bytes.length - 1)), /truncated/);
  const other = bytes.slice();
  other[4] = 3;
  assert.throws(() => decodeTreeFile(other), /version 3/);
  assert.throws(() => decodeTreeFile(new Int16Array([100, 200, 150, 1])), /magic/);
  assert.throws(() => decodeTreeFile(new Uint8Array(0)), /magic/);
});

test('decodeTrees: the kind (shape + 2 x place) comes from the species name, whatever its place in the table', () => {
  const at = (species: number) => ({ x: species, z: 0, height: 10, species, seed: 0 });
  const file = (species: string[]) => encodeTreeFile({ origin: { x: 0, z: 0 }, tileSize: 125, species, trees: species.map((_, i) => at(i)) });
  assert.deepEqual(decodeTrees(file([...TREE_SPECIES])).map((t) => t.kind), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(decodeTrees(file(['swamp conifer', 'broadleaf'])), [
    { x: 0, z: 0, height: 10, kind: 3, seed: 0 }, { x: 1, z: 0, height: 10, kind: 0, seed: 0 },
  ]);
  assert.throws(() => decodeTrees(file(['palm'])), /palm/);
});

test('decodeTrees: each tree keeps its seed', () => {
  const trees = [7, 0, 255].map((seed, i) => ({ x: i, z: 0, height: 10, species: 0, seed }));
  const file = encodeTreeFile({ origin: { x: 0, z: 0 }, tileSize: 125, species: [...TREE_SPECIES], trees });
  assert.deepEqual(decodeTrees(file).map((t) => t.seed), [7, 0, 255]);
});
