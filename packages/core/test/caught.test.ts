// What the game asks core to notice about itself: a setting that would not survive a save, a known
// controller setup the player had to put right. (A flight's own watch: controlWatch.test.ts.)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { correctedSticks } from '../src/controllers/defaults.ts';
import { defaultProfile, lostInSaving, type Profile } from '../src/profile.ts';

test('every setting of a new profile is kept by a save, and a forgotten one is named', () => {
  assert.deepEqual(lostInSaving(defaultProfile()), []);
  const p = { ...defaultProfile(), newSwitch: true } as Profile;
  assert.deepEqual(lostInSaving(p), ['newSwitch']);
  const g = defaultProfile();
  Object.assign(g.graphics, { season: 'monsoon', sparkle: 3 });
  assert.deepEqual(lostInSaving(g), ['graphics.season', 'graphics.sparkle']);
});

test('the sticks a player corrected in a known setup are named', () => {
  const b = (channel: number, sign: 1 | -1 = 1) => ({ channel, sign, rest: 0, min: -1, max: 1 });
  const known = { roll: b(2), pitch: b(3), yaw: b(0), throttle: b(1, -1) };
  assert.deepEqual(correctedSticks(known, known), []);
  assert.deepEqual(correctedSticks(known, { ...known, pitch: b(3, -1), yaw: b(5) }), ['yaw from channel 0 to 5', 'pitch reversed']);
  assert.deepEqual(correctedSticks(known, { roll: b(2) }), [], 'left out is not corrected');
});
