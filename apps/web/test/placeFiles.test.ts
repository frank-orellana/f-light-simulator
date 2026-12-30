import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { beforeEach, test, type TestContext } from 'node:test';
import type { ResolvedPlaceEntry } from '../src/platform/places.ts';

const contents = new Map<string, Map<string, Response>>();
const local = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (k: string) => local.get(k) ?? null, setItem: (k: string, v: string) => { local.set(k, v); },
} });
Object.defineProperty(globalThis, 'caches', { configurable: true, value: {
  open: async (name: string) => {
    if (!contents.has(name)) contents.set(name, new Map());
    const files = contents.get(name)!;
    return {
      match: async (k: string) => files.get(k)?.clone(),
      put: async (k: string, r: Response) => { files.set(k, r); },
      delete: async (k: string) => files.delete(k),
    };
  },
  delete: async (name: string) => contents.delete(name),
} });

const server = new Map<string, string>();
let requests: string[] = [], offline = false;
globalThis.fetch = (async (url: string) => {
  requests.push(url);
  if (offline) throw new Error('offline');
  const body = server.get(url);
  return new Response(body ?? '', { status: body === undefined ? 404 : 200, headers: url.endsWith('.webp') ? { 'content-type': 'image/webp' } : {} });
}) as typeof fetch;

/** Puts a version of a place on the server. */
function publish(slug: string, version: number, bytes = 10): ResolvedPlaceEntry {
  const files = ['terrain.bin', 'near.jpg'].map((path) => {
    const body = `${slug} ${version} ${path}`;
    server.set(`far/${slug}/${path}`, body);
    return { path, bytes: body.length, sha256: createHash('sha256').update(body).digest('hex') };
  });
  server.set(`far/${slug}/place.json`, JSON.stringify({ version, files }));
  return { slug, version, bytes, name: slug, manifestUrl: `far/${slug}/place.json`, basePath: `far/${slug}`, origin: 'remote' } as ResolvedPlaceEntry;
}
let n = 0;
const load = async () => await import(`../src/platform/placeFiles.ts?${n++}`) as typeof import('../src/platform/placeFiles.ts');
const text = async (r: Promise<Response>) => (await r).text();
beforeEach(() => { contents.clear(); local.clear(); server.clear(); requests = []; offline = false; });

test('a kept place is read without a connection, also after the game is opened again', async () => {
  const entry = publish('a', 1);
  const files = await load();
  const parts: number[] = [];
  await files.usePlace(entry);
  assert.equal(files.isKept('a'), false);
  await files.keepPlace(entry, (part) => { parts.push(part); });
  assert.equal(parts.at(-1), 1);
  offline = true;
  const again = await load();
  assert.ok(again.isKept('a'));
  await again.usePlace(again.storedPlaces.value[0].entry);
  assert.equal(await text(again.placeFetch('far/a/near.jpg')), 'a 1 near.jpg');
  await assert.rejects(again.placeFetch('places/other.bin'), /offline/);
});

test('a kept place has its picture with it; without one it is kept all the same', async () => {
  const pictured = { ...publish('a', 1), previewUrl: 'far/previews/a-1.webp' };
  const files = await load();
  await files.keepPlace(pictured);
  assert.ok(files.isKept('a'));
  assert.equal(await files.keptPicture(pictured.previewUrl), undefined);
  server.set(pictured.previewUrl, 'picture');
  await files.keepPlace(pictured);
  offline = true;
  assert.equal(await (await files.keptPicture(pictured.previewUrl))?.text(), 'picture');
  assert.equal(await files.keptPicture('far/previews/b-1.webp'), undefined);
});

test('a broken or missing file is not kept as whole, and what came is not fetched again', async () => {
  const entry = publish('a', 1);
  const good = server.get('far/a/near.jpg')!;
  server.set('far/a/near.jpg', 'x' + good.slice(1));
  const files = await load();
  await files.usePlace(entry);
  await assert.rejects(files.keepPlace(entry), /near.jpg/);
  assert.equal(files.isKept('a'), false);
  server.set('far/a/near.jpg', good);
  requests = [];
  await files.keepPlace(entry);
  assert.ok(files.isKept('a'));
  assert.deepEqual(requests, ['far/a/near.jpg']);
});

test('a new version replaces a flown one at once, and a kept one only when it is all here', async () => {
  const old = publish('a', 1);
  const files = await load();
  await files.usePlace(old);
  await files.keepPlace(old);
  const next = publish('a', 2);
  const good = server.get('far/a/terrain.bin')!;
  server.delete('far/a/terrain.bin');
  await files.usePlace(next);
  assert.equal(await text(files.placeFetch('far/a/near.jpg')), 'a 2 near.jpg');
  await assert.rejects(files.keepPlace(next));
  assert.deepEqual(files.storedPlaces.value.map((p) => [p.entry.version, p.kept]).sort(), [[1, true], [2, false]]);
  server.set('far/a/terrain.bin', good);
  await files.keepPlace(next);
  assert.deepEqual(files.storedPlaces.value.map((p) => [p.entry.version, p.kept]), [[2, true]]);
  assert.deepEqual([...contents.keys()], ['f-light-place:a@2']);
});

