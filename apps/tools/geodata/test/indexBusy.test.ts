// Two bakes begun at the same moment open the index together: one waits for the other, and none dies with "database is locked".
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const folder = mkdtempSync(join(tmpdir(), 'index-busy-'));
process.env.F_LIGHT_DATA = folder;
const { openIndex } = await import('../src/db.ts');
after(() => { rmSync(folder, { recursive: true, force: true }); });

test('an index another process writes to is waited for', async () => {
  const db = openIndex(), code = `console.log('here'); const { openIndex } = await import(${JSON.stringify(import.meta.resolve('../src/db.ts'))}); console.log('opening'); openIndex().close(); console.log('open');`;
  db.exec('BEGIN IMMEDIATE');
  const other = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }), ended = once(other, 'exit');
  let said = '', wrong = '';
  other.stderr.on('data', (text) => { wrong += text; });
  await new Promise<void>((done) => {
    other.stdout.on('data', (text) => { said += text; if (said.includes('opening')) done(); });
    other.on('exit', () => { done(); });
  });
  await new Promise((done) => { setTimeout(done, 300); });
  assert.doesNotMatch(said, /open\n/, 'it waits');
  db.exec('COMMIT');
  db.close();
  assert.deepEqual(await ended, [0, null], wrong);
  assert.match(said, /open\n/);
});
