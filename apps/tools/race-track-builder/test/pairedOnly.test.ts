// The builder's server writes track files and is open to the LAN: every request goes through
// the developer dashboard's guard (web-dev-dashboard/guard) before the tracks API. This PC and
// paired devices pass; an unpaired device, or a page on another host, never reaches it. Pages
// on this host may call it from another port (the game's dev server).
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { createServer, type ViteDevServer } from 'vite';

const root = join(import.meta.dirname, '..');
const scratch = mkdtempSync(join(tmpdir(), 'f-light-builder-guard-'));
const token = randomBytes(24).toString('hex');
/** The tool cookie of a dashboard with a devices file of its own (DASHBOARD_DEVICES): named after the file. */
const cookieOf = (devices: string) =>
  `web_dev_dashboard_tool_${createHash('sha256').update(resolve(devices).replace(/\\/g, '/').toLowerCase()).digest('hex').slice(0, 8)}`;
let vite: ViteDevServer;

before(async () => {
  // A paired phone, in a devices file of the test's own (the guard reads DASHBOARD_DEVICES).
  const devices = join(scratch, 'devices.json');
  writeFileSync(devices, JSON.stringify({ devices: [{
    id: 'phone', name: 'Phone', tokenHash: createHash('sha256').update('dashboard-only').digest('hex'),
    toolTokenHash: createHash('sha256').update(token).digest('hex'),
    createdAt: Date.now(), lastSeenAt: Date.now(), expiresAt: null,
  }] }));
  process.env.DASHBOARD_DEVICES = devices;
  vite = await createServer({
    root, configFile: join(root, 'vite.config.ts'), logLevel: 'silent',
    cacheDir: join(scratch, 'vite'), server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
});
after(async () => {
  await vite?.close();
  rmSync(scratch, { recursive: true, force: true });
});

interface Call { method?: string; url: string; from: string; headers?: Record<string, string> }
/** One request through the server's middleware, from the address `from`: its status, or 'next' if nothing answered. */
function call({ method = 'GET', url, from, headers = {} }: Call): Promise<number | 'next'> {
  return new Promise((resolve) => {
    const socket = new Socket();
    Object.defineProperty(socket, 'remoteAddress', { value: from });
    const req = new IncomingMessage(socket);
    Object.assign(req, { method, url, headers: { host: 'localhost:5180', ...headers } });
    req.push(null);
    const res = new ServerResponse(req);
    res.end = ((..._args: unknown[]) => { resolve(res.statusCode); return res; }) as typeof res.end;
    vite.middlewares.handle(req, res, () => resolve('next'));
  });
}

const write = (from: string, headers?: Record<string, string>) =>
  call({ method: 'PUT', url: '/builder-api/tracks/guard-test', from, headers: { 'content-type': 'application/json', ...headers } });

test('an unpaired device on the LAN never reaches the tracks API', async () => {
  const lan = { host: '192.168.1.10:5180' };
  assert.equal(await write('192.168.1.50', lan), 401);
  assert.equal(await call({ url: '/builder-api/tracks', from: '192.168.1.50', headers: lan }), 401);
  assert.equal(await write('192.168.1.50', { ...lan, authorization: 'Bearer not-a-device' }), 401);
  // A page asked for: sent to the dashboard to pair.
  assert.equal(await call({ url: '/', from: '192.168.1.50', headers: { ...lan, accept: 'text/html' } }), 302);
});

test('nor the models API', async () => {
  const lan = { host: '192.168.1.10:5180' };
  assert.equal(await call({ url: '/builder-api/models', from: '192.168.1.50', headers: lan }), 401);
  assert.equal(await call({ method: 'PUT', url: '/builder-api/models/guardTest', from: '192.168.1.50', headers: lan }), 401);
  assert.equal(await call({ url: '/builder-api/surfaces', from: '192.168.1.50', headers: lan }), 401);
  assert.equal(await call({ url: '/builder-api/models', from: '127.0.0.1' }), 200);
  // Pictures by name only, never a path.
  assert.equal(await call({ url: '/builder-api/surfaces/..%2FmodelFiles.ts', from: '127.0.0.1' }), 404);
});

test('a page on another host is refused, even from this PC', async () => {
  assert.equal(await write('127.0.0.1', { origin: 'https://evil.example' }), 403);
  assert.equal(await write('127.0.0.1', { origin: 'null' }), 403);
});

test('this PC, a page on this host from another port, and a paired device pass', async () => {
  assert.equal(await call({ url: '/builder-api/tracks', from: '127.0.0.1' }), 200);
  assert.equal(await call({ url: '/builder-api/tracks', from: '127.0.0.1', headers: { origin: 'http://localhost:5173' } }), 200);
  const lan = { host: '192.168.1.10:5180', origin: 'http://192.168.1.10:5173' };
  assert.equal(await call({ url: '/builder-api/tracks', from: '192.168.1.50', headers: { ...lan, authorization: `Bearer ${token}` } }), 200);
  assert.equal(await call({ url: '/builder-api/tracks', from: '192.168.1.50', headers: { ...lan, cookie: `${cookieOf(join(scratch, 'devices.json'))}=${token}` } }), 200);
});

test("an agent's endpoint is for programs on this PC: no paired device, and no web page", async () => {
  const ask = (from: string, headers: Record<string, string> = {}) => call({ method: 'GET', url: '/mcp', from, headers });
  // Past the guard, the endpoint itself answers that it takes POST alone.
  for (const from of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) assert.equal(await ask(from), 405);
  assert.equal(await ask('127.0.0.1', { host: '127.0.0.1:5180', origin: 'http://127.0.0.1:5180' }), 405);
  const lan = { host: '192.168.1.10:5180', authorization: `Bearer ${token}` };
  assert.equal(await ask('192.168.1.50', lan), 403);
  assert.equal(await ask('192.168.1.50', { authorization: `Bearer ${token}` }), 403); // though it says localhost
  assert.equal(await ask('192.168.1.50', { host: '192.168.1.10:5180' }), 401);
  // A page's name pointed at this PC (DNS rebinding), and pages elsewhere, this PC's other ports too.
  assert.equal(await ask('127.0.0.1', { host: 'evil.example:5180' }), 403);
  assert.equal(await ask('127.0.0.1', { host: 'localhost.evil.example' }), 403);
  for (const origin of ['https://evil.example', 'null', 'http://localhost:5173']) assert.equal(await ask('127.0.0.1', { origin }), 403, origin);
});
