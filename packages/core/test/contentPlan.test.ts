import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { contentBundlePlan, placeItems, resolveContent, type ContentItem, type ContentKey } from '../src/contentPlan.ts';
import { BUILD_TARGETS, type PlaceIndex } from '../src/place.ts';
import { bundlePlan } from '../src/placeBundles.ts';

const index: PlaceIndex = JSON.parse(readFileSync(new URL('../../../apps/web/public/places/index.json', import.meta.url), 'utf8'));
const item = (key: ContentKey, requires: ContentItem[] = []): ContentItem => ({
  key, requires, bytes: 10, version: 1, shippable: true, bundleIn: [],
});
const asset = item('asset:tree');
const props = item('raceScenery:forest', [asset]);
const [place] = placeItems(index);
const a = item('race:a', [place, props]);
const b = item('race:b', [place, asset]);

test('place-only plans agree with current packaging for all targets', () => {
  for (const target of BUILD_TARGETS) {
    const old = bundlePlan(index, target);
    const plan = contentBundlePlan(index, [], target);
    assert.equal(plan.bytes, old.bytes);
    assert.deepEqual(plan.ordered.map(r => r.key), old.places.map(p => 'place:' + p.slug));
    assert.equal(plan.problems.length, old.problems.length);
  }
});

test('two offline races pull the same online place and tree once and respect the combined budget', () => {
  const places = { ...index, places: [{ ...index.places[0], bundleIn: [], shippable: true }] };
  const plan = contentBundlePlan(places, [asset, props, { ...a, bundleIn: ['android'] },
    { ...b, bundleIn: ['android'] }], 'android', place.bytes + 39);
  assert.deepEqual(plan.inferred.map(i => i.key), [place.key, asset.key, props.key]);
  assert.equal(plan.bytes, place.bytes + 40);
  assert.deepEqual(plan.problems, ['android: over budget by 1 bytes']);
  assert.deepEqual(places.places[0].bundleIn, []);
});

test('every build plan refuses a place over its share, one a race brings along too', () => {
  const MB = 1024 * 1024;
  const sized = (mb: number) => ({ ...index, places: [{ ...index.places[0], bytes: mb * MB, bundleIn: ['desktop' as const] }] });
  assert.deepEqual(contentBundlePlan(sized(39), [], 'desktop').problems, []);
  assert.deepEqual(contentBundlePlan(sized(41), [], 'desktop').problems, [`${place.key}: 41.0 MB, over the 40 MB a place may take in the desktop build`]);
  const race = { ...item('race:c', [place]), bundleIn: ['android' as const] };
  assert.deepEqual(contentBundlePlan(sized(39), [race], 'android').problems, [`${place.key}: 39.0 MB, over the 15 MB a place may take in the android build`]);
});

test('cached parent still needs an updated dependency', () => {
  const plan = resolveContent([props, asset], [props], [props, { ...asset, version: 0 }]);
  assert.deepEqual(plan.needed, [asset]);
  assert.equal(plan.bytes, 10);
  assert.deepEqual(plan.problems, []);
});

test('report conflicts on already visited nodes, missing, duplicate, blocked and cyclic requirements', () => {
  const plan = resolveContent([a, b, props, props, { ...asset, shippable: false, requires: [props] }],
    [a, b, { ...asset, version: 2 }]);
  for (const pattern of [/needs v2/, /missing/, /duplicate/, /distribution blocked/, /cycle/]) {
    assert.match(plan.problems.join(), pattern);
  }
});
