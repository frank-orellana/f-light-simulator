// The game is opened with every kind of broken data on the device: it starts, loses only what is broken, and says so once
// (platform/savedTrouble.ts). In a browser: pnpm playthrough "damaged saves".
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { beforeEach, test } from 'node:test';
import { defaultProfile, migrateProfile, type Profile } from '@f-light/core/profile';
import { recordRaceResult, recordTutorialScore } from '@f-light/core/progress';

// Each opening of the game (?1, ?2) has modules of its own. Reports are kept here.
const reports: { code: string; message: string }[] = [];
Object.assign(globalThis, { __reports: reports, __APP_VERSION__: '1.0.0' });
const REPORTS = 'data:text/javascript,export const describeError = String, reportMissing = () => {}, mapScenery = async () => undefined, reportError = (r) => { globalThis.__reports.push(r); };';
registerHooks({
  resolve: (id, context, next) => {
    const from = /\/src\/platform\/\w+\.ts(\?\d+)$/.exec(context.parentURL ?? '');
    if (!from || !id.startsWith('./')) return next(id, context);
    if (/^\.\/(courseContent|errors|telemetry)$/.test(id)) return { url: REPORTS, shortCircuit: true };
    return next(`${id.replace(/\.ts$/, '')}.ts${from[1]}`, context);
  },
  load: (url, context, next) => {
    const file = next(url, context);
    return /\/src\/platform\/\w+\.ts\?/.test(url) ? { ...file, source: `import.meta.env = { MODE: 'test' };${String(file.source)}` } : file;
  },
});

const disk = new Map<string, string>();
let allowed: 'all' | 'full' | 'none' = 'all';
const refuse = (name: string) => { throw new DOMException('', name); };
const storage = {
  getItem: (k: string) => disk.get(k) ?? null,
  setItem: (k: string, v: string) => { if (allowed === 'full') refuse('QuotaExceededError'); disk.set(k, v); },
  removeItem: (k: string) => { disk.delete(k); },
};
Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => (allowed === 'none' ? refuse('SecurityError') : storage) });
Object.defineProperty(globalThis, 'location', { configurable: true, value: { search: '', href: 'https://game.test/' } });
beforeEach(() => { disk.clear(); reports.length = 0; allowed = 'all'; });

let openings = 0;
/** The game is opened: what it then holds. */
async function open() {
  const n = openings++, from = async <T>(name: string) => await import(`../src/platform/${name}.ts?${n}`) as T;
  const { savedTrouble } = await from<typeof import('../src/platform/savedTrouble.ts')>('savedTrouble');
  const { localProfileStore: store } = await from<typeof import('../src/platform/localProfileStore.ts')>('localProfileStore');
  const places = await from<typeof import('../src/platform/places.ts')>('places'), files = await from<typeof import('../src/platform/placeFiles.ts')>('placeFiles');
  const { loadTrials } = await from<typeof import('../src/platform/presetTrials.ts')>('presetTrials');
  return { profile: await store.load(), store, places, files, loadTrials, trouble: () => savedTrouble.value };
}

