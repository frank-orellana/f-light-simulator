// pnpm ship BRANCH on throwaway repositories: a "GitHub" on the disk, a copy of it that ships, and a pnpm that only plays the checks.
import assert from 'node:assert/strict';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

/** Plays `pnpm check`: fails where both halves of a fault are, and waits for a file where the test says so. */
const PNPM = `
import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
const [what, ...rest] = process.argv.slice(2);
appendFileSync(process.env.PNPM_LOG, [what, ...rest.filter((a) => a === '--full'), process.cwd()].join(' ') + '\\n');
if (what !== 'check') process.exit();
if (process.env.HOLD) {
  writeFileSync(process.env.HOLD + '.here', '');
  for (let i = 0; i < 3000 && !existsSync(process.env.HOLD); i++) await new Promise((done) => { setTimeout(done, 20); });
}
process.exit(existsSync('half-a') && existsSync('half-b') ? 1 : 0);
`;

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'f-light-ship-')), at = (name: string) => join(root, name);
  const ships = new Set<ChildProcess>();
  t.after(() => {
    for (const ship of ships) ship.kill();
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  });
  const home = at('home'), bin = at('bin'), log = at('pnpm.log');
  for (const folder of [home, bin]) mkdirSync(folder);
  writeFileSync(at('pnpm.mjs'), PNPM);
  writeFileSync(log, '');
  writeFileSync(join(bin, 'pnpm'), `#!/bin/sh\nexec node "${at('pnpm.mjs')}" "$@"\n`);
  chmodSync(join(bin, 'pnpm'), 0o755);
  writeFileSync(join(bin, 'pnpm.cmd'), `@node "${at('pnpm.mjs')}" %*\r\n`);
  const path = Object.keys(process.env).find((key) => key.toUpperCase() === 'PATH')!;
  const env = { ...process.env, [path]: `${bin}${delimiter}${process.env[path]}`, HOME: home, USERPROFILE: home, PNPM_LOG: log, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@test', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@test' };
  const git = (copy: string, ...args: string[]) => execFileSync('git', args, { cwd: at(copy), encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const commit = (copy: string, files: Record<string, string>, message: string) => {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(at(copy), name), text);
    git(copy, 'add', '-A');
    git(copy, 'commit', '-q', '-m', message);
  };
  mkdirSync(at('github'));
  git('github', 'init', '-q', '--bare', '-b', 'main');
  const clone = (name: string) => { git('.', 'clone', '-q', at('github'), name); };
  mkdirSync(at('first/scripts'), { recursive: true });
  git('first', 'init', '-q', '-b', 'main');
  for (const file of ['ship.mjs', 'githubRun.ts', 'help.ts']) cpSync(join(import.meta.dirname, file), join(at('first/scripts'), file));
  commit('first', { 'package.json': '{"type":"module"}', 'pnpm-lock.yaml': '', shared: 'one\ntwo\nthree\n' }, 'start');
  git('first', 'remote', 'add', 'origin', at('github'));
  git('first', 'push', '-q', '-u', 'origin', 'main');
  clone('worker');
  clone('copy');
  return {
    at, git, clone,
    /** A branch on GitHub, begun where main is now in the worker's copy. */
    branch: (name: string, ...commits: [Record<string, string>, string][]) => {
      git('worker', 'switch', '-q', '-c', name, 'origin/main');
      for (const [files, message] of commits) commit('worker', files, message);
      git('worker', 'push', '-q', 'origin', name);
    },
    /** Main moves on GitHub. */
    moveMain: (files: Record<string, string>, message: string) => {
      git('first', 'pull', '-q', '--rebase');
      commit('first', files, message);
      git('first', 'push', '-q');
    },
    ship: (args: string[], { copy = 'copy', hold }: { copy?: string; hold?: string } = {}) => new Promise<{ code: number | null; said: string }>((done) => {
      const child = spawn(process.execPath, ['scripts/ship.mjs', ...args], { cwd: at(copy), env: { ...env, ...(hold && { HOLD: at(hold) }) } });
      ships.add(child);
      let said = '';
      for (const out of [child.stdout, child.stderr]) out.on('data', (data) => { said += data; });
      child.on('close', (code) => { ships.delete(child); done({ code, said }); });
    }),
    /** Main's commits on GitHub, the newest first. */
    main: () => git('github', 'log', '--format=%s', 'main').split('\n'),
    branches: () => git('github', 'branch', '--format=%(refname:short)').split('\n').sort(),
    checks: () => execFileSync(process.execPath, ['-p', `require('fs').readFileSync(${JSON.stringify(log)}, 'utf8')`], { encoding: 'utf8' }).split('\n').filter((line) => line.startsWith('check')),
    /** All that a ship which changes nothing leaves as it is: this copy, its branches, its worktrees, and GitHub. */
    state: (copy = 'copy') => [git(copy, 'status', '--porcelain'), git(copy, 'branch', '--show-current'), git(copy, 'rev-parse', 'HEAD'), git(copy, 'branch', '--format=%(refname) %(objectname)'),
      git(copy, 'worktree', 'list'), git('github', 'for-each-ref')].join('\n'),
    left: () => (existsSync(join(home, '.f-light', 'ship')) ? readdirSync(join(home, '.f-light', 'ship')) : []),
  };
}
/** Until these ships are all in their check; what one said that ended before. */
async function inCheck(holds: string[], ships: Promise<{ said: string }>[]) {
  let over: string | undefined;
  for (const ship of ships) void ship.then(({ said }) => { over ??= said; });
  while (!holds.every((hold) => existsSync(`${hold}.here`))) {
    if (over !== undefined) assert.fail(`it ended before its check: ${over}`);
    await wait(20);
  }
}

