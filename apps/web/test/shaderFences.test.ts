import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { Engine } from '@babylonjs/core/Engines/engine';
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
  const engine = { getCaps: () => caps, _gl: gl, _finalizePipelineContext: finished } as unknown as Engine;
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
