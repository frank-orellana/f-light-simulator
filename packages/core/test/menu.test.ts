import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backFrom, canFly, firstAircraft, startScreen, stepAircraft } from '../src/menu.ts';

test('the menu opens on the modes the first time, then on the last flight set up', () => {
  assert.equal(startScreen(true, false), 'mode');
  assert.equal(startScreen(false, false), 'select');
  assert.equal(startScreen(true, true), 'select'); // opened during a flight
  assert.equal(backFrom('maps'), 'select');
  assert.equal(backFrom('select'), 'mode');
  assert.equal(backFrom('mode'), undefined);
});

test('aircraft step round their type, flyable or not', () => {
  assert.equal(stepAircraft('whoop', 1)?.id, 'racer');
  assert.equal(stepAircraft('whoop', -1)?.id, 'racer'); // two drones: both ways wrap
  assert.equal(stepAircraft('cadet', -1)?.id, 'tourer');
  assert.equal(stepAircraft('tourer', 1)?.id, 'cadet');
  assert.equal(stepAircraft('nothing', 1), undefined);
  assert.equal(firstAircraft('drone')?.id, 'whoop');
  assert.equal(firstAircraft('helicopter')?.id, 'heliTrainer'); // only coming soon: still shown
});

test('a flight starts only with a flyable aircraft in a playable mode', () => {
  assert.ok(canFly('whoop', 'freeflight'));
  assert.ok(!canFly('heliTrainer', 'freeflight')); // coming soon
  assert.ok(!canFly('whoop', 'race'));
  assert.ok(!canFly(undefined, 'freeflight'));
});
