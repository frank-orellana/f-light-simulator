// The loading screen waits for the graphics card too: for two pictures with nothing missing, one on its way at a time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLastPicture } from '../src/render/lastPicture.ts';

function card() {
  let lost = false, done = false;
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 1, SYNC_STATUS: 2, SIGNALED: 3, UNSIGNALED: 4,
    fenceSync: () => { done = false; return lost ? null : {}; }, flush() {}, deleteSync() {}, isContextLost: () => lost,
    getSyncParameter: () => (lost ? null : done ? 3 : 4),
  };
  return { gl: gl as unknown as WebGL2RenderingContext, draws: () => { done = true; }, lose: () => { lost = true; } };
}

test('two whole pictures have to be drawn, and one that lacks something starts the count again', () => {
  const { gl, draws } = card(), last = createLastPicture(gl);
  const picture = (all: boolean) => {
    assert.equal(last.drawing, false);
    last.asked(all);
    assert.equal(last.drawing, true);
    assert.equal(last.isThere, false);
    draws();
  };
  picture(true);
  assert.equal(last.isThere, false);
  picture(false);
  picture(true);
  assert.equal(last.isThere, false);
  picture(true);
  assert.equal(last.isThere, true);
  last.again();
  assert.equal(last.isThere, false);
});

test('a picture asked for before all was forgotten does not count', () => {
  const { gl, draws } = card(), last = createLastPicture(gl);
  last.asked(true);
  draws();
  assert.equal(last.drawing, false);
  last.asked(true);
  last.again();
  draws();
  assert.equal(last.isThere, false);
});

test('lost graphics, or none with fences, hold nobody up', () => {
  const { gl, lose } = card(), last = createLastPicture(gl);
  last.asked(true);
  lose();
  assert.equal(last.drawing, false);
  assert.equal(last.isThere, true);
  assert.equal(createLastPicture({} as WebGL2RenderingContext).isThere, true);
});