const PROFILE = 'f-light.profile', BROKEN = 'f-light.profile.broken', PLACES = 'f-light:places:v2', AIRPORTS = 'f-light:basic-airports:v1';
const roll = { channel: 0, rest: 0, min: -1, max: 1, sign: 1 } as const;
/** One in which the player changed something of everything. */
function played(): Profile {
  const p = defaultProfile();
  Object.assign(p, { updatedAt: 1_767_225_600_000, language: 'es', stickMode: 3, soundVolume: 0.4, wind: 'gusty', vibration: false, views: { cadet: 'chase' } } satisfies Partial<Profile>);
  p.controllers = {
    'cal/chrome-windows/usb/standard-4-17/045e-028e': { type: 'gamepad', name: 'Mine', mode: 2, mapping: { roll, pitch: { ...roll, channel: 1 } }, madeOn: { system: 'Edge 143 Windows' } },
    'cal/chrome-windows/usb/raw-8-4/1209-4f54': { type: 'radio', mapping: { roll } },
  };
  p.setups = { tourer: { cameraTilt: 10 }, quad: { stickRates: { roll: { rate: 0.5, expo: 0.2 }, pitch: { rate: 0.6, expo: 0 }, yaw: { rate: 0.7, expo: 0 } } } };
  p.progress = recordTutorialScore(p.progress, 'rc-plane-controls', 80);
  recordRaceResult(p.progress, 'marshfield|racer|sport', { time: 61, lap: 20, at: 5 } as never);
  p.layoutsByForm = { phone: { touch: 'off', osd: structuredClone(p.osd) } };
  return migrateProfile(JSON.parse(JSON.stringify(p))); // nothing in it twice
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Names that this version does not know, or none: what another version may have saved. */
const isNames = (wrong: unknown) => !!wrong && typeof wrong === 'object' && !Array.isArray(wrong);
const WRONG: unknown[] = [null, -5, 1e308, 'x', '', [], {}, [[null]], true, { a: { b: 1 } }];

test('the profile of this test is whole: nothing is said of one that is', async () => {
  const mine = played();
  disk.set(PROFILE, JSON.stringify(mine));
  const game = await open();
  assert.deepEqual(game.profile, mine);
  assert.equal(game.trouble(), undefined);
  assert.equal(disk.has(BROKEN), false);
});

test('a profile with any one thing in it broken loses that alone, and says so once', async () => {
  const mine = played();
  const game = await open();
  const faults: string[] = [];
  let said = 0, tried = 0;
  /** Breaks each thing in turn, and looks at what lies beside it, at every depth. */
  async function breakEach(path: string[], node: Record<string, unknown>) {
    for (const [name, was] of Object.entries(node)) {
      if (name === 'version') continue; // the test below
      const at = [...path, name];
      for (const wrong of WRONG) {
        const broken = structuredClone(mine) as unknown as Record<string, unknown>;
        path.reduce((o, k) => o[k] as Record<string, unknown>, broken)[name] = wrong;
        disk.set(PROFILE, JSON.stringify(broken));
        disk.delete(BROKEN);
        const profile = await game.store.load();
        tried++;
        let a: Record<string, unknown> = mine as unknown as Record<string, unknown>, b = profile as unknown as Record<string, unknown>;
        for (const k of at) {
          for (const other of Object.keys(a)) if (other !== k && !same(a[other], b[other])) faults.push(`${at.join('.')} = ${JSON.stringify(wrong)} changes ${other}`);
          if (typeof b[k] !== 'object' || !b[k] || typeof a[k] !== 'object' || !a[k]) break;
          a = a[k] as Record<string, unknown>;
          b = b[k] as Record<string, unknown>;
        }
        if (!same(migrateProfile(JSON.parse(JSON.stringify(profile))), profile)) faults.push(`${at.join('.')} = ${JSON.stringify(wrong)} is not the same when read again`);
        // What was broken is kept aside as it was, and the next opening finds all of it whole.
        if (disk.has(BROKEN)) {
          said++;
          if (disk.get(BROKEN) !== JSON.stringify(broken)) faults.push(`${at.join('.')}: not kept aside`);
          disk.delete(BROKEN);
          await game.store.load();
          if (disk.has(BROKEN)) faults.push(`${at.join('.')} = ${JSON.stringify(wrong)} is said again`);
        } else if (!isNames(wrong) && !same(profile, { ...JSON.parse(JSON.stringify(broken)), version: 2 })) faults.push(`${at.join('.')} = ${JSON.stringify(wrong)} is changed without a word`);
      }
      if (was && typeof was === 'object' && !Array.isArray(was)) await breakEach(at, was as Record<string, unknown>);
    }
  }
  await breakEach([], mine as unknown as Record<string, unknown>);
  assert.deepEqual(faults.slice(0, 20), []);
  assert.ok(tried > 1500 && said > 1000, `${tried} tried, ${said} said`);
  assert.equal(game.trouble(), 'damaged');
  assert.equal(reports.length, 1, 'reported once a visit');
});

test('a profile cut short, empty or no profile at all: the game starts anew, and keeps it aside', async () => {
  const whole = JSON.stringify(played());
  for (const text of ['', ' ', whole.slice(0, 1), whole.slice(0, whole.length >> 1), whole.slice(0, -1), whole + whole, 'null', '5', '"x"', '[]', '\u0000'.repeat(50), '['.repeat(5000)]) {
    disk.set(PROFILE, text);
    const game = await open();
    assert.deepEqual(game.profile, defaultProfile());
    assert.equal(game.trouble(), 'damaged', text.slice(0, 20));
    assert.equal(disk.get(BROKEN), text);
    assert.equal((await open()).trouble(), undefined, 'said once');
  }
});

test('a profile from a newer version keeps all that this one knows, and is kept aside before it is written over', async () => {
  const mine = played(), newer = { ...mine, version: 3, hologram: { on: true } };
  for (const version of [3, 99, '2', null, undefined, {}]) {
    disk.clear();
    disk.set(PROFILE, JSON.stringify({ ...newer, version }));
    const game = await open();
    assert.deepEqual(game.profile, mine, String(version));
    assert.equal(game.trouble(), undefined, 'nothing was broken');
    assert.equal(disk.has(BROKEN), typeof version === 'number');
  }
});

test('a huge profile is read in time', async () => {
  const mine = played();
  for (let i = 0; i < 5000; i++) mine.controllers[`cal/a/usb/raw-8-4/${i}`] = { type: 'radio', name: 'x'.repeat(300), mapping: { roll } };
  disk.set(PROFILE, JSON.stringify(mine));
  const started = performance.now(), { profile } = await open();
  assert.equal(Object.keys(profile.controllers).length, 5002);
  assert.ok(performance.now() - started < 3000);
});

test('storage that is full or refused: the game starts, its settings last for the visit, and it is said once', async () => {
  for (const how of ['full', 'none'] as const) {
    disk.clear();
    allowed = 'all';
    const mine = played();
    disk.set(PROFILE, JSON.stringify(mine));
    reports.length = 0;
    allowed = how;
    const game = await open();
    assert.deepEqual(game.profile, how === 'full' ? mine : defaultProfile());
    for (let i = 0; i < 5; i++) await game.store.save({ ...mine, soundVolume: i / 10 });
    assert.equal(game.trouble(), 'refused');
    assert.ok(reports.length <= 2, `${reports.length} reports`);
    assert.deepEqual(JSON.parse(disk.get(PROFILE)!), JSON.parse(JSON.stringify(mine)), 'what was saved before is still there');
  }
});

test('a broken profile in full storage is still read, but for what is broken', async () => {
  const mine = played();
  disk.set(PROFILE, JSON.stringify({ ...mine, osd: 'x' }));
  allowed = 'full';
  const game = await open();
  assert.deepEqual(game.profile, { ...mine, osd: defaultProfile().osd });
  assert.equal(game.trouble(), 'damaged');
});

const place = (slug: string) => ({
  entry: { id: slug, slug, name: slug, kind: 'airport', lat: 42, lon: -71, version: 3, path: `${slug}/place.json`, bytes: 1000, shippable: true, bundleIn: [], manifestUrl: `far/${slug}/place.json`, basePath: `far/${slug}`, origin: 'remote' },
  lastUsed: 5, whole: true, kept: true,
});
test('of the stored places the broken ones go, the others stay', async () => {
  for (const key of ['entry', 'entry.slug', 'entry.name', 'entry.version', 'entry.bytes', 'entry.manifestUrl', 'entry.basePath']) {
    const broken = place('kbos') as unknown as Record<string, unknown>, [first, second] = key.split('.');
    if (second) (broken[first] as Record<string, unknown>)[second] = null; else broken[first] = null;
    disk.set(PLACES, JSON.stringify([null, place('ksfo'), broken, 7]));
    const game = await open();
    assert.deepEqual(game.files.storedPlaces.value.map((p) => p.entry.slug), ['ksfo'], key);
    assert.equal(game.trouble(), 'damaged');
    assert.equal((await open()).trouble(), undefined, 'said once');
  }
  for (const text of ['', '{', 'null', '{}', '5', JSON.stringify([place('ksfo')]).slice(0, 80)]) {
    disk.set(PLACES, text);
    const game = await open();
    assert.deepEqual(game.files.storedPlaces.value, []);
    assert.equal(game.trouble(), 'damaged', text);
  }
});

test('broken airports, names, tiles and tried presets are left out', async () => {
  const good = { code: 'KGHG', slug: 'kghg', name: 'Marshfield', lat: 42.1, lon: -70.67, elevation_m: 3, runways: [] };
  const bad: unknown[] = [null, 5, { ...good, slug: 'a', runways: [null] }, { ...good, slug: 'b', runways: [{ ends: 5 }] }, { ...good, slug: 'c', lat: 'x' }, { ...good, slug: 'd', name: 5 }, { ...good, slug: 'e', frequencies: 5 }, { ...good, slug: 'f', navaids: [null] }];
  disk.set(AIRPORTS, JSON.stringify([...bad, good]));
  disk.set('f-light:places:names', JSON.stringify({ kbos: 'Boston', ksfo: 5, kdca: null, lszh: {} }));
  disk.set('f-light:places:tiles', JSON.stringify({ folder: 'packs/9', list: { 9: 5, 8: null } }));
  disk.set('f-light.presetTrials', JSON.stringify({ release: '1.0.0', gpu: 'x', trials: { from: 'sideways', failed: 5, keep: 'x' } }));
  const { places, loadTrials } = await open();
  assert.deepEqual(['a', 'b', 'c', 'd', 'e', 'f', 'kghg'].filter((slug) => places.getBasicAirport(slug)), ['kghg']);
  assert.deepEqual(['kbos', 'ksfo', 'kdca', 'lszh'].map(places.placeNameOf), ['Boston', undefined, undefined, undefined]);
  assert.deepEqual(loadTrials('x'), {});
});
