// The local server's admin token (scripts/devAdminToken.ts): a new one per start, readable by the
// tools on this PC, and added to the calls they pass on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { devTokenFile, newDevToken, readDevToken, withDevToken } from '../../../scripts/devAdminToken.ts';

test('each port has its own token: a second server does not take the first one\'s away', () => {
  const { API_PORT: port, F_LIGHT_DEV_TOKEN_FILE: file } = process.env;
  delete process.env.F_LIGHT_DEV_TOKEN_FILE;
  try {
    delete process.env.API_PORT;
    const main = devTokenFile();
    process.env.API_PORT = '8787';
    assert.equal(devTokenFile(), main);
    process.env.API_PORT = '8788';
    assert.notEqual(devTokenFile(), main);
  } finally {
    if (port === undefined) delete process.env.API_PORT; else process.env.API_PORT = port;
    if (file !== undefined) process.env.F_LIGHT_DEV_TOKEN_FILE = file;
  }
});

test('pnpm dev makes a new token each start; the tools read the newest', () => {
  const dir = mkdtempSync(join(tmpdir(), 'f-light-token-'));
  const before = process.env.F_LIGHT_DEV_TOKEN_FILE;
  process.env.F_LIGHT_DEV_TOKEN_FILE = join(dir, 'nested', 'dev-admin-token');
  try {
    assert.equal(readDevToken(), undefined);
    assert.deepEqual(withDevToken({ accept: 'json' }), { accept: 'json' });
    const first = newDevToken();
    assert.match(first, /^[\w-]{43}$/);
    assert.equal(readDevToken(), first);
    const second = newDevToken();
    assert.notEqual(second, first);
    assert.deepEqual(withDevToken({ authorization: 'Bearer a-device', accept: 'json' }), { authorization: `Bearer ${second}`, accept: 'json' });
    if (process.platform !== 'win32') assert.equal(statSync(process.env.F_LIGHT_DEV_TOKEN_FILE).mode & 0o077, 0, 'this user only');
  } finally {
    if (before === undefined) delete process.env.F_LIGHT_DEV_TOKEN_FILE;
    else process.env.F_LIGHT_DEV_TOKEN_FILE = before;
    rmSync(dir, { recursive: true, force: true });
  }
});
