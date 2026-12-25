import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AUX_GROUP_NAMES } from '@f-light/core/auxGroups';
import { CONTROL_NAMES } from '@f-light/core/input';
import { ACTION_GROUPS, actionGroup, actionGroupName, actionName, channelText, layoutName, mappingLabel, meter, systemText, TYPE_ICON, whenText } from '../src/ui.ts';

test('meter: axes grow from the middle, buttons from the left, clamped to -1..1', () => {
  assert.deepEqual(meter(0, false), { left: '50%', width: '2%' }); // still a sliver at rest
  assert.deepEqual(meter(1, false), { left: '50%', width: '50%' });
  assert.deepEqual(meter(-0.5, false), { left: '25%', width: '25%' });
  assert.deepEqual(meter(-3, false), { left: '0%', width: '50%' });
  assert.deepEqual(meter(0.5, true), { left: '0%', width: '50%' });
  assert.deepEqual(meter(-1, true), { left: '0%', width: '0%' });
  assert.deepEqual(meter(7, true), { left: '0%', width: '100%' });
});

test('a browser and system in words, not as engines name them', () => {
  assert.equal(systemText({ browser: 'gecko', os: 'windows', platform: 'web' }), 'Firefox on Windows');
  assert.equal(systemText({ browser: 'electron', os: 'windows', platform: 'electron', version: 43 }), 'Desktop app (Electron) 43 on Windows');
  assert.equal(systemText({ platform: 'webxr' }), 'VR (WebXR)');
  assert.equal(systemText({ browser: 'chromium' }), 'Chrome or Edge');
  assert.equal(systemText({ browser: 'dolphin', os: 'beos' }), 'dolphin on beos');
  assert.equal(systemText({}), 'any browser');
});

test('what a mapping is for, and where an input arrives, in words', () => {
  assert.equal(whenText({ axes: 8, buttons: 24 }), 'Any browser');
  assert.equal(whenText({ platform: 'webxr' }), 'Any browser, VR (WebXR)');
  assert.equal(whenText({ browser: 'gecko', os: 'android', platform: 'web' }), 'Firefox on Android');
  assert.equal(whenText({ browser: 'chrome', minVersion: 120 }), 'Chrome, from version 120');
  assert.equal(whenText({ browser: 'chrome', minVersion: 120, maxVersion: 130 }), 'Chrome, versions 120 to 130');
  assert.equal(layoutName({ kind: 'other', via: 'Betaflight' }), 'Other (Betaflight)');
  assert.equal(mappingLabel({ kind: 'usb' }, { when: {} }), 'USB · Any browser');
  assert.equal(channelText({ channel: 4 }, 8), 'Axis 5');
  assert.equal(channelText({ channel: 9, sign: -1 }, 8), 'Button 2, inverted');
  assert.equal(channelText({ channel: 9, hat: 'x' }, 10), 'Axis 10 ←→');
});

test('action groups: the sticks, then each aircraft\'s switches, every action named', () => {
  for (const n of CONTROL_NAMES) assert.equal(actionGroup(n), 'sticks');
  assert.deepEqual(ACTION_GROUPS.map((g) => g.key), ['sticks', ...AUX_GROUP_NAMES]);
  for (const { key, names } of ACTION_GROUPS) {
    assert.ok(actionGroupName(key), key);
    for (const n of names) {
      assert.equal(actionGroup(n), key, n);
      assert.ok(actionName(n), n);
    }
  }
  assert.deepEqual(Object.keys(TYPE_ICON).sort(), ['flightstick', 'gamepad', 'radio', 'wheel', 'yoke']);
});
