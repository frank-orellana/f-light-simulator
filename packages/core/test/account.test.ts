import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultDisplayName, isEmailLike, normalizeHandle, suggestHandleFromName,
  validateDisplayName, validateHandle,
} from '../src/account.ts';

test('handle normalization and validation enforce length, charset, and reserved words', () => {
  assert.equal(normalizeHandle(' @Ace_Pilot '), 'ace_pilot');
  assert.deepEqual(validateHandle('@Ace_01'), { ok: true, handle: 'ace_01' });
  assert.deepEqual(validateHandle('ab'), { ok: false, error: 'too_short' });
  assert.deepEqual(validateHandle('a'.repeat(25)), { ok: false, error: 'too_long' });
  assert.deepEqual(validateHandle('_leading'), { ok: false, error: 'invalid_chars' });
  assert.deepEqual(validateHandle('trailing_'), { ok: false, error: 'invalid_chars' });
  assert.deepEqual(validateHandle('double__under'), { ok: false, error: 'invalid_chars' });
  assert.deepEqual(validateHandle('bad-dash'), { ok: false, error: 'invalid_chars' });
  assert.deepEqual(validateHandle('Admin'), { ok: false, error: 'reserved' });
});

test('display name validation trims whitespace and rejects empty/control/overlong values', () => {
  assert.deepEqual(validateDisplayName('  Maverick   RC  '), { ok: true, name: 'Maverick RC' });
  assert.deepEqual(validateDisplayName('   '), { ok: false, error: 'empty' });
  assert.deepEqual(validateDisplayName('a'.repeat(33)), { ok: false, error: 'too_long' });
  assert.deepEqual(validateDisplayName('bad\nname'), { ok: false, error: 'invalid_chars' });
});

test('email detection and default display name avoid exposing email addresses', () => {
  assert.equal(isEmailLike('pilot@example.com'), true);
  assert.equal(isEmailLike('Maverick RC'), false);
  assert.equal(defaultDisplayName(), 'Pilot');
  assert.equal(defaultDisplayName('42a9-!'), 'Pilot 42a9');
  assert.equal(suggestHandleFromName('Maverick RC!'), 'maverick_rc');
  assert.equal(suggestHandleFromName('José Piloto'), 'jose_piloto');
  assert.equal(suggestHandleFromName('pilot@example.com'), null);
  assert.equal(suggestHandleFromName('Admin'), null);
});
