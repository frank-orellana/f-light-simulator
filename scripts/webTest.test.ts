import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { TEST_API, TEST_SITE } from '../apps/web/testServers.ts';
import { finishSite, LOGIN_SCOPES, loginProblem, siteFiles, siteHeaders, siteName, siteProblems, workerConfig } from './webTestSite.ts';

const SITE = ['index.html', '_headers', 'play/index.html', 'play/version.json', 'play/content/index.json'];

test('the site has a plain host name of its own', () => {
  assert.equal(siteName(new URL(TEST_SITE).hostname), 'f-light-test.frank-orellana.com');
  for (const name of ['https://play.example.com', 'play.example.com/', 'localhost', 'Play.example.com', 'a..b', "a.b'c", '-a.example.com']) assert.throws(() => siteName(name), /Not a host name/, name);
  assert.throws(() => siteName(new URL(TEST_API).hostname), /needs a name of its own/);
});

test('the landing page goes round the game, with one _headers for both', () => {
  const dir = mkdtempSync(join(tmpdir(), 'web-test-')), site = join(dir, 'site');
  const write = (file: string) => { mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, 'x'); };
  for (const file of ['index.html', 'version.json', 'content/index.json']) write(join(site, 'play', file));
  finishSite(site, (folder) => { write(join(folder, 'index.html')); write(join(folder, 'es/index.html')); });
  const files = siteFiles(site);
  assert.deepEqual(files.map(({ path }) => path).sort(), [...SITE, 'es/index.html'].sort());
  assert.deepEqual(siteProblems(files, siteHeaders()), []);
});

test('what Cloudflare would refuse stops the deploy', () => {
  const headers = siteHeaders(), files = SITE.map((path) => ({ path, bytes: 10 }));
  assert.deepEqual(siteProblems(files.slice(1), headers), ['index.html is missing']);
  assert.match(siteProblems([...files, { path: 'play/models/a.glb', bytes: 26 * 2 ** 20 }], headers).join(), /^play\/models\/a\.glb is 26\.0 MiB/);
  assert.match(siteProblems([...files, ...Array.from({ length: 20_000 }, (_, i) => ({ path: `${i}`, bytes: 1 }))], headers).join(), /^20005 files/);
  assert.match(siteProblems(files, `${headers}/a\n  X: ${'x'.repeat(2000)}\n`).join(), /a line over 2000/);
});

test('every path is kept from search engines, and has one rule: Cloudflare would join two values', () => {
  const headers = siteHeaders(), paths = headers.split('\n').filter((line) => line.startsWith('/'));
  assert.match(headers, /^\/\*\n( {2}.+\n)* {2}X-Robots-Tag: noindex\n/);
  assert.deepEqual(paths, [...new Set(paths)]);
});

test('the Worker is only at its own name, and a missing file is a 404', () => {
  const config = workerConfig('play.example.com', './site');
  assert.deepEqual([config.workers_dev, config.preview_urls, config.assets.not_found_handling], [false, false, 'none']);
  assert.deepEqual(config.routes, [{ pattern: 'play.example.com', custom_domain: true }]);
});

test('a login that cannot publish is said before the build', () => {
  const me = { loggedIn: true, authType: 'OAuth Token', accounts: [{ id: 'a' }], tokenPermissions: [...LOGIN_SCOPES, 'offline_access'] };
  const problem = (change: object, account?: string) => loginProblem(JSON.stringify({ ...me, ...change }), account);
  assert.equal(problem({}), undefined);
  assert.match(loginProblem('', undefined) ?? '', /^log in to Cloudflare:\n.* wrangler login --scopes account:read /);
  assert.match(problem({ loggedIn: false }) ?? '', /^log in/);
  assert.match(problem({ tokenPermissions: LOGIN_SCOPES.slice(0, -1) }) ?? '', /may not zone:read\./);
  assert.equal(problem({ authType: 'User API Token', tokenPermissions: undefined }), undefined);
  assert.match(problem({ accounts: [{ id: 'a' }, { id: 'b' }] }) ?? '', /CLOUDFLARE_ACCOUNT_ID/);
  assert.equal(problem({ accounts: [{ id: 'a' }, { id: 'b' }] }, 'a'), undefined);
});
