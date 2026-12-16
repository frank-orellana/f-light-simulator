import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AUX_GROUP_NAMES } from '@f-light/core/auxGroups';
import { CONTROL_NAMES } from '@f-light/core/input';
import { ACTION_GROUPS, actionGroup, actionGroupName, actionName, meter, TYPE_ICON } from '../src/ui.ts';

test('meter: axes grow from the middle, buttons from the left, clamped to -1..1', () => {
  assert.deepEqual(meter(0, false), { left: '50%', width: '2%' }); // still a sliver at rest
  assert.deepEqual(meter(1, false), { left: '50%', width: '50%' });
  assert.deepEqual(meter(-0.5, false), { left: '25%', width: '25%' });
  assert.deepEqual(meter(-3, false), { left: '0%', width: '50%' });
  assert.deepEqual(meter(0.5, true), { left: '0%', width: '50%' });
  assert.deepEqual(meter(-1, true), { left: '0%', width: '0%' });
  assert.deepEqual(meter(7, true), { left: '0%', width: '100%' });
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
