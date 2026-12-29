// Which open editor windows answer an agent (editorWindows.ts): this PC's and paired devices', the one
// last used first, whatever their clocks say; never an unpaired device's.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';
import type { ViteDevServer } from 'vite';

const scratch = mkdtempSync(join(tmpdir(), 'f-light-editor-windows-')), devices = join(scratch, 'devices.json');
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const pair = (...tokens: string[]) => writeFileSync(devices, JSON.stringify({ devices: tokens.map((token) => ({
  id: token, name: token, tokenHash: hash(`dashboard-${token}`), toolTokenHash: hash(token), createdAt: 0, lastSeenAt: 0, expiresAt: null,
})) }));
process.env.DASHBOARD_DEVICES = devices; // before the guard is loaded
const { editorWindows } = await import('../editorWindows.ts');
after(() => rmSync(scratch, { recursive: true, force: true }));

let ws: EventEmitter, windows: ReturnType<typeof editorWindows>;
beforeEach(() => {
  pair('phone', 'tablet');
  ws = new EventEmitter();
  windows = editorWindows({ ws } as unknown as Pick<ViteDevServer, 'ws'>);
});

/** A window's connection; it answers each question with its name. */
function open(name: string, from: string, headers: Record<string, string> = {}) {
  const socket = new EventEmitter(), lan = from !== '127.0.0.1';
  const host = lan ? '192.168.1.10:5180' : 'localhost:5180';
  ws.emit('connection', socket, { socket: { remoteAddress: from, localAddress: lan ? '192.168.1.10' : from }, headers: { host, origin: `http://${host}`, ...headers } });
  const client = { socket, send: (_: string, { n }: { n: number }) => ws.emit('agent:reply', { n, answer: name }, client) };
  return { usedAgo: (ms: number | null) => ws.emit('agent:editor', ms, client), close: () => socket.emit('close') };
}
const phone = (token = 'phone', from = '192.168.1.50') => open(token, from, { authorization: `Bearer ${token}` });
const who = async () => Promise.all((await windows()).map(async (w) => [await w.ask('state', {}) as unknown, w.on]));
const PC = ['pc', 'this PC'], PHONE = ['phone', 'a paired device'], TABLET = ['tablet', 'a paired device'];

test('the window last used answers first, on whichever device', async () => {
  const pc = open('pc', '127.0.0.1'), one = phone(), two = phone('tablet', '192.168.1.51');
  pc.usedAgo(1000);
  one.usedAgo(500_000);
  two.usedAgo(1.7e12); // never used
  assert.deepEqual(await who(), [PC, PHONE, TABLET]);
  one.usedAgo(0);
  assert.deepEqual(await who(), [PHONE, PC, TABLET]);
  one.close();
  two.usedAgo(null);
  assert.deepEqual(await who(), [PC]);
});

test('an unpaired device never answers, nor a page of another host', async () => {
  open('pc', '127.0.0.1').usedAgo(1000);
  phone('stranger').usedAgo(0);
  open('stranger', '192.168.1.50').usedAgo(0);
  open('other page', '127.0.0.1', { origin: 'https://evil.example' }).usedAgo(0);
  assert.deepEqual(await who(), [PC]);
});

test('a device unpaired while its window is open answers no more', async () => {
  open('pc', '127.0.0.1').usedAgo(1000);
  phone().usedAgo(0);
  assert.deepEqual(await who(), [PHONE, PC]);
  pair('tablet');
  assert.deepEqual(await who(), [PC]);
});
