import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mouseStick } from '../src/mouse.ts';

test('mouseStick: the middle flies level, right rolls right, up pushes the nose down', () => {
  assert.deepEqual(mouseStick(500, 300, 1000, 600), { roll: 0, pitch: 0 });
  assert.deepEqual(mouseStick(505, 295, 1000, 600), { roll: 0, pitch: 0 }, 'inside the dead zone');
  const right = mouseStick(800, 300, 1000, 600);
  assert.ok(right.roll > 0.9 && right.roll <= 1 && right.pitch === 0, `right: ${right.roll}`);
  assert.ok(mouseStick(400, 300, 1000, 600).roll < 0, 'left rolls left');
  assert.ok(mouseStick(500, 100, 1000, 600).pitch < 0, 'up: stick forward, nose down');
  assert.ok(mouseStick(500, 500, 1000, 600).pitch > 0, 'down: stick back, nose up');
  assert.deepEqual(mouseStick(1000, 0, 1000, 600), { roll: 1, pitch: -1 }, 'full throw before the corner');
  assert.deepEqual(mouseStick(0, 0, 0, 0), { roll: 0, pitch: 0 });
});
