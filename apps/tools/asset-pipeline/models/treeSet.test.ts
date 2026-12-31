import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import type { Detail } from '../../../../packages/core/src/levels.ts';
import type { Vec3 } from '../../../../packages/core/src/math.ts';
import { MODEL_VERSION, parseModel } from '../../../../packages/core/src/model/model.ts';
import { packLeafAtlas, roofOf, treeLevels, treeMeshes, type TreeMesh } from './treeSet.ts';

/** A tree of the test's own, so that no change to the library's trees breaks it: a crown of so many boxes in each of these levels (all: every level). */
const tree = (crowns: Partial<Record<Detail | 'all', number>>) => ({ pieces: undefined, model: parseModel({
  version: MODEL_VERSION, id: 'testTree', category: 'forest', source: { origin: 'own', licence: 'own' },
  materials: { bark: { colour: '#806040' }, leaves: { colour: '#6f9440', texture: { file: 'leaves.png', size: 1, cutout: true } } },
  parts: [
    { id: 'trunk', shape: 'box', at: [0, 2, 0], size: [0.6, 4, 0.6], material: 'bark' },
    ...Object.entries(crowns).flatMap(([level, count]) => Array.from({ length: count }, (_, i) => (
      { id: `${level}${i}`, shape: 'box', at: [0, 5, 0], size: [4 - i / 10, 4, 4], material: 'leaves', ...(level !== 'all' && { detail: level }) }))),
  ],
}) });
const triangles = ({ meshes }: ReturnType<typeof treeMeshes>) => meshes.reduce((sum, m) => sum + m.index.length / 3, 0);
const levelsOf = (crowns: Parameters<typeof tree>[0]) => treeLevels('round', { model: 'testTree' }, tree(crowns), () => 0);
const simple = tree({ all: 1 });

test("a tree has its model's levels, medium and ultra only where a part names them", () => {
  const levels = levelsOf({ low: 1, high: 2 });
  assert.deepEqual(levels.map(([level]) => level), ['low', 'high']);
  assert.ok(triangles(levels[0][1]) < triangles(levels[1][1]));
  assert.deepEqual(levelsOf({ low: 1, medium: 2, high: 3, ultra: 4 }).map(([level]) => level), ['low', 'medium', 'high', 'ultra']);
});

test('a level no lighter than a better one is none', () => {
  assert.deepEqual(levelsOf({ all: 1 }).map(([level]) => level), ['high']);
  assert.deepEqual(levelsOf({ low: 3, medium: 2, high: 3 }).map(([level]) => level), ['medium', 'high']);
});

test('any model stands on the ground, as tall and wide as its set says', () => {
  const size = (source: object) => {
    const at = treeMeshes('tall', { model: 'testTree', ...source }, simple, () => 0).meshes.flatMap((m) => m.index.map((i) => m.at[i]));
    return { top: Math.max(...at.map((p) => p[1])), foot: Math.min(...at.map((p) => p[1])), wide: Math.max(...at.map((p) => p[0])) };
  };
  const own = size({}), half = size({ tall: 0.5 }), sunk = size({ sink: 0.3 });
  assert.ok(Math.abs(own.top - 1) < 1e-6 && Math.abs(own.foot) < 0.05);
  assert.ok(Math.abs(half.top - 0.5) < 1e-6 && Math.abs(half.wide / own.wide - 0.5 / own.top) < 1e-6);
  assert.ok(Math.abs(sunk.top - own.top) < 1e-6 && sunk.foot < 0);
});

test("a crown's light is by where its leaves are, whatever the tree's size", () => {
  const { meshes, roof } = treeMeshes('tall', { model: 'testTree', tall: 0.5 }, simple, () => 0);
  const heights = meshes.filter((m) => m.leaf).flatMap((m) => m.index.map((i) => m.at[i][1]));
  assert.ok(Math.abs(roof.centre + roof.half - Math.max(...heights)) < 2e-3 && Math.abs(roof.centre - roof.half - Math.min(...heights)) < 2e-3);
});

test('a model with no leaves is refused, with the materials to choose from', () => {
  assert.throws(() => treeMeshes('round', { model: 'testTree', leaves: [] }, simple, () => 0), /name their materials in "leaves"/);
});

test('the picture from above lies on the crown, whatever its shape', () => {
  const crown = (height: (out: number) => number) => Array.from({ length: 32 * 32 }, (_, i) => [i % 32, Math.floor(i / 32)].map((v) => (v + 0.5) / 16 - 1))
    .flatMap(([x, z]) => Array<Vec3>(3).fill([x, height(Math.max(Math.abs(x), Math.abs(z))), z]));
  assert.deepEqual(roofOf(crown((out) => 1 - 0.8 * out)), { middle: 1, edge: 0.2 });
  assert.deepEqual(roofOf(crown(() => 0.7)), { middle: 0.7, edge: 0.7 });
});

const solidPng = (r: number, g: number, b: number, size = 16) =>
  sharp({ create: { width: size, height: size, channels: 4, background: { r, g, b, alpha: 1 } } }).png().toBuffer();

const leafMesh = (picture: number, uv: [number, number][], leaf = true): TreeMesh => ({
  at: uv.map(() => [0, 0, 0]), normals: uv.map(() => [0, 1, 0]), index: [0, 1, 2], uv, picture, leaf,
});

test('packLeafAtlas merges two cutout leaf sheets into one atlas and remaps UVs', async () => {
  const [bark, leafA, leafB] = await Promise.all([solidPng(80, 50, 30), solidPng(200, 10, 10), solidPng(10, 200, 10)]);
  const images = [{ bytes: bark, cutout: false }, { bytes: leafA, cutout: true }, { bytes: leafB, cutout: true }];
  const wood = leafMesh(0, [[0, 0], [2, 0], [0, 2]], false);
  const a = leafMesh(1, [[0, 0], [1, 0], [0.5, 1]]);
  const b = leafMesh(2, [[0, 0], [1, 0], [0.5, 1]]);
  await packLeafAtlas([[wood, a], [wood, b]], images);

  assert.equal(images.length, 4);
  assert.equal(wood.picture, 0);
  assert.equal(a.picture, 3);
  assert.equal(b.picture, 3);
  assert.deepEqual(a.uv, [[0, 0], [0.5, 0], [0.25, 1]]);
  assert.deepEqual(b.uv, [[0.5, 0], [1, 0], [0.75, 1]]);
  const meta = await sharp(images[3].bytes).metadata();
  assert.equal(meta.width, 32);
  assert.equal(meta.height, 16);
});

test('packLeafAtlas is a no-op with one leaf picture or tiled UVs', async () => {
  const [leafA, leafB] = await Promise.all([solidPng(200, 10, 10), solidPng(10, 200, 10)]);
  const singleImages = [{ bytes: leafA, cutout: true }];
  const singleMesh = leafMesh(0, [[0, 0], [1, 0], [0.5, 1]]);
  await packLeafAtlas([[singleMesh]], singleImages);
  assert.equal(singleImages.length, 1);
  assert.equal(singleMesh.picture, 0);

  const tiledImages = [{ bytes: leafA, cutout: true }, { bytes: leafB, cutout: true }];
  const ok = leafMesh(0, [[0, 0], [1, 0], [0.5, 1]]);
  const tiled = leafMesh(1, [[0, 0], [1.5, 0], [0.5, 1]]);
  await packLeafAtlas([[ok, tiled]], tiledImages);
  assert.equal(tiledImages.length, 2);
  assert.equal(ok.picture, 0);
  assert.equal(tiled.picture, 1);
});
