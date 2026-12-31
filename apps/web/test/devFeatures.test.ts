import assert from 'node:assert/strict';
import { test } from 'node:test';
import { devFeatureDefines, devFeaturesOf } from '../devFeatures.ts';
import { TEST_API, TEST_STORE } from '../testServers.ts';

test('a preview build has no developer features unless asked', () => {
  assert.deepEqual(devFeaturesOf([]), []);
  assert.ok(Object.values(devFeatureDefines(undefined)).every((v) => v === 'false'));
  assert.ok(Object.values(devFeatureDefines(devFeaturesOf(['--dev']).join())).every((v) => v === 'true'));
  const one = devFeatureDefines(devFeaturesOf(['--drafts']).join());
  assert.deepEqual(Object.entries(one).filter(([, v]) => v === 'true').map(([k]) => k), ['import.meta.env.DEV_DRAFTS']);
  assert.throws(() => devFeaturesOf(['--draft']), /Unknown developer feature/);
});

test('the players\' app and the site have no developer feature, whatever the environment asks for; the test app has', async (t) => {
  const before = { ...process.env };
  t.after(() => { process.env = before; });
  process.env.F_LIGHT_DEV_FEATURES = 'drafts';
  delete process.env.VITE_API_URL;
  delete process.env.VITE_PLACES_BASE_URL;
  for (const [channel, drafts] of [['', 'false'], ['test', 'true']]) {
    process.env.F_LIGHT_APP_BUILD = channel;
    const { default: config } = await import(`../vite.config.ts?${channel}`) as typeof import('../vite.config.ts');
    for (const mode of ['android', 'offline']) assert.equal(config({ command: 'build', mode }).define?.['import.meta.env.DEV_DRAFTS'], drafts, `${mode} ${channel}`);
    // Accounts: in the players' app, not in the test builds for now.
    assert.equal(config({ command: 'build', mode: 'android' }).define?.['import.meta.env.NO_ACCOUNTS'], String(channel === 'test'));
    assert.equal(config({ command: 'build', mode: 'production' }).define?.['import.meta.env.DEV_DRAFTS'], undefined);
    // The hosted site's test channel: always the test apps' features and servers.
    const { define = {} } = config({ command: 'build', mode: 'test' });
    assert.deepEqual([define['import.meta.env.DEV_DRAFTS'], define['import.meta.env.DEV_FLIGHT_LOG'], define['import.meta.env.DEV_VR']], ['true', 'true', 'false']);
    assert.equal(define['import.meta.env.NO_ACCOUNTS'], 'true');
    assert.deepEqual([define['import.meta.env.VITE_API_URL'], define['import.meta.env.VITE_PLACES_BASE_URL']], [TEST_API, TEST_STORE].map((url) => JSON.stringify(url)));
  }
});