/** The waits of finishPlace, over at once. */
const hurry = (t: TestContext) => t.mock.method(globalThis, 'setTimeout', ((f: () => void) => { queueMicrotask(f); }) as unknown as typeof setTimeout);
const listed = (files: Awaited<ReturnType<typeof load>>, answered = false) => files.storedToList(answered).map((p) => `${p.slug}@${p.version}`);

test('a flown place is offered without a connection once the rest of it came, checked, and is not kept for that', async (t) => {
  hurry(t);
  const entry = publish('a', 1), files = await load();
  await files.usePlace(entry);
  await files.placeFetch('far/a/near.jpg');
  assert.deepEqual(listed(files), []);
  const good = server.get('far/a/terrain.bin')!;
  server.set('far/a/terrain.bin', 'x' + good.slice(1));
  await assert.rejects(files.finishPlace('a', () => false), /terrain.bin/);
  assert.deepEqual([listed(files), files.isHere('a')], [[], false]);
  server.set('far/a/terrain.bin', good);
  requests = [];
  let looks = 0;
  await files.finishPlace('a', () => ++looks < 5);
  assert.ok(looks >= 5, 'it waited for the flight');
  assert.deepEqual(requests, ['far/a/terrain.bin']);
  offline = true;
  const again = await load();
  assert.deepEqual([listed(again), again.isHere('a'), again.isKept('a')], [['a@1'], true, false]);
  await again.usePlace(again.storedPlaces.value[0].entry);
  assert.equal(await text(again.placeFetch('far/a/terrain.bin')), 'a 1 terrain.bin');
  assert.deepEqual(listed(again, true), [], 'a server that answers says what there is');
});

test('the whole version stays until the new one is whole; a kept one is then kept in the new version', async (t) => {
  hurry(t);
  const files = await load(), first = publish('a', 1);
  await files.usePlace(first);
  await files.finishPlace('a', () => false);
  const second = publish('a', 2);
  await files.usePlace(second);
  assert.deepEqual(listed(files), ['a@1']);
  await files.finishPlace('a', () => false);
  assert.deepEqual([listed(files), [...contents.keys()]], [['a@2'], ['f-light-place:a@2']]);
  await files.keepPlace(second);
  await files.usePlace(publish('a', 3));
  await files.finishPlace('a', () => false);
  assert.deepEqual(files.storedPlaces.value.map((p) => [p.entry.version, p.kept]), [[3, true]]);
  files.unkeepPlace(files.storedPlaces.value[0].entry);
  assert.deepEqual([listed(files), files.isKept('a')], [['a@3'], false]);
});

test('a place that cannot be had changes nothing: it is not listed, and drops no other', async () => {
  const files = await load();
  await files.usePlace(publish('a', 1, 290e6));
  await files.keepPlace(files.storedPlaces.value[0].entry);
  files.unkeepPlace(files.storedPlaces.value[0].entry);
  const far = publish('far', 1, 290e6);
  offline = true;
  await assert.rejects(files.usePlace(far), files.NoAnswer);
  assert.deepEqual(files.storedPlaces.value.map((p) => p.entry.slug), ['a']);
  offline = false;
  await files.usePlace(far);
  assert.deepEqual([files.storedPlaces.value.map((p) => p.entry.slug), files.isHere('a')], [['far'], false]);
});

test('a place removed while the rest of it comes stays removed', async (t) => {
  hurry(t);
  const files = await load(), entry = publish('a', 1);
  await files.usePlace(entry);
  let gone: Promise<void> | undefined;
  await assert.rejects(files.finishPlace('a', () => { gone ??= files.removePlace(entry); return false; }), /no longer/);
  await gone;
  assert.deepEqual(files.storedPlaces.value, []);
});

test('the longest unused goes when space runs out, never a kept one', async (t) => {
  let now = 1;
  t.mock.method(Date, 'now', () => now++);
  const files = await load();
  const kept = publish('kept', 1, 200e6);
  await files.usePlace(kept);
  await files.keepPlace(kept);
  await files.usePlace(publish('old', 1, 60e6));
  await files.usePlace(publish('new', 1, 60e6));
  assert.deepEqual(files.storedPlaces.value.map((p) => p.entry.slug), ['new', 'kept']);
  await files.removePlace(kept);
  assert.deepEqual(files.storedPlaces.value.map((p) => p.entry.slug), ['new']);
  assert.ok(!contents.has('f-light-place:kept@1'));
});