test('a branch that main has not moved from becomes main as it is, with no check', async (t) => {
  const s = setup(t);
  s.branch('work', [{ a: '1' }, 'a']);
  const tip = s.git('github', 'rev-parse', 'work'), { code, said } = await s.ship(['work']);
  assert.equal(code, 0, said);
  assert.equal(s.git('github', 'rev-parse', 'main'), tip);
  assert.deepEqual([s.branches(), s.checks(), s.git('copy', 'rev-parse', 'HEAD')], [['main'], [], tip]);
});

test('main has moved: the commits go on top of it, one by one, checked there and not here; the branch and the folder go', async (t) => {
  const s = setup(t);
  s.branch('work', [{ a: '1' }, 'a'], [{ b: '1' }, 'b']);
  s.moveMain({ c: '1' }, 'c');
  const { code, said } = await s.ship(['work', '--full']);
  assert.equal(code, 0, said);
  assert.deepEqual(s.main(), ['b', 'a', 'c', 'start']);
  assert.deepEqual(s.branches(), ['main']);
  const [check, ...more] = s.checks();
  assert.match(check, /^check --full .*[\\/]\.f-light[\\/]ship[\\/]\d+$/);
  assert.equal(more.length, 0);
  assert.equal(s.git('copy', 'rev-parse', 'HEAD'), s.git('github', 'rev-parse', 'main'), 'taken in here');
  assert.deepEqual(s.left(), []);
});

test('a conflict stops it: nothing pushed, and all as it was', async (t) => {
  const s = setup(t);
  s.branch('work', [{ a: '1' }, 'a'], [{ shared: 'one\n2\nthree\n' }, 'two']);
  s.moveMain({ shared: 'one\nzwei\nthree\n' }, 'zwei');
  // Work of someone's in the copy that ships, and one of its branches where the commits are.
  writeFileSync(s.at('copy/half-done'), '');
  s.git('copy', 'fetch', '-q');
  s.git('copy', 'branch', '-q', '--no-track', 'mine', 'origin/work');
  const before = s.state(), { code, said } = await s.ship(['work']);
  assert.equal(code, 1);
  assert.match(said, /conflict in:\nshared\nNothing was pushed or changed/);
  assert.equal(s.state(), before);
  assert.deepEqual([s.checks(), s.left()], [[], []]);
});

