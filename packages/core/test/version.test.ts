import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildLabel, readVersion } from '../src/version.ts';

test('a version says its release, build number, commit and changes not committed', () => {
  assert.deepEqual(readVersion('0.2.0+2036.752fa451'), { release: '0.2.0', build: 2036, commit: '752fa451', dirty: false });
  assert.deepEqual(readVersion('0.2.0+2036.752fa451.dirty.a1b2c3'), { release: '0.2.0', build: 2036, commit: '752fa451', dirty: true });
  assert.deepEqual(readVersion('0.2.0+7520000'), { release: '0.2.0', commit: '7520000', dirty: false }); // from before build numbers
  assert.deepEqual(readVersion('0.2.0'), { release: '0.2.0', dirty: false });
  assert.deepEqual(['0.2.0+2036.752fa451', '0.2.0+2036.752fa451.dirty.a1b2c3', '0.2.0'].map(buildLabel), ['2036', '2036*', '']);
});
