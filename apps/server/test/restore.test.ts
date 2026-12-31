// node/restore.sh with files for a database, and stand-ins for what only the test server has: whatever goes wrong,
// the database from before must still be there.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

// On Windows Git's: the bash on its PATH can be WSL's.
const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : '/bin/bash';
const script = readFileSync(join(import.meta.dirname, '../node/restore.sh'), 'utf8');

// The API: it does not start with a database that says "bad", and makes one where there is none.
const STUBS = {
  sudo: '"$@"',
  systemctl: `echo "$1" >> ~/calls; rm -f ~/runs
[ "$1" = stop ] || { cd "$BASE/data"; [ -e f-light.sqlite ] || echo new > f-light.sqlite; grep -q bad f-light.sqlite || touch ~/runs; }`,
  curl: '[ -e ~/runs ]',
  journalctl: 'true',
  sleep: 'true',
  install: 'cat "${@: -2:1}" > "${@: -1}"', // it gives the file to a user that is not here
};
const FULL_DISK = 'for last; do true; done; [ -d "$last" ] || last="$3"; echo half > "$last/f-light.sqlite"; exit 1';

function restore(copy: string, before: Record<string, string>, stubs: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'restore-')), data = join(dir, 'srv/data'), backups = join(dir, 'srv/backups');
  for (const folder of [data, join(dir, 'bin')]) mkdirSync(folder, { recursive: true });
  for (const [name, text] of Object.entries({ ...STUBS, ...stubs })) writeFileSync(join(dir, 'bin', name), `#!/bin/bash\n${text}\n`, { mode: 0o755 });
  for (const [name, text] of Object.entries(before)) writeFileSync(join(data, name), text);
  writeFileSync(join(dir, 'restore.sqlite'), copy);
  const { status, stdout, stderr } = spawnSync(bash, ['-c', 'export HOME="$PWD" BASE="$PWD/srv" PATH="$PWD/bin:$PATH"; exec bash -s'], { cwd: dir, input: script, encoding: 'utf8' });
  const read = (folder: string) => Object.fromEntries(readdirSync(folder).sort().map((name) => [name, readFileSync(join(folder, name), 'utf8')]));
  return {
    status, stdout, stderr, data: read(data), aside: existsSync(backups) ? readdirSync(backups).map((name) => read(join(backups, name))) : [],
    runs: existsSync(join(dir, 'runs')), calls: readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n').join(' '), sent: existsSync(join(dir, 'restore.sqlite')),
  };
}

test('a restore never loses the database from before', { skip: !existsSync(bash) && 'no bash here' }, async (t) => {
  const before = { 'f-light.sqlite': 'old', 'f-light.sqlite-wal': 'old wal' };
  await t.test('it works: the copy is in, without the old -wal, and the old one is kept', () => {
    const { status, stdout, data, aside, runs, sent } = restore('copy', before);
    assert.deepEqual({ status, data, aside, runs, sent }, { status: 0, data: { 'f-light.sqlite': 'copy' }, aside: [before], runs: true, sent: false });
    assert.match(stdout, /^\S+\/srv\/backups\/\d{8}T\d{6}Z-before-restore\n$/);
  });
  await t.test('no room to keep it aside: nothing is touched', () => {
    const { status, stderr, data, aside, runs, calls, sent } = restore('copy', before, { cp: FULL_DISK });
    assert.deepEqual({ status, data, aside, runs, calls, sent }, { status: 1, data: before, aside: [], runs: true, calls: 'stop start', sent: false });
    assert.match(stderr, /Nothing was changed/);
  });
  await t.test('the API does not start with the copy: the old one is back', () => {
    const { status, stderr, data, aside, runs, sent } = restore('bad', before);
    assert.deepEqual({ status, data, aside, runs, sent }, { status: 1, data: before, aside: [before], runs: true, sent: false });
    assert.match(stderr, /put back\.\n[^]*runs as before/);
  });
  await t.test('nor is there room to put the old one back: it stays aside, and the API stopped', () => {
    const { status, stderr, aside, runs } = restore('bad', before, { cp: `case "$*" in *' -t '*/srv/data' '*) exit 1 ;; *) exec /usr/bin/cp "$@" ;; esac` });
    assert.deepEqual({ status, aside, runs }, { status: 1, aside: [before], runs: false });
    assert.match(stderr, /API is stopped\. The database from before is in \S+-before-restore: /);
  });
  await t.test('no database there: it says so, and the API starts with a new one', () => {
    const { status, stderr, data, aside, runs } = restore('copy', {});
    assert.deepEqual({ status, data, aside, runs }, { status: 1, data: { 'f-light.sqlite': 'new\n' }, aside: [], runs: true });
    assert.match(stderr, /Nothing was changed.*none there/);
  });
});
