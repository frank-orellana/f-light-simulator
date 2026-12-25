import assert from 'node:assert/strict';
import { test } from 'node:test';
import { devFeatureDefines, devFeaturesOf } from '../devFeatures.ts';

test('a preview build has no developer features unless asked', () => {
  assert.deepEqual(devFeaturesOf([]), []);
  assert.ok(Object.values(devFeatureDefines(undefined)).every((v) => v === 'false'));
  assert.ok(Object.values(devFeatureDefines(devFeaturesOf(['--dev']).join())).every((v) => v === 'true'));
  const one = devFeatureDefines(devFeaturesOf(['--drafts']).join());
  assert.deepEqual(Object.entries(one).filter(([, v]) => v === 'true').map(([k]) => k), ['import.meta.env.DEV_DRAFTS']);
  assert.throws(() => devFeaturesOf(['--draft']), /Unknown developer feature/);
});
