import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { takeTurn } from './turn.ts';

test('a second heavy run waits for the first; a turn left by a program that is gone, or too long ago, is over', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'f-light-turn-')), file = join(folder, 'turn.json');
  try {
    writeFileSync(file, JSON.stringify({ pid: 2 ** 30, what: 'a run that crashed', at: Date.now() }));
    (await takeTurn('after a crash', file, 5))();
    writeFileSync(file, JSON.stringify({ pid: process.pid, what: 'its number is another program now', at: Date.now() - 2 * 3600_000 }));
    const over = await takeTurn('first', file, 5);
    let second = false;
    const waiting = takeTurn('second', file, 5).then((done) => { second = true; return done; });
    assert.equal(await takeTurn('in a hurry', file, 5, undefined, 20), undefined);
    await wait(40);
    assert.equal(second, false);
    over();
    (await waiting)();
    assert.equal(existsSync(file), false);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
