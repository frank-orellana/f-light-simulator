import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backFrom, canFly, firstAircraft, startScreen, stepAircraft } from '../src/menu.ts';

test('the menu opens on the modes the first time, then on the last flight set up', () => {
  assert.equal(startScreen(true, false), 'mode');
  assert.equal(startScreen(false, false), 'select');
  assert.equal(startScreen(true, true), 'select'); // opened during a flight
  assert.equal(startScreen(false, false, 'training'), 'training');
  assert.equal(startScreen(true, true, 'training'), 'training');
  assert.equal(backFrom('maps'), 'select');
  assert.equal(backFrom('maps', 'training'), 'training');
  assert.equal(backFrom('select'), 'mode');
  assert.equal(backFrom('training'), 'mode');
  assert.equal(backFrom('mode'), undefined);
});

test('aircraft step through their type, flyable or not, and stop at its ends', () => {
  assert.equal(stepAircraft('whoop', 1)?.id, 'racer');
  assert.equal(stepAircraft('whoop', -1), undefined); // the first: nothing before it
  assert.equal(stepAircraft('racer', 1), undefined);
  assert.equal(stepAircraft('cadet', 1)?.id, 'kestrel');
  assert.equal(stepAircraft('tourer', -1)?.id, 'kestrel');
  assert.equal(stepAircraft('nothing', 1), undefined);
  assert.equal(firstAircraft('drone')?.id, 'whoop');
  assert.equal(firstAircraft('helicopter')?.id, 'heliTrainer'); // only coming soon: still shown
});

test('a flight starts only with a flyable aircraft in a playable mode', () => {
  assert.ok(canFly('whoop', 'freeflight'));
  assert.ok(canFly('cadet', 'training'));
  assert.ok(!canFly('heliTrainer', 'freeflight')); // coming soon
  assert.ok(!canFly('whoop', 'race'));
  assert.ok(!canFly(undefined, 'freeflight'));
});