test('each passes alone and both together fail: not pushed, and all as it was', async (t) => {
  const s = setup(t);
  s.branch('work', [{ 'half-a': '' }, 'a']);
  s.moveMain({ 'half-b': '' }, 'b');
  const before = s.state(), { code, said } = await s.ship(['work']);
  assert.equal(code, 1);
  assert.match(said, /Not pushed: the checks of work on top of main fail/);
  assert.equal(s.state(), before);
  assert.deepEqual([s.checks().length, s.left()], [1, []]);
});

test('two ships at once: both arrive, and the later one is checked again on top of the other', async (t) => {
  const s = setup(t);
  s.clone('other');
  s.branch('one', [{ a: '1' }, 'a']);
  s.branch('two', [{ b: '1' }, 'b']);
  s.moveMain({ c: '1' }, 'c');
  const one = s.ship(['one'], { hold: 'go-one' }), two = s.ship(['two'], { copy: 'other', hold: 'go-two' });
  await inCheck([s.at('go-one'), s.at('go-two')], [one, two]);
  writeFileSync(s.at('go-one'), '');
  const first = await one;
  assert.equal(first.code, 0, first.said);
  writeFileSync(s.at('go-two'), '');
  const second = await two;
  assert.equal(second.code, 0, second.said);
  assert.match(second.said, /Someone pushed meanwhile/);
  assert.deepEqual(s.main(), ['b', 'a', 'c', 'start']);
  assert.deepEqual([s.branches(), s.checks().length, s.left()], [['main'], 3, []]);
});

test('two at once that do not go together: the later one is not pushed', async (t) => {
  const s = setup(t);
  s.branch('one', [{ 'half-a': '' }, 'a']);
  s.branch('two', [{ 'half-b': '' }, 'b']);
  s.moveMain({ c: '1' }, 'c');
  // Both from one copy.
  const one = s.ship(['one'], { hold: 'go-one' }), two = s.ship(['two'], { hold: 'go-two' });
  await inCheck([s.at('go-one'), s.at('go-two')], [one, two]);
  writeFileSync(s.at('go-one'), '');
  assert.equal((await one).code, 0);
  writeFileSync(s.at('go-two'), '');
  assert.equal((await two).code, 1);
  assert.deepEqual([s.main(), s.branches(), s.left()], [['a', 'c', 'start'], ['main', 'two'], []]);
});

test('commits that main has already under another name are not pushed again; a branch that grew meanwhile stays', async (t) => {
  const s = setup(t);
  s.branch('work', [{ a: '1' }, 'a']);
  s.moveMain({ a: '1' }, 'a, put in by hand');
  const known = await s.ship(['work']);
  assert.match(known.said, /work is in main already/);
  assert.deepEqual([known.code, s.main(), s.branches(), s.checks()], [0, ['a, put in by hand', 'start'], ['main'], []]);

  s.git('worker', 'fetch', '-q');
  s.branch('more', [{ d: '1' }, 'd']);
  s.moveMain({ e: '1' }, 'e');
  const more = s.ship(['more'], { hold: 'go' });
  await inCheck([s.at('go')], [more]);
  writeFileSync(s.at('worker/later'), '');
  s.git('worker', 'add', '-A');
  s.git('worker', 'commit', '-q', '-m', 'later');
  s.git('worker', 'push', '-q', 'origin', 'more');
  writeFileSync(s.at('go'), '');
  const { code, said } = await more;
  assert.equal(code, 0, said);
  assert.match(said, /more was not deleted on GitHub/);
  assert.deepEqual([s.main().slice(0, 2), s.branches()], [['d', 'e'], ['main', 'more']]);
});
