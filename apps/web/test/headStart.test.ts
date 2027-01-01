import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Scene } from '@babylonjs/core/scene';
import { giveHeadStart } from '../src/render/headStart.ts';

/** A scene of as much as it asks for; done: the programs taken and the bytes sent, in order. */
function engine(takes = true) {
  const done: (string | number)[] = [], begin = new Set<() => void>(), end = new Set<() => void>();
  const told = (by: Set<() => void>) => ({ add: (each: () => void) => { by.add(each); return { remove: () => by.delete(each) }; } });
  const gl = {
    MAX_VERTEX_UNIFORM_VECTORS: 0, getParameter: () => 256, createProgram: () => 'filler', createShader: () => ({}), shaderSource() {}, compileShader() {}, attachShader() {},
    deleteShader() {}, linkProgram() {}, getUniformLocation: () => (takes ? {} : null), deleteProgram: (name: string) => { done.push(`${name} gone`); },
    useProgram: (name: string) => { done.push(name); }, uniform4fv: (_: object, { byteLength }: Float32Array) => { done.push(byteLength); },
    flush: () => { done.push('flush'); },
  };
  const made = {
    _gl: gl, _currentProgram: 'walls', reported: 0, _reportDrawCall() { this.reported++; },
    onBeforeDrawPhaseObservable: told(begin), onAfterDrawPhaseObservable: told(end), getEngine: () => made,
  };
  /** A frame of so many draws, after as many of shadow maps: at which of the picture's the list was handed over. */
  const frame = (draws: number, shadows = 0) => {
    done.length = 0;
    for (let i = 0; i < shadows; i++) made._reportDrawCall();
    assert.equal(done.length, 0, 'nothing for the shadows');
    for (const each of begin) each();
    const at: number[] = [];
    for (let i = 1; i <= draws; i++) { const { length } = done; made._reportDrawCall(); if (done.length > length) at.push(i); }
    for (const each of end) each();
    return at;
  };
  return { made, done, frame, begin };
}

test('The list is handed over twice on the way through a picture and once it is drawn, and the program in use is put back', () => {
  const { made, done, frame, begin } = engine(), end = giveHeadStart(made as unknown as Scene);
  assert.deepEqual(frame(100), [], 'how many draws there are is known from the frame before');
  assert.deepEqual(frame(100), [15, 85]);
  const second = done.indexOf('filler', 1), sent = (part: typeof done) => part.reduce<number>((sum, one) => sum + (typeof one === 'number' ? one : 0), 0);
  assert.deepEqual([done[0], done[second - 1], ...done.slice(-2)], ['filler', 'walls', 'walls', 'flush']);
  assert.ok(sent(done.slice(0, second)) > 2 ** 20 / 16, 'enough where the GPU process waits for work');
  assert.ok(sent(done.slice(second)) > 2 ** 20 / 2, 'and where it is busy');
  assert.equal(made.reported, 200, 'the draws are still counted');
  assert.deepEqual([frame(100, 600), frame(100)], [[15, 85], [15, 85]], 'shadow maps drawn anew move neither place');
  frame(20);
  assert.deepEqual(frame(20), [], 'too few to be worth it');
  assert.deepEqual(done, ['flush'], 'but the whole of it at once');
  end();
  assert.equal(begin.size, 0);
  frame(100);
  assert.deepEqual(frame(100), []);
});

test('A browser that does not take the shader goes without', () => {
  const { made, frame } = engine(false);
  giveHeadStart(made as unknown as Scene)();
  frame(100);
  assert.deepEqual(frame(100), []);
});
