import assert from 'node:assert/strict';
import { test } from 'node:test';
import { goesWithAccount } from '../src/platform/bugContact.ts';

test('a bug report goes with the session only while the player who ticked "Contact me" is signed in', async () => {
  assert.equal(await goesWithAccount('amelia', async () => ({ id: 'amelia' })), true);
  assert.equal(await goesWithAccount('amelia', async () => ({ id: 'bessie' })), false);
  assert.equal(await goesWithAccount('amelia', async () => null), false);
  assert.equal(await goesWithAccount('amelia', async () => undefined), undefined); // offline: later
});

test('without the tick, a bug report does not even ask who is signed in', async () => {
  assert.equal(await goesWithAccount(undefined, () => assert.fail('asked')), false);
});
