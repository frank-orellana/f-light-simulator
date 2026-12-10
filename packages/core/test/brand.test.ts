import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GENERIC, showsLicensedName } from '../src/brand.ts';

test('licensed names stay dormant: generic unless licensed, on file and allowed', () => {
  const licensed = { status: 'licensed' as const, licenseRef: 'x.pdf', licensedNameKey: 'k' };
  assert.equal(showsLicensedName(GENERIC, true), false);
  assert.equal(showsLicensedName(licensed), false); // the flag is off
  assert.equal(showsLicensedName(licensed, true), true);
  assert.equal(showsLicensedName({ status: 'licensed', licensedNameKey: 'k' }, true), false); // no licence
});
