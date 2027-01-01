// The flight's shaders are made ready a few milliseconds at a time, with nothing drawn.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Scene } from '@babylonjs/core/scene';
import { createShadersAhead } from '../src/render/shadersAhead.ts';

/** effects: whether each shader asked for is there; files: how many are on their way. */
const scene = (meshes: unknown[], isReady: () => boolean, effects: boolean[] = [false], files = () => 0) => ({
  meshes, isReady, getWaitingItemsCount: files, getEngine: () => ({ _compiledEffects: { ...effects.map((made) => ({ isReady: () => made })) } }),
} as unknown as Scene);
const mesh = (ready: () => boolean, subMeshes = 1) => {
  const it = { asked: 0, subMeshes: Array.from({ length: subMeshes }), isReady: () => { it.asked++; return ready(); } };
  return it;
};

test('every mesh is asked, and the scene only once all of them are ready', () => {
  let compiled = false, asked = 0;
  const meshes = [mesh(() => compiled), mesh(() => true), mesh(() => false, 0)];
  const ahead = createShadersAhead(scene(meshes, () => { asked++; return true; }));
  assert.equal(ahead(1000, false), 'waits');
  assert.equal(meshes[1].asked, 1);
  assert.equal(asked, 0);
  compiled = true;
  assert.equal(ahead(1000, false), 'ready');
});

test('it goes on where its time ran out', () => {
  const meshes = [mesh(() => true), mesh(() => true)];
  const ahead = createShadersAhead(scene(meshes, () => true));
  assert.equal(ahead(0, false), 'asking');
  assert.equal(meshes[1].asked, 0);
  ahead(0, false);
  assert.deepEqual(meshes.map((m) => m.asked), [1, 1]);
});

test('one that was ready is not asked again, and the scene not while things are still built', () => {
  let asked = 0, whole = false;
  const meshes = [mesh(() => true)];
  const ahead = createShadersAhead(scene(meshes, () => { asked++; return whole; }));
  assert.equal(ahead(1000, true), 'waits');
  assert.equal(ahead(1000, true), 'waits');
  assert.deepEqual([meshes[0].asked, asked], [1, 0]);
  assert.equal(ahead(1000, false), 'waits'); // something changed since: all are asked again
  whole = true;
  assert.equal(ahead(1000, false), 'ready');
  assert.deepEqual([meshes[0].asked, asked], [2, 2]);
});

test('it says so when only files on their way are missing, and does not ask the scene meanwhile', () => {
  let files = 1, asked = 0;
  const meshes = [mesh(() => true), mesh(() => files === 0)];
  const ahead = (made: boolean) => createShadersAhead(scene(meshes, () => { asked++; return true; }, [true, made], () => files));
  assert.equal(ahead(false)(1000, false), 'waits'); // a shader is still being made
  const made = ahead(true);
  assert.equal(made(1000, false), 'files');
  assert.equal(made(1000, true), 'files'); // the map itself is on its way
  assert.equal(asked, 0);
  files = 0;
  assert.equal(made(1000, false), 'ready');
});
