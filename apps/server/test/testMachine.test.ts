import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { TEST_SITE } from '../../web/testServers.ts';
import { testMachine } from '../scripts/testMachine.ts';

const file = join(mkdtempSync(join(tmpdir(), 'test-server-')), 'test-server.json');
const read = (content: object) => { writeFileSync(file, JSON.stringify(content)); return testMachine(file); };

test('the test server lets in the test site by itself, once, and the other origins', () => {
  assert.deepEqual(read({ host: 'a@b', key: 'k', origins: `http://localhost:5173,${TEST_SITE}` }), { host: 'a@b', key: 'k', origins: [TEST_SITE, 'http://localhost:5173'] });
  assert.deepEqual(read({ host: 'a@b', key: 'k' }).origins, [TEST_SITE]);
  assert.throws(() => read({ host: 'a@b', key: 'k', origins: "https://a.example.com' rm" }), /"origins" in .*test-server\.json/);
  assert.throws(() => read({ host: 'a@b' }), /needs "host" and "key"/);
  assert.throws(() => testMachine(`${file}.none`), /is missing/);
});
