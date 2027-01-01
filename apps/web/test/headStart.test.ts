import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ThinEngine } from '@babylonjs/core/Engines/thinEngine';
import { giveHeadStart } from '../src/render/headStart.ts';

/** An engine of as much as it asks for; done: the programs taken and the bytes sent, in order. */
function engine(takes = true) {
  const done: (string | number)[] = [], begin = new Set<() => void>();
  const gl = {
    MAX_VERTEX_UNIFORM_VECTORS: 0, getParameter: () => 256, createProgram: () => 'filler', createShader: () => ({}), shaderSource() {}, compileShader() {}, attachShader() {},
    deleteShader() {}, linkProgram() {}, getUniformLocation: () => (takes ? {} : null), deleteProgram: (name: string) => { done.push(`${name} gone`); },
    useProgram: (name: string) => { done.push(name); }, uniform4fv: (_: object, { byteLength }: Float32Array) => { done.push(byteLength); },
  };
  const made = {
    _gl: gl, _currentProgram: 'walls', reported: 0, _reportDrawCall() { this.reported++; },
    onBeginFrameObservable: { add: (each: () => void) => { begin.add(each); return { remove: () => begin.delete(each) }; } },
  };
  const frame = (draws: number) => { done.length = 0; for (const each of begin) each(); const at: number[] = []; for (let i = 1; i <= draws; i++) { const { length } = done; made._reportDrawCall(); if (done.length > length) at.push(i); } return at; };
  return { made, done, frame, begin };
}

test('The list is handed over twice on the way through a frame, and the program in use is put back', () => {
  const { made, done, frame, begin } = engine(), end = giveHeadStart(made as unknown as ThinEngine);
  assert.deepEqual(frame(100), [], 'how many draws there are is known from the frame before');
  assert.deepEqual(frame(100), [42, 77]);
  const once = done.slice(0, done.length / 2), sent = once.filter((one) => typeof one === 'number');
  assert.deepEqual([once[0], once.at(-1)], ['filler', 'walls']);
  assert.ok(sent.reduce((sum, bytes) => sum + bytes, 0) > 65_536);
  assert.equal(made.reported, 200, 'the draws are still counted');
  assert.deepEqual(frame(20), []);
  assert.deepEqual(frame(20), [], 'too few to be worth it');
  end();
  assert.equal(begin.size, 0);
  frame(100);
  assert.deepEqual(frame(100), []);
});

test('A browser that does not take the shader goes without', () => {
  const { made, frame } = engine(false);
  giveHeadStart(made as unknown as ThinEngine)();
  frame(100);
  assert.deepEqual(frame(100), []);
});
