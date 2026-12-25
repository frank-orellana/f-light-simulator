import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TerrainChunk } from '@f-light/core/terrain';
import { Footing } from '../src/render/buildQueue.ts';

const chunk = (): TerrainChunk => ({ size: 2, heights: new Float32Array(4) });

test('what stands on a tile is built again only where the ground has moved, and once it is still', () => {
  const coarse = [chunk()], fine = [chunk(), chunk()], finer = [chunk(), chunk(), chunk()], footing = new Footing(coarse, () => 5);
  assert.equal(footing.heightAt(10, 20), 5);
  assert.equal(footing.isLeft(coarse, () => 9, 0.1, 0), false, 'the same tiles are not looked at');
  assert.equal(footing.isLeft(fine, () => 9, 0.1, 1000), false, 'more may come');
  assert.equal(footing.isLeft(finer, () => 9, 0.1, 2000), false, 'and did');
  assert.equal(footing.isLeft(finer, () => 9, 0.1, 3600), true);
  assert.equal(footing.isLeft(finer, () => 5.05, 0.1, 3700), false);
  assert.equal(footing.isLeft(finer, () => 9, 0.1, 9000), false, 'found where it was: known from now on');
});
