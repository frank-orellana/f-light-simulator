import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const root = resolve(import.meta.dirname, '..');
const pathsModule = join(root, 'src/paths.ts');

/** paths.ts's folders, read in a fresh Node with these environment variables (they are read at import). */
function pathsWith(env: Record<string, string>) {
  const clean = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !['F_LIGHT_DATA', 'DOWNLOAD_DIR', 'F_LIGHT_BUILD_CACHE', 'F_LIGHT_PLACES'].includes(k)),
  );
  const script = `const p = await import(${JSON.stringify(new URL(`file://${pathsModule}`).href)}); console.log(JSON.stringify(p));`;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...clean, ...env }, encoding: 'utf8' });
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
  assert.equal(p.PUBLIC_DIR, join(root, 'public'));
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
