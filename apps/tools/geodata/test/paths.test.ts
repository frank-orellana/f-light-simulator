import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';

const root = resolve(import.meta.dirname, '..');
const pathsModule = join(root, 'src/paths.ts');

const home = mkdtempSync(join(tmpdir(), 'paths-'));
after(() => rmSync(home, { recursive: true, force: true }));
/** paths.ts's folders, read in a fresh Node with these environment variables (they are read at import). */
function pathsWith(env: Record<string, string>) {
  const clean = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !['F_LIGHT_DATA', 'DOWNLOAD_DIR', 'F_LIGHT_BUILD_CACHE', 'F_LIGHT_PLACES', 'F_LIGHT_PLANETS'].includes(k)),
  );
  const script = `const p = await import(${JSON.stringify(new URL(`file://${pathsModule}`).href)}); console.log(JSON.stringify(p));`;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...clean, USERPROFILE: home, HOME: home, ...env }, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout) as Record<string, string>;
}

test('paths: data under apps/tools/geodata/data by default; bundled places in apps/web', () => {
  const p = pathsWith({});
  assert.equal(p.ROOT, root);
  assert.equal(p.DATA, join(root, 'data'));
  assert.equal(p.INDEX_DB, join(root, 'data', 'index.sqlite'));
  assert.equal(p.CACHE, join(root, 'data', 'cache'));
  assert.equal(p.TILES_DIR, join(root, 'data', 'tiles'));
  assert.equal(p.BUILD_CACHE, join(root, 'data', 'cache', 'build'));
  assert.equal(p.PLACES_DIR, join(root, 'data', 'places'));
  assert.equal(p.WEB_PLACES_DIR, resolve(root, '../../web/public/places'));
  assert.equal(p.WEB_PLACES_DIR, resolve(root, '../../../apps/web/public/places'));
});

test('paths: F_LIGHT_DATA moves everything; each folder can also be moved on its own', () => {
  const data = resolve('/srv/f-light-data');
  const moved = pathsWith({ F_LIGHT_DATA: data });
  assert.equal(moved.DATA, data);
  assert.equal(moved.INDEX_DB, join(data, 'index.sqlite'));
  assert.equal(moved.BUILD_CACHE, join(data, 'cache', 'build'));
  assert.equal(moved.PLACES_DIR, join(data, 'places'));
  const each = pathsWith({ DOWNLOAD_DIR: '/a/tiles', F_LIGHT_BUILD_CACHE: '/b/build', F_LIGHT_PLACES: '/c/places' });
  assert.deepEqual([each.TILES_DIR, each.BUILD_CACHE, each.PLACES_DIR], [resolve('/a/tiles'), resolve('/b/build'), resolve('/c/places')]);
  assert.equal(each.DATA, join(root, 'data'));
});

test('paths: the build cache that this computer\'s copies share; without its drive, or with F_LIGHT_DATA, a copy has its own', () => {
  const cache = join(home, 'cache'), own = join(root, 'data', 'cache', 'build');
  mkdirSync(join(home, '.f-light-sim'), { recursive: true });
  assert.equal(pathsWith({}).PLANETS, join(root, 'data', 'openfreemap'));
  writeFileSync(join(home, '.f-light-sim', 'settings.json'), JSON.stringify({ buildCache: cache, planets: '/p' }));
  assert.deepEqual([pathsWith({}).PLANETS, pathsWith({ F_LIGHT_PLANETS: '' }).PLANETS], ['/p', '']);
  assert.equal(pathsWith({}).BUILD_CACHE, own);
  mkdirSync(cache);
  const p = pathsWith({});
  assert.deepEqual([p.BUILD_CACHE, p.CACHE_SHARED, p.PLACES_DIR], [cache, true, join(root, 'data', 'places')]);
  assert.equal(pathsWith({ F_LIGHT_DATA: resolve('/srv/x') }).BUILD_CACHE, join(resolve('/srv/x'), 'cache', 'build'));
});
