import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import type { NetworkInterfaceInfo } from 'node:os';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { appBuild, computerAddresses } from './appBuild.ts';

const at = (address: string, internal = false) => [{ address, family: 'IPv4', internal } as NetworkInterfaceInfo];
const folder = mkdtempSync(join(tmpdir(), 'addresses-')), file = join(folder, 'addresses.json'), none = join(folder, 'none.json');

test('the addresses written down are used in their order; without them, those found, by cable first', () => {
  const found = { 'Wi-Fi': at('192.168.0.11'), 'vEthernet (WSL)': at('172.20.0.1'), Ethernet: at('192.168.0.10'), Loopback: at('127.0.0.1', true), Public: at('8.8.8.8') };
  assert.deepEqual(computerAddresses(none, found), ['192.168.0.10', '192.168.0.11']);
  assert.deepEqual(computerAddresses(none, {}), []);
  writeFileSync(file, '["192.168.0.11", "192.168.0.12"]');
  assert.deepEqual(computerAddresses(file, found), ['192.168.0.11', '192.168.0.12']);
  for (const wrong of ['[]', '{}', '[5]', '["http://192.168.0.10"]', '["192.168.0.10:5173"]']) {
    writeFileSync(file, wrong);
    assert.throws(() => computerAddresses(file, found), /must be a list/, wrong);
  }
});

test('--server= is the only address, and the other apps have none', () => {
  const dev = appBuild(['--dev', '--server=http://10.0.0.5:5174/x']);
  assert.deepEqual([dev.computers, dev.store, dev.api], [['http://10.0.0.5:5174'], 'http://10.0.0.5:5174/places-dev', 'http://10.0.0.5:5174/api']);
  for (const args of [['--test'], []]) assert.deepEqual(appBuild(args).computers, []);
});

test('the test app shows the maps that are not released; the players\' own has no developer feature', () => {
  assert.ok(appBuild(['--test']).features.split(',').includes('drafts'));
  assert.equal(appBuild([]).features, '');
});
