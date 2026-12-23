import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contentCatalogue, filterContent, type CatalogueInput, type ContentFilter } from '../src/contentCatalogue.ts';

const place = (slug: string, more: Partial<CatalogueInput['places'][number]> = {}) =>
  ({ slug, name: slug.toUpperCase(), version: 2, status: 'upToDate', shippable: true, reasons: [], totalBytes: 50, bundleIn: [], ...more });
const live = (slug: string, version = 2) =>
  ({ id: slug, slug, name: slug.toUpperCase(), kind: 'airport' as const, lat: 0, lon: 0, version, path: '', bytes: 40, shippable: true, bundleIn: ['web' as const] });
const track = (id: string, map: string, more: Partial<CatalogueInput['tracks'][number]> = {}) =>
  ({ id, map, draft: false, released: true, stale: false, complete: true, objects: 0, ...more });

const rows = contentCatalogue({
  places: [
    place('same', { bundleIn: ['quest'] }), place('newer', { version: 3 }), place('rebuilt', { status: 'newer' }), place('local'),
    place('idea', { version: null, status: 'notBuilt', shippable: null, totalBytes: 0 }),
    place('elsewhere', { version: null, status: 'notBuilt', shippable: null, totalBytes: 0 }),
    place('closed', { shippable: false, reasons: ['no licence'], status: 'oldBuilder' }),
  ],
  released: [live('same'), live('newer'), live('rebuilt'), live('elsewhere'), live('only-live')],
  maps: [{ id: 'town', name: 'Town', objects: 3 }, { id: 'same', name: 'x', objects: 0 }],
  tracks: [
    track('kart', 'town'), track('fresh', 'local', { draft: true, released: false, complete: false }),
    track('edited', 'same', { draft: true, stale: true, objects: 2 }), track('shut', 'closed'), track('lost', 'nowhere'),
  ],
});
const row = (key: string) => rows.find((r) => r.key === key)!;
const codes = (key: string) => row(key).blockers.map((b) => b.code);
const all: ContentFilter = { show: 'all', type: '', target: '', query: '', focus: '' };
const keys = (f: Partial<ContentFilter>) => filterContent(rows, { ...all, ...f }).map((r) => r.key).sort();

test('states compare the working copy with what the game ships', () => {
  const states = Object.fromEntries(rows.filter((r) => r.type === 'place').map((r) => [r.id, r.state]));
  assert.deepEqual(states, {
    same: 'released', newer: 'changes', rebuilt: 'changes', local: 'draft', idea: 'notBuilt',
    elsewhere: 'released', closed: 'draft', 'only-live': 'released', town: 'released',
  });
  assert.equal(row('place:elsewhere').bytes, 40, 'released from another computer: its released size');
  assert.deepEqual([row('race:kart').state, row('race:fresh').state, row('race:edited').state], ['released', 'draft', 'changes']);
  assert.equal(new Set(rows.map((r) => r.key)).size, rows.length, 'one row an item, also for a hand-made map with a place');
});

test('what a race needs, and what stands in its way', () => {
  assert.deepEqual(row('race:kart').requires, ['place:town', 'scenery:town']);
  assert.deepEqual(row('race:edited').requires, ['place:same']);
  assert.deepEqual(codes('race:kart'), []);
  assert.deepEqual(codes('race:fresh'), ['incomplete', 'placeUnreleased']);
  assert.deepEqual(codes('race:edited'), ['conflict']);
  assert.deepEqual(codes('race:shut'), ['placeUnreleased', 'placeLicence']);
  assert.deepEqual(codes('race:lost'), ['placeUnreleased']);
  assert.deepEqual(row('place:closed').blockers, [{ code: 'licence', detail: 'no licence' }, { code: 'oldBuild' }]);
});

test('filters add up; a focus keeps the item, what it needs and what needs it', () => {
  assert.equal(keys({}).length, rows.length);
  assert.deepEqual(keys({ show: 'unpublished', type: 'race' }), ['race:edited', 'race:fresh']);
  assert.deepEqual(keys({ show: 'blocked', type: 'place' }), ['place:closed']);
  assert.deepEqual(keys({ target: 'quest' }), ['place:same', 'place:town', 'race:kart', 'scenery:town']);
  assert.deepEqual(keys({ query: ' TOWN ' }), ['place:town', 'race:kart', 'scenery:town']);
  assert.deepEqual(keys({ focus: 'race:kart' }), ['place:town', 'race:kart', 'scenery:town']);
  assert.deepEqual(keys({ focus: 'place:same' }), ['place:same', 'race:edited']);
  assert.deepEqual(keys({ focus: 'race:kart', show: 'unpublished' }), []);
  assert.deepEqual(keys({ focus: 'race:gone' }), []);
});

test('a map draft on a real place keeps the released layer and flags stale edits', () => {
  const data = contentCatalogue({
    places: [place('real', { version: 1 })], released: [live('real')], maps: [], tracks: [],
    layers: [{ id: 'real', objects: 0, draft: true, released: true, stale: true }],
  });
  assert.deepEqual(data[0].blockers, [{ code: 'oldBuild' }]);
  assert.deepEqual(data[1].bundleIn, ['web']);
  assert.equal(data[1].state, 'changes');
  assert.deepEqual(data[1].blockers, [{ code: 'conflict' }]);
});
