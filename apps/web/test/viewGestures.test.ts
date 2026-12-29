import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createViewGestures } from '../src/platform/zoom.ts';

class Canvas {}
type Handler = (e: unknown) => void;

/** The gestures with a stand-in page: fire() sends what a finger or the mouse does. */
function page() {
  const handlers = new Map<string, Handler>();
  Object.assign(globalThis, {
    HTMLCanvasElement: Canvas, addEventListener: (type: string, h: Handler) => handlers.set(type, h), removeEventListener: () => {},
  });
  const seen: string[] = [];
  createViewGestures(() => true, () => seen.push('zoom'), () => seen.push('zoomed'), (x, y) => seen.push(`at ${x},${y}`), (x, y) => seen.push(`${x},${y}`), () => seen.push('drop'));
  const fire = (type: string, pointerId: number, clientX = 0, clientY = 0, target: unknown = new Canvas(), pointerType = 'touch', button = 0, buttons = 1) =>
    handlers.get(type)!({ pointerId, clientX, clientY, target, pointerType, button, buttons });
  return { seen, fire };
}

test('one finger dragged over the view looks around, once it has gone far enough', () => {
  const { seen, fire } = page();
  fire('pointerdown', 1, 100, 100);
  fire('pointermove', 1, 104, 100);
  assert.deepEqual(seen, [], 'a tap turns nothing');
  fire('pointermove', 1, 112, 100);
  fire('pointermove', 1, 120, 95);
  fire('pointerup', 1);
  assert.deepEqual(seen, ['at 100,100', '8,-5', 'drop']);
});

test('a finger on a stick does not look around', () => {
  const { seen, fire } = page();
  fire('pointerdown', 1, 0, 0, {});
  fire('pointermove', 1, 90, 0);
  assert.deepEqual(seen, []);
});

test('the mouse looks around with its left button held, not without, nor with another', () => {
  const { seen, fire } = page();
  const mouse = (type: string, x: number, button = 0, buttons = 1) => fire(type, 1, x, 0, new Canvas(), 'mouse', button, buttons);
  mouse('pointermove', 50, -1, 0);
  mouse('pointerdown', 0, 2, 2);
  mouse('pointermove', 90, -1, 2);
  mouse('pointerup', 90, 2, 0);
  assert.deepEqual(seen, []);
  mouse('pointerdown', 0);
  mouse('pointermove', 20, -1);
  mouse('pointermove', 25, -1);
  mouse('pointerup', 25, 0, 0);
  mouse('pointermove', 60, -1, 0);
  assert.deepEqual(seen, ['at 0,0', '5,0', 'drop']);
});

test('the mouse let go out of the page stops looking around', () => {
  const { seen, fire } = page();
  fire('pointerdown', 1, 0, 0, new Canvas(), 'mouse');
  fire('pointermove', 1, 20, 0, new Canvas(), 'mouse', -1);
  fire('pointermove', 1, 90, 0, new Canvas(), 'mouse', -1, 0);
  fire('pointermove', 1, 99, 0, new Canvas(), 'mouse', -1, 1);
  assert.deepEqual(seen, ['at 0,0', 'drop']);
});

test('a second finger zooms instead, and the one left over does not look around', () => {
  const { seen, fire } = page();
  fire('pointerdown', 1, 0, 0);
  fire('pointermove', 1, 20, 0);
  fire('pointermove', 1, 30, 0);
  fire('pointerdown', 2, 100, 0);
  fire('pointermove', 2, 150, 0);
  fire('pointerup', 2);
  fire('pointermove', 1, 90, 0);
  fire('pointerup', 1);
  assert.deepEqual(seen, ['at 0,0', '10,0', 'drop', 'zoom', 'zoomed']);
});
