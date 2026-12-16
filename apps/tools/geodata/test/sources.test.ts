import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boxesIntersect, compareTileSources, isRecommended, parseBBoxes, parseResolutionM, pointInBBoxes, policyFor,
  publicSource, regionBBoxes, regionSpecificity, toTileSources, type SourceRecord,
} from '../src/sources.ts';

test('parseBBoxes: "w s e n" boxes split by ";", bad ones dropped', () => {
  assert.deepEqual(parseBBoxes('-73.5 41.2 -69.9 42.9; -80,40,-79,41'), [[-73.5, 41.2, -69.9, 42.9], [-80, 40, -79, 41]]);
  assert.deepEqual(parseBBoxes('1 2 3; x y z w; 1 2 3 4'), [[1, 2, 3, 4]]);
  assert.equal(parseBBoxes('nonsense'), null);
  assert.equal(parseBBoxes(''), null);
  assert.equal(parseBBoxes(null), null);
});

test('regionBBoxes: a known region, its country for an unknown state, else none', () => {
  assert.deepEqual(regionBBoxes('CA-ON'), [[-95.4, 41.5, -74.2, 57.0]]);
  assert.deepEqual(regionBBoxes('CA-XX'), regionBBoxes('CA'));
  assert.equal(regionBBoxes('ZZ'), null);
  assert.equal(regionBBoxes(undefined), null);
  assert.equal(regionBBoxes('toString'), null); // not something on Object.prototype
});

test('pointInBBoxes and boxesIntersect: no boxes means everywhere', () => {
  const boxes: [number, number, number, number][] = [[-73.5, 41.2, -69.9, 42.9]];
  assert.equal(pointInBBoxes(boxes, 42.36, -71.0), true);
  assert.equal(pointInBBoxes(boxes, 40.7, -74.0), false);
  assert.equal(pointInBBoxes(null, 0, 0), true);
  assert.equal(boxesIntersect(boxes, [-71.5, 42, -71, 42.5]), true);
  assert.equal(boxesIntersect(boxes, [-75, 40, -74, 41]), false);
  assert.equal(boxesIntersect(boxes, [-69.9, 42.9, -69, 43.5]), true); // touching counts
  assert.equal(boxesIntersect(null, [0, 0, 1, 1]), true);
});

test('policyFor and isRecommended: what automated downloading a source may do', () => {
  assert.equal(policyFor('no').level, 'blocked');
  assert.equal(policyFor('tool_only').cap, 0);
  assert.deepEqual([policyFor('yes').level, policyFor('yes').conc], ['ok', 6]);
  assert.equal(policyFor('yes_fair_use').cap, 25000);
  assert.equal(policyFor('limited_fair_use').level, 'caution');
  assert.deepEqual(policyFor(null), policyFor('unknown'));
  assert.equal(policyFor('key_required').cap, 20000);
  assert.equal(isRecommended({ commercial_redistribution: 'yes', automated_download: 'yes' }), true);
  assert.equal(isRecommended({ commercial_redistribution: 'yes', automated_download: 'no' }), false);
  assert.equal(isRecommended({ commercial_redistribution: 'yes', automated_download: 'yes', pipeline_role: 'avoid' }), false);
  assert.equal(isRecommended({ automated_download: 'yes' }), false); // redistribution unknown
});

test('parseResolutionM and regionSpecificity', () => {
  assert.equal(parseResolutionM(0.3), 0.3);
  assert.equal(parseResolutionM('0.15'), 0.15);
  assert.equal(parseResolutionM('0.3-1.0'), 0.3);
  assert.equal(parseResolutionM('about 10 m'), 10);
  assert.equal(parseResolutionM(null), 9999);
  assert.equal(regionSpecificity('US-MA'), 0);
  assert.equal(regionSpecificity('fr'), 1);
  assert.equal(regionSpecificity('WORLD'), 2);
  assert.equal(regionSpecificity(''), 2);
});

const row = (over: Partial<SourceRecord>): SourceRecord =>
  ({ id: 'x', name: 'X', kind: '', coverage: '', licence: '', sample_type: 'xyz', sample_url: 'https://t.test/{z}/{x}/{y}', ...over }) as SourceRecord;

test('compareTileSources and toTileSources: recommended, imagery, local, sharp, deep first', () => {
  const rows = [
    row({ id: 'world', name: 'World', region: 'WORLD', resolution_m: '0.5', commercial_redistribution: 'yes', automated_download: 'yes' }),
    row({ id: 'ma', name: 'Massachusetts', region: 'US-MA', resolution_m: '0.15', commercial_redistribution: 'yes', automated_download: 'yes' }),
    row({ id: 'dem', name: 'Terrain', sample_type: 'terrarium', commercial_redistribution: 'yes', automated_download: 'yes' }),
    row({ id: 'notRecommended', name: 'Closed', region: 'US-MA', resolution_m: '0.05', automated_download: 'no' }),
    row({ id: 'noUrl', sample_url: null }),
    row({ id: 'notTiles', sample_type: 'download' }),
    row({ id: 'wms', name: 'Wms', sample_type: 'wms', region: 'US', commercial_redistribution: 'yes', automated_download: 'yes' }),
  ];
  const sources = toTileSources(rows);
  assert.deepEqual(sources.map((s) => s.id), ['ma', 'wms', 'world', 'dem', 'notRecommended']);
  const byId = Object.fromEntries(sources.map((s) => [s.id, s]));
  assert.deepEqual([byId.dem.type, byId.dem.kind, byId.dem.sourceKind, byId.dem.maxZoom], ['xyz', 'terrarium', 'dem', 15]);
  assert.deepEqual([byId.wms.type, byId.wms.maxZoom], ['wms', 17]);
  assert.equal(byId.ma.maxZoom, 19);
  assert.deepEqual(byId.wms.bboxes, regionBBoxes('US'));
  assert.equal(byId.notRecommended.policy.level, 'blocked');
  // Ties fall to the deepest zoom, then the name.
  const base = { recommended: true, sourceKind: 'imagery', region: 'US', resolution_m: '1' };
  assert.ok(compareTileSources({ ...base, maxZoom: 20, name: 'B' }, { ...base, maxZoom: 18, name: 'A' }) < 0);
  assert.ok(compareTileSources({ ...base, maxZoom: 18, name: 'A' }, { ...base, maxZoom: 18, name: 'B' }) < 0);
});

test('publicSource: everything but the URL, which may carry a key', () => {
  const [s] = toTileSources([row({ id: 'keyed', sample_url: 'https://t.test/{z}/{x}/{y}?key=secret' })]);
  const pub = publicSource(s);
  assert.equal('url' in pub, false);
  assert.equal(pub.id, 'keyed');
});
