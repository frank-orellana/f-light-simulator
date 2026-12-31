import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

registerHooks({ resolve: (id, context, next) => next(id === './device' ? './device.ts' : id, context) });
const { createKeptMaps } = await import('../src/platform/keptMaps.ts');

/** Three stores, as the game has, and a flight on a map: what it loads is put in each. */
function setUp(most: number) {
  const maps = createKeptMaps(() => most), left: string[] = [];
  const places = maps.store<object>(), trees = maps.store<object>(), photos = maps.store<string>((address) => { left.push(address); });
  const load = (map: string) => {
    if (places.get(`${map}@1`)) return false;
    places.set(map, `${map}@1`, {});
    trees.set(map, `${map}/trees.bin`, {});
    photos.set(map, `blob:${map}`, `blob:${map}`);
    return true;
  };
  return { maps, places, trees, left, load, fly: (map: string) => { const read = load(map); maps.fly(map); return read; } };
}

test('the last maps are kept, and one flown again is not read again', () => {
  const { fly } = setUp(3);
  assert.deepEqual(['a', 'b', 'c', 'a', 'b', 'c'].map(fly), [true, true, true, false, false, false]);
});

test('past the most, the map unused for longest goes from every store, its photos let go', () => {
  const { fly, left, places, trees } = setUp(3);
  for (const map of ['a', 'b', 'c', 'a', 'd']) fly(map); // b is the one unused for longest
  assert.deepEqual(left, ['blob:b']);
  assert.equal(places.get('b@1'), undefined);
  assert.equal(trees.get('b/trees.bin'), undefined);
  assert.ok(trees.get('a/trees.bin') && trees.get('c/trees.bin'));
  assert.equal(fly('b'), true);
});

test('the map flown stays, whatever is looked at in the menu', () => {
  const { fly, load, left } = setUp(2);
  fly('a');
  for (const map of ['b', 'c', 'd']) load(map);
  assert.deepEqual(left, ['blob:b', 'blob:c']);
  assert.equal(load('a'), false);
});

test('a version of a map goes with the others of it, and what comes in late goes too', () => {
  const { maps, fly, places, left } = setUp(2);
  fly('a');
  places.set('a', 'a@2', {});
  fly('b');
  fly('c');
  assert.equal(places.get('a@2'), undefined);
  maps.store<string>((address) => { left.push(address); }).set('a', 'late', 'late'); // a's last photo, once a had gone
  fly('d');
  fly('e');
  assert.ok(left.includes('late'));
});

test('a map on its way to a flight stays, though photos of one left meanwhile still come in', async () => {
  const { maps, fly, load, left } = setUp(2), photos = maps.store<string>((address) => { left.push(address); });
  fly('a');
  let bIn!: () => void, cIn!: () => void;
  const b = maps.whileLoading('b', new Promise<void>((done) => { bIn = done; })); // begun, then left for c
  photos.set('b', 'b1', 'b1');
  const c = maps.whileLoading('c', new Promise<void>((done) => { cIn = done; }));
  photos.set('c', 'c1', 'c1');
  photos.set('b', 'b2', 'b2');
  assert.equal(left.length, 0);
  bIn();
  await b;
  assert.deepEqual(left, ['b1', 'b2']); // b is over: it goes, not c
  photos.set('c', 'c2', 'c2');
  maps.fly('c');
  cIn();
  await c;
  load('d');
  assert.ok(!left.includes('c1') && !left.includes('c2'));
});

test('a map loaded anew is forgotten at once', () => {
  const { fly, places } = setUp(3);
  fly('a');
  places.drop('a');
  assert.equal(places.get('a@1'), undefined);
});
