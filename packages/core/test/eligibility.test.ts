import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACCOUNT_AGES, eligibleForAccount } from '../src/eligibility.ts';

test('registration accepts each configured market at its threshold and fails closed on invalid bands', () => {
  assert.equal(Object.keys(ACCOUNT_AGES).length, 28);
  for (const [country, minimum] of Object.entries(ACCOUNT_AGES)) {
    assert.equal(eligibleForAccount(country, minimum - 1), false);
    assert.equal(eligibleForAccount(country, minimum), true);
    assert.equal(eligibleForAccount(country, 16), true);
  }
  for (const invalid of [null, '16', 13.5, 17, NaN]) assert.equal(eligibleForAccount('US', invalid), false);
  assert.equal(eligibleForAccount('unknown', 16), false);
});
