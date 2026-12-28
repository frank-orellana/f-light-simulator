import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { deliveryPlan, readSource, readTargets, releasedContent, setTargets, targetRevision, unusedModelFiles, writeContent } from '../../tools/delivery.ts';
import { payloadPath } from '../../../packages/core/src/delivery.ts';
import { BUILD_TARGETS } from '../../../packages/core/src/place.ts';

const root = join(import.meta.dirname, '../../..');
const { index, source } = readSource(root);

test('promoted race and scenery payloads match the approved digests and never include draft paths', () => {
  for (const t of BUILD_TARGETS) {
    const { delivery, plan } = deliveryPlan(index, source, t);
    assert.ok(plan.bytes <= plan.budget);
    for (const file of delivery.files) {
      assert.match(payloadPath(file), /^content\/[a-f0-9]{64}\.json$/);
      const json = source.files.get(payloadPath(file))!;
      assert.equal(Buffer.byteLength(json), file.bytes);
      if ('map' in file) assert.equal(JSON.parse(json).map, file.map);
      else assert.equal('asset:' + JSON.parse(json).id, file.key);
    }
  }
});

test('an offline course pulls in otherwise optional scenery and its place exactly once', () => {
  const marks = { ...readTargets(root), 'scenery:town': [], 'race:town-karting': ['android' as const] };
  const config = releasedContent(root, index, { ...marks, 'race:town-strip-loop': [] });
  const { plan, delivery } = deliveryPlan(index, config, 'android');
  assert.deepEqual(plan.inferred.filter(i => i.key === 'scenery:town').map(i => i.key), ['scenery:town']);
  assert.ok(delivery.files.find(f => f.key === 'scenery:town')?.bundled);
  assert.ok(!delivery.files.find(f => f.key === 'race:town-strip-loop')?.bundled);
});

test('a build carries the models its own maps and races place, and no others', () => {
  const placed = (key: string) => source.payloads.find(p => p.key === key)!.requires.map(r => r.key).filter(k => k.startsWith('asset:'));
  const town = JSON.parse(readFileSync(join(root, 'packages/core/src/data/maps/town/objects.json'), 'utf8')) as { objects: { kind: string }[] };
  assert.deepEqual(placed('scenery:town'), [...new Set(town.objects.map(o => 'asset:' + o.kind))].sort());
  const modelsIn = (marks: Partial<ReturnType<typeof readTargets>>, target: typeof BUILD_TARGETS[number]) =>
    deliveryPlan(index, releasedContent(root, index, { ...readTargets(root), ...marks } as ReturnType<typeof readTargets>), target)
      .delivery.files.filter(f => f.bundled && f.key.startsWith('asset:')).map(f => f.key).sort();
  // Every map's and race's, and nothing that is only in the library.
  const all = [...new Set(source.payloads.flatMap(p => p.requires.map(r => r.key)).filter(k => k.startsWith('asset:')))].sort();
  assert.deepEqual(source.payloads.map(p => p.key).filter(k => k.startsWith('asset:')).sort(), all);
  // Town only on Android: its models go there, not to the web.
  const races = Object.fromEntries(source.payloads.filter(p => p.key.startsWith('race:')).map(p => [p.key, []]));
  assert.deepEqual(modelsIn({ ...races, 'scenery:town': ['android'] }, 'android'), placed('scenery:town'));
  assert.deepEqual(modelsIn({ ...races, 'scenery:town': ['android'] }, 'web'), []);
  // The builder's test flights on the dev server can use any.
  assert.equal(readSource(root, true).source.payloads.filter(p => p.key.startsWith('asset:')).length,
    readdirSync(join(root, 'packages/core/src/data/models')).length);
});

test('a build drops the model files nothing in it uses', () => {
  const dist = mkdtempSync(join(tmpdir(), 'model-files-'));
  mkdirSync(join(dist, 'models/aircraft'), { recursive: true });
  mkdirSync(join(dist, 'models/props'));
  for (const file of ['tourer.glb', 'tourer-thumb.png', 'aircraft/cadet.glb', 'aircraft/tourer-thumb.png', 'aircraft/notOffered.glb', 'props/onNoMap-low.glb']) {
    writeFileSync(join(dist, 'models', file), '');
  }
  assert.deepEqual(unusedModelFiles(dist, source), ['tourer-thumb.png', 'tourer.glb', 'aircraft/notOffered.glb', 'props/onNoMap-low.glb'].map(f => join(dist, 'models', f)));
});

