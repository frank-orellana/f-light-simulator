import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import test from 'node:test';
import { keepFile, keptFile } from '../src/keepFile.ts';

test('a file of the shared cache is whole for whoever reads it while others write it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'keep-')), file = join(dir, 'a', 'b.bin'), SIZE = 400_000;
  assert.equal(keptFile(file), undefined);
  keepFile(file, Buffer.alloc(SIZE, 1));
  const script = `const { keepFile } = await import(${JSON.stringify(new URL('../src/keepFile.ts', import.meta.url).href)}); for (let i = 0; i < 150; i++) keepFile(${JSON.stringify(file)}, Buffer.alloc(${SIZE}, 1 + i % 9));`;
  const writers = [0, 1].map(() => spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'ignore', 'inherit'] }));
  let running = writers.length;
  const codes = writers.map((w) => new Promise((done) => w.on('exit', (code) => { running--; done(code); })));
  while (running) {
    const got = keptFile(file); // nothing, for the instant in which Windows replaces it
    assert.ok(!got || (got.length === SIZE && got[0] === got[SIZE - 1]));
    await new Promise((r) => setTimeout(r, 1));
  }
  assert.deepEqual(await Promise.all(codes), [0, 0]);
  assert.deepEqual(readdirSync(join(dir, 'a')), ['b.bin']);
  assert.equal(readFileSync(file).length, SIZE);
  rmSync(dir, { recursive: true, force: true });
});
