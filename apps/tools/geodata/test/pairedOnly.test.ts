// The geodata server builds places, edits their settings and sources, and is open to the LAN:
// every request goes through the developer dashboard's guard (web-dev-dashboard/guard) before
// the API (server.ts onRequest). This PC and paired devices pass; an unpaired device, or a page on
// another host, never reaches it. Pages on this host may call it from another port (the game).
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';

const scratch = mkdtempSync(join(tmpdir(), 'f-light-geodata-guard-'));
const token = randomBytes(24).toString('hex');
/** The tool cookie of a dashboard with a devices file of its own (DASHBOARD_DEVICES): named after the file. */
const cookieOf = (devices: string) =>
  `web_dev_dashboard_tool_${createHash('sha256').update(resolve(devices).replace(/\\/g, '/').toLowerCase()).digest('hex').slice(0, 8)}`;
let onRequest: (req: IncomingMessage, res: ServerResponse) => void;

before(async () => {
  // A paired phone, in a devices file of the test's own (the guard reads DASHBOARD_DEVICES).
  const devices = join(scratch, 'devices.json');
  writeFileSync(devices, JSON.stringify({ devices: [{
    id: 'phone', name: 'Phone', tokenHash: createHash('sha256').update('dashboard-only').digest('hex'),
    toolTokenHash: createHash('sha256').update(token).digest('hex'),
    createdAt: Date.now(), lastSeenAt: Date.now(), expiresAt: null,
  }] }));
  process.env.DASHBOARD_DEVICES = devices;
  // Nothing of the test's machine is read: no index, places or settings of its own.
  process.env.F_LIGHT_DATA = join(scratch, 'data');
  process.env.F_LIGHT_PLACE_SETTINGS = join(scratch, 'place-settings');
  ({ onRequest } = await import('../src/server.ts'));
});
after(() => rmSync(scratch, { recursive: true, force: true }));

interface Call { method?: string; url: string; from: string; headers?: Record<string, string> }
/** One request through the server, from the address `from`: its status. */
function call({ method = 'GET', url, from, headers = {} }: Call): Promise<number> {
  return new Promise((resolve) => {
    const socket = new Socket();
    Object.defineProperty(socket, 'remoteAddress', { value: from });
    const req = new IncomingMessage(socket);
    Object.assign(req, { method, url, headers: { host: 'localhost:8790', ...headers } });
    req.push(null);
    const res = new ServerResponse(req);
    res.end = ((..._args: unknown[]) => { resolve(res.statusCode); return res; }) as typeof res.end;
    onRequest(req, res);
  });
}

const write = (from: string, headers?: Record<string, string>) =>
  call({ method: 'PATCH', url: '/api/places/guard-test/settings', from, headers: { 'content-type': 'application/json', ...headers } });
/** Answered without the index: the builds started since the server did (none). */
const builds = '/api/build-place';

test('an unpaired device on the LAN never reaches the geodata API', async () => {
  const lan = { host: '192.168.1.10:8790' };
  assert.equal(await write('192.168.1.50', lan), 401);
  assert.equal(await call({ url: builds, from: '192.168.1.50', headers: lan }), 401);
  assert.equal(await call({ method: 'POST', url: '/api/batch-build', from: '192.168.1.50', headers: lan }), 401);
  assert.equal(await write('192.168.1.50', { ...lan, authorization: 'Bearer not-a-device' }), 401);
  // A page asked for: sent to the dashboard to pair.
  assert.equal(await call({ url: '/', from: '192.168.1.50', headers: { ...lan, accept: 'text/html' } }), 302);
});

test('a page on another host is refused, even from this PC', async () => {
  assert.equal(await write('127.0.0.1', { origin: 'https://evil.example' }), 403);
  assert.equal(await write('127.0.0.1', { origin: 'null' }), 403);
});

test('this PC, a page on this host from another port, and a paired device pass', async () => {
  assert.equal(await call({ url: builds, from: '127.0.0.1' }), 200);
  assert.equal(await call({ url: builds, from: '127.0.0.1', headers: { origin: 'http://localhost:5173' } }), 200);
  const lan = { host: '192.168.1.10:8790', origin: 'http://192.168.1.10:5173' };
  assert.equal(await call({ url: builds, from: '192.168.1.50', headers: { ...lan, authorization: `Bearer ${token}` } }), 200);
  assert.equal(await call({ url: builds, from: '192.168.1.50', headers: { ...lan, cookie: `${cookieOf(join(scratch, 'devices.json'))}=${token}` } }), 200);
});
