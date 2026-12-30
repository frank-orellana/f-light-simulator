import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { MODEL_VERSION, parseModel } from '../../../../packages/core/src/model/model.ts';
import { treeMeshes } from './treeSet.ts';
import { fullTo, treeSolid } from './treeSolid.ts';

/** Leaves over a round of so much of the picture's half size. */
const disc = (size: number, share: number) => Uint8Array.from({ length: size * size }, (_, i) => (
  Math.hypot((i % size + 0.5) / size * 2 - 1, (Math.floor(i / size) + 0.5) / size * 2 - 1) < share ? 255 : 0));

/** A trunk 10 m tall, a twig, and a bunch of leaves of 2 m to one side; a second bunch that is never seen. */
const model = parseModel({
  version: MODEL_VERSION, id: 'testTree', category: 'forest', source: { origin: 'own', licence: 'own' },
  materials: { bark: { colour: '#806040' }, leaves: { colour: '#6f9440', texture: { file: 'leaves.png', size: 1, cutout: true } } },
  parts: [
    { id: 'trunk', shape: 'tube', path: [[0, 0, 0], [0, 10, 0]], radius: [0.4, 0.2], material: 'bark' },
    { id: 'twig', shape: 'tube', path: [[0, 5, 0], [1, 6, 0]], radius: 0.02, material: 'bark' },
    { id: 'crown', shape: 'foliage', clumps: [[3, 8, 1, 2]], material: 'leaves' },
    { id: 'hit', shape: 'foliage', clumps: [[9, 9, 9, 2]], material: 'leaves', seen: 'never' },
  ],
});

test('a bunch of leaves is solid as far out as its picture is half leaves', () => {
  assert.ok(Math.abs(fullTo(disc(128, 0.6), 128, 128) - 0.6) < 0.04);
  assert.equal(fullTo(disc(128, 2), 128, 128), 1);
  const thinRing = disc(128, 0.8).map((a, i) => { const out = Math.hypot(i % 128 - 63.5, Math.floor(i / 128) - 63.5) / 64; return out > 0.2 && out < 0.3 ? 0 : a; });
  assert.ok(Math.abs(fullTo(thinRing, 128, 128) - 0.8) < 0.04, 'needles are sparse near the middle too');
});

test("a tree's trunk and leaves are solid where its set stands them, its twigs and hidden parts are not", async () => {
  const alpha = disc(64, 0.5), picture = await sharp(Buffer.from([...alpha].flatMap((a) => [90, 120, 60, a])), { raw: { width: 64, height: 64, channels: 4 } }).png().toBuffer();
  const { standing, height, meshes } = treeMeshes('round', { model: 'testTree', tall: 0.5, turn: 90 }, { model, pieces: undefined }, () => 0);
  const { wood, leaves } = await treeSolid(model, standing, height, () => picture);
  assert.equal(wood.length, 1);
  assert.equal(leaves.length, 1);
  const drawn = meshes.filter((m) => m.leaf).flatMap((m) => m.index.map((i) => m.at[i]));
  const middle = [0, 1, 2].map((axis) => { const v = drawn.map((p) => p[axis]); return (Math.min(...v) + Math.max(...v)) / 2; });
  assert.ok(middle.every((v, axis) => Math.abs(v - leaves[0][axis]) < 0.06), `drawn at ${middle}, solid at ${leaves[0]}`);
  assert.ok(Math.abs(leaves[0][3] - 2 * standing.up * 0.5) < 0.01);
  assert.ok(wood[0][4 + 1] > 0.3 && wood[0][3] > wood[0][7]);
});
