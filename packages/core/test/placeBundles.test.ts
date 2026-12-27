import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BUILD_TARGETS, INDEX_SCHEMA, type BuildTarget, type PlaceIndex, type PlaceIndexEntry, type PlaceManifest } from '../src/place.ts';
import { BUNDLE_BUDGET_BYTES, bundledIndex, bundleMarkProblems, bundlePlan, placeBudgetMb, placeFolder } from '../src/placeBundles.ts';

const MB = 1024 * 1024;
const entry = (slug: string, bundleIn: BuildTarget[], bytes = 5 * MB, shippable = true): PlaceIndexEntry => ({
  id: `airport:${slug}`, slug, name: slug, kind: 'airport', lat: 42, lon: -70, version: 1,
  path: `${slug}/place.json`, bytes, shippable, bundleIn,
});
const index = (...places: PlaceIndexEntry[]): PlaceIndex => ({ schema: INDEX_SCHEMA, generated: '2026-12-21T00:00:00Z', places });

test('a build packs only the places that name it, and leaves the rest online', () => {
  const idx = index(entry('kowd', ['web', 'android', 'quest']), entry('kbos', ['quest']), entry('ktvl', []));
  const android = bundlePlan(idx, 'android');
  assert.deepEqual(android.places.map((p) => p.slug), ['kowd']);
  assert.deepEqual(android.left.map((p) => p.slug), ['kbos', 'ktvl']);
  assert.equal(android.bytes, 5 * MB);
  assert.deepEqual(android.problems, []);
  assert.deepEqual(bundlePlan(idx, 'quest').places.map((p) => p.slug), ['kowd', 'kbos']);
  assert.deepEqual(bundlePlan(idx, 'steam').places, []);
  assert.deepEqual(bundledIndex(idx, 'android'), { ...idx, places: [idx.places[0]] });
});

test('a build over its budget, or bundling a place that may not ship, is refused', () => {
  const big = index(entry('kbos', ['web'], BUNDLE_BUDGET_BYTES.web + 1));
  assert.match(bundlePlan(big, 'web').problems.join(), /over its 50 MB budget/);
  assert.deepEqual(bundlePlan(big, 'web', 0).problems, [], 'a budget of 0 means no limit');
  const draft = index(entry('draft', ['android'], MB, false));
  assert.match(bundlePlan(draft, 'web').problems.join(), /draft: not shippable/, 'whatever the target');
  assert.deepEqual(bundleMarkProblems(index(entry('draft', [], MB, false))), [], 'online only is fine');
});

test('each place keeps to its own budget: 15 MB with a web, phone or Quest build, 40 with only the desktop or Steam', () => {
  assert.equal(placeBudgetMb(['web']), 15);
  assert.equal(placeBudgetMb(['desktop', 'quest']), 15);
  assert.equal(placeBudgetMb(['desktop', 'steam']), 40);
  const sharp = index(entry('kbos', ['desktop', 'steam'], 39 * MB), entry('kowd', ['desktop', 'android'], 16 * MB));
  assert.deepEqual(bundlePlan(sharp, 'steam').problems, []);
  assert.deepEqual(bundlePlan(sharp, 'desktop').problems, ['kowd: 16.0 MB, over the 15 MB a place it is bundled with may take']);
  assert.match(bundlePlan(index(entry('kbos', ['steam'], 41 * MB)), 'steam').problems.join(), /kbos: 41\.0 MB, over the 40 MB/);
  assert.deepEqual(bundlePlan(sharp, 'desktop', 0).problems, [], 'no limit');
});

test('bundleIn marks are checked: known targets, each once, and the index schema', () => {
  const odd = index({ ...entry('kowd', ['web', 'web']) }, { ...entry('kbos', ['switch' as BuildTarget]) });
  assert.deepEqual(bundleMarkProblems(odd), ['kowd: a build target listed twice', 'kbos: no build target switch']);
  const missing = { ...entry('mslp', []) } as Partial<PlaceIndexEntry>;
  delete missing.bundleIn;
  assert.deepEqual(bundleMarkProblems({ ...index(missing as PlaceIndexEntry), schema: 1 }), [
    `index schema 1, expected ${INDEX_SCHEMA}`, 'mslp: no bundleIn list',
  ]);
  assert.throws(() => bundlePlan(index(), 'switch' as BuildTarget), /no build target/);
});

test('a place folder comes from its index path, never from outside places/', () => {
  assert.equal(placeFolder(entry('kowd', [])), 'kowd');
  assert.throws(() => placeFolder({ slug: 'x', path: '../maps/x/place.json' }), /not <folder>\/place.json/);
  assert.throws(() => placeFolder({ slug: 'x', path: 'x/v2.json' }));
  assert.match(bundlePlan(index({ ...entry('x', ['web']), path: '../x/place.json' }), 'web').problems.join(), /x: index path/);
});

test('bundling rejects a shared folder and invalid size before it can prune any place', () => {
  const kept = entry('kept', ['web']);
  const excluded = { ...entry('excluded', [], -1), path: kept.path };
  assert.deepEqual(bundlePlan(index(kept, excluded), 'web').problems, [
    'excluded: invalid size in bytes', 'kept: place folder listed twice',
  ]);
});

test('every build target has a budget', () => {
  for (const t of BUILD_TARGETS) assert.ok(BUNDLE_BUDGET_BYTES[t] > 0, t);
});

test('the places the game ships fit every build, and the index says what each place.json says', () => {
  const places = new URL('../../../apps/web/public/places/', import.meta.url);
  const shipped = JSON.parse(readFileSync(new URL('index.json', places), 'utf8')) as PlaceIndex;
  for (const t of BUILD_TARGETS) assert.deepEqual(bundlePlan(shipped, t).problems, [], t);
  for (const p of shipped.places) {
    const m = JSON.parse(readFileSync(new URL(p.path, places), 'utf8')) as PlaceManifest;
    assert.deepEqual(p.bundleIn, m.bundleIn, p.slug);
  }
});
