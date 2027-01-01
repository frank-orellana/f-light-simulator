// What the game asks core to notice about itself: a setting that would not survive a save, a known
// controller setup the player had to put right. (A flight's own watch: controlWatch.test.ts.)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { correctedSticks } from '../src/controllers/defaults.ts';
import { copyMapping, flownControls } from '../src/input.ts';
import { defaultProfile, lostInSaving, mappingInMode, migrateProfile, type Profile } from '../src/profile.ts';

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

test('a damaged controller in a saved profile keeps what is sound, and never gives a control that is no number', () => {
  const axis = { channel: 2, sign: 1, rest: 0, min: -1, max: 1 }, arm = { channel: 5, sign: 1, rest: 0, min: 0, max: 1 };
  const read = (mapping: unknown, more = {}) => {
    const { pad } = migrateProfile({ version: 2, controllers: { pad: { type: 'gamepad', mapping, ...more } } }).controllers;
    const flown = mappingInMode(pad, 1);
    return { pad, controls: flown && flownControls([0.5, 0.5, 0.5, 0.5, 0.5, 1], copyMapping(flown), {}) };
  };
  const sound = read({ roll: axis, arm });
  assert.deepEqual(sound.pad, { type: 'gamepad', mapping: { roll: axis, arm } }, 'a sound one as it was');
  assert.deepEqual(sound.controls, { roll: 0.5, pitch: 0, yaw: 0, throttle: 0, aux: { arm: 1 } });
  for (const bad of [{}, { ...axis, sign: '' }, { ...axis, channel: 'x' }, { ...axis, max: { x: null } }, { ...axis, rest: null }, { ...axis, each: 3 }, { ...axis, positions: 1 }, 'x', null, 7]) {
    for (const name of ['pitch', 'flightMode', 'throttle']) {
      const { pad, controls } = read({ roll: axis, arm, [name]: bad });
      assert.deepEqual(pad.mapping, { roll: axis, arm }, `${name}: ${JSON.stringify(bad)}`);
      assert.deepEqual(controls, sound.controls);
    }
  }
  for (const bad of [null, 'x', [], 3]) assert.deepEqual(read(bad).pad, { type: 'gamepad' });
  assert.deepEqual(read({ roll: axis }, { type: 'boat', name: 4, none: 'yaw', madeOn: 'PC' }).pad, { mapping: { roll: axis } });
});
