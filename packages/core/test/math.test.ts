import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeQuat } from '../src/math.ts';

test('quaternion normalization uses the identity for zero and preserves nonzero rotations', () => {
  assert.deepEqual(normalizeQuat([0, 0, 0, 0]), [0, 0, 0, 1]);
  assert.deepEqual(normalizeQuat([0, 3, 0, 4]), [0, 0.6, 0, 0.8]);
});
