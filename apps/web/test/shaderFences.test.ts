// No shader is asked how it went while any is still being made: the answer would wait for all of them.
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { Observable } from '@babylonjs/core/Misc/observable.js';
import { compileBeside, isMade } from '../src/render/shaderFences.ts';

/** A graphics context whose fences pass when the test says so. */
function context() {
  const passed = new Set<unknown>();
  let lost = false;
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 1, SYNC_STATUS: 2, SIGNALED: 3,
    fenceSync: () => ({}), flush: () => {}, deleteSync: () => {}, isContextLost: () => lost, isSync: () => true,
    getSyncParameter: (sync: unknown) => (passed.has(sync) ? 3 : 0),
  };
  const fences: unknown[] = [];
  gl.fenceSync = () => { const sync = {}; fences.push(sync); return sync; };
  return { gl: gl as unknown as WebGL2RenderingContext, pass: (i: number) => passed.add(fences[i]), lose: () => { lost = true; } };
}
/** The answer changes between tasks only. */
const later = () => new Promise((done) => { setTimeout(done, 10); });

test('a shader waits for those of the other view too', async () => {
  const menu = context(), flight = context(), one = {}, two = {};
  assert.equal(isMade(menu.gl, one), false);
  assert.equal(isMade(flight.gl, two), false);
  menu.pass(0);
  await later();
  assert.equal(isMade(menu.gl, one), false);
  flight.pass(0);
  await later();
  assert.equal(isMade(menu.gl, one), true);
  assert.equal(isMade(flight.gl, two), true);
});

test('a lost context holds nobody up', async () => {
  const gone = context(), left = context(), one = {};
  isMade(gone.gl, {});
  isMade(left.gl, one);
  gone.lose();
  left.pass(0);
  await later();
  assert.equal(isMade(left.gl, one), true);
});

test('nothing is asked of a fence from before the graphics were lost', (t) => {
  let time = performance.now(), context = 1, signalled = false;
  t.mock.method(performance, 'now', () => time);
  const asked: number[] = [], finished = mock.fn(), caps = {};
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 1, SYNC_STATUS: 2, SIGNALED: 3,
    fenceSync: () => ({ context }), flush: () => {}, deleteSync: () => {}, isContextLost: () => false,
    isSync: (sync: { context: number }) => sync.context === context,
    getSyncParameter: (sync: { context: number }) => { asked.push(sync.context); return signalled ? 3 : 0; },
  };
  const engine = { getCaps: () => caps, _gl: gl, getRenderWidth() {}, getRenderHeight() {}, _finalizePipelineContext: finished, _preparePipelineContextAsync: () => {}, onBeginFrameObservable: new Observable(), onEndFrameObservable: new Observable() } as unknown as Engine;
  compileBeside(engine);
  const ready = (pipeline: object) => { time += 10; return engine._isRenderingStateCompiled(pipeline as never); };

  const before = { program: {} }, after = { program: {} };
  assert.deepEqual([ready(before), ready(before)], [false, false]);
  assert.deepEqual(asked, [1]);

  context = 2;
  signalled = true;
  assert.equal(ready(before), false);
  assert.deepEqual(asked, [1]);

  assert.deepEqual([ready(after), ready(after)], [false, true]);
  assert.deepEqual(asked, [1, 2]);
  assert.equal(finished.mock.callCount(), 1);
});

test('among the draws of a frame no shader is made, fenced or handed over; those asked for are, once it is done', () => {
  const calls: string[] = [], caps = {}, finished: unknown[] = [], call = (name: string) => () => { calls.push(name); };
  let signalled = false;
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 1, SYNC_STATUS: 2, SIGNALED: 3,
    fenceSync: () => { calls.push('fence'); return {}; }, flush: call('flush'), deleteSync: () => {}, isContextLost: () => false, isSync: () => true,
    getSyncParameter: () => signalled ? 3 : 0,
  };
  const engine = {
    getCaps: () => caps, _gl: gl, getRenderWidth() {}, getRenderHeight() {}, onBeginFrameObservable: new Observable(), onEndFrameObservable: new Observable(),
    _preparePipelineContextAsync: (pipeline: { program?: object }) => { calls.push('link'); pipeline.program = {}; },
    _finalizePipelineContext: (pipeline: object) => { finished.push(pipeline); },
  } as unknown as Engine;
  compileBeside(engine);
  const make = engine._preparePipelineContextAsync as unknown as (pipeline: object) => void;
  const ready = (pipeline: object) => engine._isRenderingStateCompiled(pipeline as never);
  const begin = () => engine.onBeginFrameObservable.notifyObservers(engine), end = () => engine.onEndFrameObservable.notifyObservers(engine);
  const first = {}, given = { _isDisposed: false }, outside = {};

  begin();
  make(first);
  make(given);
  assert.equal(ready(first), false); // left out of this picture
  given._isDisposed = true; // given up before the frame is done: never made
  assert.deepEqual(calls.splice(0), []);
  end();
  assert.deepEqual(calls.splice(0), ['link', 'fence', 'flush']);

  make(outside);
  assert.deepEqual(calls.splice(0), ['link', 'fence', 'flush']);

  // The next pictures only look whether it is there.
  begin();
  assert.equal(ready(first), false);
  end();
  signalled = true;
  while (!ready(first)); // asked at most every 4 ms
  assert.deepEqual(finished, [first]);
  assert.deepEqual(calls, []);
});
