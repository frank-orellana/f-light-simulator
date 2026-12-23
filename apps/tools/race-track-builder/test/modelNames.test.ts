import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODELS } from '../../../../packages/core/src/model/models.ts';
import { es } from '../src/i18n/modelNames.es.ts';

test('every built-in model has a Spanish name, and no two share one', () => {
  assert.deepEqual(Object.keys(es).sort(), MODELS.map((m) => m.id).sort());
  assert.equal(new Set(Object.values(es)).size, MODELS.length);
});
