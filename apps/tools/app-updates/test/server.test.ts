import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { state } from '../src/builder.ts';
import { fromHome } from '../src/network.ts';
import { page } from '../src/page.ts';
import { answer } from '../src/server.ts';

test('only the home network is answered', () => {
  for (const address of ['192.168.1.7', '::ffff:192.168.1.7', '10.1.2.3', '172.31.0.1', '127.0.0.1', '::1', 'fe80::1%eth0']) assert.ok(fromHome(address), address);
  for (const address of ['8.8.8.8', '::ffff:8.8.8.8', '172.32.0.1', '192.169.0.1', '2001:db8::1', '', undefined]) assert.ok(!fromHome(address), address);
});

test('a build starts only from a paired device, and only for the four apps', async (t) => {
  const server = createServer((req, res) => void answer(req, res));
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const { port } = server.address() as AddressInfo;
  const post = (path: string, headers = {}) => new Promise<number>((done, stop) =>
    request({ port, path, method: 'POST', headers }, (res) => { res.resume(); done(res.statusCode!); }).on('error', stop).end());
  // Asked by another name than this computer's own, as a phone would: not paired.
  assert.equal(await post('/build/windows-dev', { Host: '192.168.1.210:4320' }), 401);
  assert.equal(await post('/build/windows-dev', { Origin: 'https://elsewhere.example' }), 403);
  for (const path of ['/build/dev', '/build/windows-players', '/build/linux-dev', '/build/windows-']) assert.equal(await post(path), 405, path);
  assert.equal(state().building, undefined);
});

test('the page speaks the phone’s language and locks its buttons while building', () => {
  assert.match(page({ apps: {}, windows: {}, main: 2120 }, 'es-MX,es;q=0.9'), /versión 2120/);
  const busy = page({ apps: {}, windows: {}, building: { system: 'windows', channel: 'dev', since: Date.now() } }, 'en');
  assert.equal(busy.match(/ disabled>/g)?.length, 4);
  assert.match(busy, /Building Cadet Flight dev for Windows/);
});

test('the page offers both files for Windows with their sizes', () => {
  const app = { version: '0.2.0+2360.abcdef12', build: 2360, made: '2026-12-27T20:00:00Z', setup: { file: 's', bytes: 155e6 }, portable: { file: 'p', bytes: 154e6 } };
  const html = page({ apps: {}, windows: { test: app } }, 'en');
  assert.match(html, /href="\/windows-test-setup\.exe" download>Installer · 155 MB/);
  assert.match(html, /href="\/windows-test-portable\.exe" download>Portable · 154 MB/);
  assert.match(html, /Build 2360/);
  assert.doesNotMatch(html, /windows-dev-setup/);
});
