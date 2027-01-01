import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SETTLE_MS, STUCK_MS, stuckError } from '../src/dev/benchStuck.ts';

test('a scene that settles neither before nor after its work is measured is slow, not stuck', () => {
  assert.ok(STUCK_MS >= 2 * SETTLE_MS + 30_000);
});

test('a stuck benchmark says what it did, what it waited for, whether frames came, and each error once', () => {
  const where = { doing: 'woods: settling', seconds: 41, lacks: ['3 tiles', '12 builds'], frames: 210, sinceFrame: 0.1, errors: ['boom'] };
  assert.equal(stuckError('woods, 1 of 3', where, ['boom', 'bang']),
    'stuck: no news for 240 s, last "woods, 1 of 3"; woods: settling for 41 s; waited for: 3 tiles, 12 builds; 210 frames drawn, the last 0.1 s ago; errors: boom | bang');
  assert.match(stuckError('loading', undefined, []), /had not begun.*no errors$/);
});
