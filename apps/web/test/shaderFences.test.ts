import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { Observable } from '@babylonjs/core/Misc/observable.js';
import { compileBeside } from '../src/render/shaderFences.ts';

test('nothing is asked of a fence from before the graphics were lost', (t) => {
  let time = 0, context = 1, signalled = false;
  t.mock.method(performance, 'now', () => time);
  const asked: number[] = [], finished = mock.fn(), caps = {};
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 1, SYNC_STATUS: 2, SIGNALED: 3,
    fenceSync: () => ({ context }), flush: () => {}, deleteSync: () => {}, isContextLost: () => false,
    isSync: (sync: { context: number }) => sync.context === context,
    getSyncParameter: (sync: { context: number }) => { asked.push(sync.context); return signalled ? 3 : 0; },
  };
  const engine = { getCaps: () => caps, _gl: gl, _finalizePipelineContext: finished, _preparePipelineContextAsync: () => {}, onBeginFrameObservable: new Observable(), onEndFrameObservable: new Observable() } as unknown as Engine;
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
    getCaps: () => caps, _gl: gl, onBeginFrameObservable: new Observable(), onEndFrameObservable: new Observable(),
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