test('target edits refuse stale catalogue writes and duplicate platforms', () => {
  const copy = mkdtempSync(join(tmpdir(), 'course-builds-'));
  for (const dir of ['content/targets.json', 'packages/core/src/data/models', 'packages/core/src/data/maps', 'packages/core/src/data/tracks',
    'packages/core/src/race/tracks.ts', 'apps/web/public/places/index.json']) {
    cpSync(join(root, dir), join(copy, dir), { recursive: true });
  }
  const revision = targetRevision(source, index);
  const key = 'race:town-karting';
  assert.throws(() => setTargets(copy, key, ['ios', 'ios'], revision), /targets/);
  const desired = readTargets(copy)[key]?.length ? [] : ['web' as const];
  setTargets(copy, key, desired, revision);
  assert.deepEqual(readTargets(copy)[key], desired);
  assert.throws(() => setTargets(copy, key, ['web'], revision), /conflict/);
});

test('reduced build omits optional content, rejects a corrupt response and reuses verified cache offline', async t => {
  const config = releasedContent(root, index, { ...readTargets(root),
    'race:town-karting': [], 'race:town-strip-loop': [], 'scenery:town': [] });
  const { delivery } = deliveryPlan(index, config, 'web');
  const dist = mkdtempSync(join(tmpdir(), 'reduced-game-'));
  writeContent(dist, config, delivery);
  for (const item of delivery.files) assert.equal(existsSync(join(dist, payloadPath(item))), item.bundled);
  const contents = new Map<string, Response>();
  const cache = {
    match: async (key: string) => contents.get(key)?.clone(),
    put: async (key: string, response: Response) => { contents.set(key, response); },
    delete: async (key: string | Request) => contents.delete(typeof key === 'string' ? key : key.url.slice('http://game/'.length)),
    keys: async () => [...contents.keys()].map((key) => new Request('http://game/' + key)),
  };
  Object.defineProperty(globalThis, 'caches', { configurable: true, value: { open: async () => cache } });
  t.after(() => { Reflect.deleteProperty(globalThis, 'caches'); });
  let corrupt = true;
  let offline = false;
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    if (!path.startsWith('remote/')) return new Response(readFileSync(join(dist, path)));
    requests++;
    if (offline) throw new Error('offline');
    const body = config.files.get(path.slice('remote/'.length))!;
    return new Response(corrupt ? 'x' + body.slice(1) : body);
  });
  const runtime = await import('../src/platform/courseContent.ts');
  await runtime.loadCourses('remote');
  assert.equal(requests, 0);
  const race = runtime.optionalCourses.find(f => f.key === 'race:town-karting')!;
  assert.ok(race);
  await assert.rejects(runtime.installCourse(race), /digest/);
  assert.equal(contents.size, 0);
  corrupt = false;
  assert.equal((await runtime.installCourse(race))?.id, 'town-karting');
  assert.equal(contents.size, 2);
  assert.equal((await runtime.mapScenery('town'))?.map, 'town');
  assert.equal(requests, 3);
  offline = true;
  const fresh: typeof runtime = await import('../src/platform/courseContent.ts' + '?offline');
  await fresh.loadCourses('remote');
  assert.equal(fresh.findTrack('town-karting')?.map, 'town');
  assert.equal((await fresh.mapScenery('town'))?.map, 'town');
  assert.equal(requests, 3);
  // Removed, it is offered again; the map's scenery stays while the map is kept.
  const [mine] = fresh.downloadedCourses();
  assert.equal(mine.key, 'race:town-karting');
  await fresh.removeCourse(mine, new Set(['town']));
  assert.equal(fresh.findTrack('town-karting'), undefined);
  assert.ok(fresh.optionalCourses.includes(mine));
  assert.deepEqual([...contents.keys()], [payloadPath(delivery.files.find(f => f.key === 'scenery:town')!)]);
  // A file this build no longer names is dropped at the next start.
  contents.set('content/' + '0'.repeat(64) + '.json', new Response('{}'));
  await (await import('../src/platform/courseContent.ts' + '?later') as typeof runtime).loadCourses('remote');
  for (let i = 0; i < 100 && contents.size > 1; i++) await new Promise((done) => setTimeout(done, 20));
  assert.equal(contents.size, 1);
});
