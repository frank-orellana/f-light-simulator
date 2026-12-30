import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BUILD_TARGETS, PLACE_SCHEMA } from '../src/place/manifest.ts';
import { syncPlaceToWeb, syncPreviewsToWeb, unbundlePlace } from '../src/place/sync.ts';

const REPO = join(import.meta.dirname, '../../../..');

/** The released data and the real index in a temporary repo, with a built place "testfield". */
function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'place-release-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const f of ['packages/core/src/data', 'packages/core/src/race/tracks.ts', 'content/targets.json', 'apps/web/public/places/index.json']) {
    cpSync(join(REPO, f), join(root, f), { recursive: true });
  }
  const web = join(root, 'apps/web/public/places'), built = join(root, 'built');
  const build = (version: number, text: string, change: object = {}, slug = 'testfield') => {
    const dir = join(built, slug);
    mkdirSync(join(dir, 'tiles'), { recursive: true });
    writeFileSync(join(dir, 'tiles/a.bin'), text);
    writeFileSync(join(dir, 'place.json'), JSON.stringify({
      schema: PLACE_SCHEMA, id: slug, slug, name: 'Test', kind: 'field', origin: { lat: 1, lon: 2 }, version,
      release: { shippable: true, reasons: [] }, bundleIn: [],
      files: [{ path: 'tiles/a.bin', bytes: text.length, sha256: createHash('sha256').update(text).digest('hex') }], ...change,
    }));
  };
  const state = () => [readFileSync(join(web, 'index.json'), 'utf8'),
    existsSync(join(web, 'testfield')) && readFileSync(join(web, 'testfield/tiles/a.bin'), 'utf8')];
  const listed = () => (JSON.parse(state()[0] as string).places as { slug: string; version: number; preview?: string }[]).find((p) => p.slug === 'testfield');
  const picture = (text: string) => {
    mkdirSync(join(root, 'apps/tools/geodata/previews'), { recursive: true });
    writeFileSync(join(root, 'apps/tools/geodata/previews/testfield.webp'), text);
  };
  const pictures = () => (existsSync(join(web, 'previews')) ? readdirSync(join(web, 'previews')) : []);
  return { root, web, built, build, picture, pictures, state, listed, release: (slug = 'testfield') => syncPlaceToWeb(slug, root, built) };
}

test('A place is released, replaced and taken out', (t) => {
  const s = setup(t);
  s.build(1, 'one');
  assert.equal(s.release().files, 2);
  writeFileSync(join(s.web, 'testfield/left-over.bin'), 'x');
  s.build(2, 'two');
  s.release();
  assert.equal(s.listed()?.version, 2);
  assert.equal(s.state()[1], 'two');
  assert.ok(!existsSync(join(s.web, 'testfield/left-over.bin')));
  unbundlePlace('testfield', s.root);
  assert.equal(s.listed(), undefined);
  assert.ok(!existsSync(join(s.web, 'testfield')));
});

test('A place has its picture with it, and gets another without a new version', (t) => {
  const s = setup(t);
  s.picture('one');
  s.build(1, 'one');
  s.release();
  const first = s.listed()!.preview!;
  assert.match(first, /^previews\/testfield-[0-9a-f]{8}\.webp$/);
  assert.equal(readFileSync(join(s.web, first), 'utf8'), 'one');
  s.picture('two');
  assert.ok(syncPreviewsToWeb(s.root).includes('testfield'));
  assert.deepEqual(syncPreviewsToWeb(s.root), []);
  const { version, preview } = s.listed()!;
  assert.equal(version, 1);
  assert.deepEqual([s.pictures(), readFileSync(join(s.web, preview!), 'utf8')], [[preview!.split('/')[1]], 'two']);
  unbundlePlace('testfield', s.root);
  assert.deepEqual(s.pictures(), []);
});

test('A bad build leaves the released version alone', (t) => {
  const s = setup(t);
  s.build(1, 'one');
  s.release();
  const before = s.state();
  const refused = (code: number, change: object = {}, spoil?: () => void) => {
    s.build(2, 'two', change);
    spoil?.();
    assert.throws(() => s.release(), { code });
    assert.deepEqual(s.state(), before);
  };
  refused(409, {}, () => writeFileSync(join(s.built, 'testfield/tiles/a.bin'), 'cut'));
  refused(409, {}, () => rmSync(join(s.built, 'testfield/tiles/a.bin')));
  refused(409, { schema: 1 });
  refused(403, { release: { shippable: false, reasons: ['licence'] } });
  refused(403, { files: [{ path: '../out.bin', bytes: 1, sha256: '' }] });
  // Too large for the builds it is in.
  refused(409, { bundleIn: BUILD_TARGETS, files: [{ path: 'tiles/a.bin', bytes: 1e12, sha256: createHash('sha256').update('two').digest('hex') }] });
});

test('A failed write puts the old version back', (t) => {
  const s = setup(t);
  s.build(1, 'one');
  s.release();
  const before = s.state();
  s.build(2, 'two');
  mkdirSync(join(s.web, 'index.json.tmp')); // the new index cannot be written
  assert.throws(() => s.release());
  assert.deepEqual(s.state(), before);
});

test('A map with released races stays', (t) => {
  const s = setup(t);
  const before = s.state();
  assert.throws(() => unbundlePlace('marshfield', s.root), { code: 409, message: /race:marshfield-tree-pylons/ });
  assert.deepEqual(s.state(), before);
});
