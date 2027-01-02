// What is done again each frame goes on after an error, which is told once.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eachFrame } from '../src/platform/eachFrame.ts';

let next: ((now: number) => void) | undefined;
const told: unknown[] = [];
Object.assign(globalThis, {
  requestAnimationFrame: (frame: typeof next) => { next = frame; return 1; }, cancelAnimationFrame() { next = undefined; },
  reportError: (error: unknown) => told.push(error),
});
const show = (now: number) => { const frame = next; next = undefined; frame?.(now); };

test('a frame that throws is told once, and all the next ones come until it is ended', () => {
  const seen: number[] = [];
  const end = eachFrame((now) => { seen.push(now); if (now > 1 && now < 5) throw new Error('broken'); });
  for (let now = 1; now <= 6; now++) show(now);
  assert.deepEqual(seen, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(told.map(String), ['Error: broken']);
  end();
  show(7);
  assert.equal(seen.length, 6);
});
