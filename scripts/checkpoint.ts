// A checkpoint: the commit this copy is on, for testers: on the test server, the test site and in the four test apps, with the maps as drafts.
//   pnpm test-site checkpoint                 says what it would do; changes nothing
//   pnpm test-site checkpoint --yes           does it: some 25 minutes, in a clean copy that nobody pulls in meanwhile (pnpm job run checkpoint --heavy -- ...)
//   ... --maps=kbos,hoover-dam                only these maps' drafts (usual: every map that has one; --maps=none: no drafts)
//   ... --fly=kbos,hoover-dam                 the maps to fly on the site afterwards (usual: six big ones)
//   ... --no-apps                             without the Android and Windows apps
// In order: main's full check is green on exactly this commit; the test server's backup and its API, when the server or packages/core
// changed since the last checkpoint; the game; then at once the drafts with flights on the site, and the apps one by one. What each step
// said is in .cache/checkpoint/. Every checkpoint is a line in ~/.f-light/checkpoints.jsonl. It ends with 1 if a step failed.
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, createWriteStream, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { freemem, homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { followRun } from './githubRun.ts';
import { help } from './help.ts';

help(import.meta.url);
const args = process.argv.slice(2), wrong = args.find((a) => !/^--(yes|no-apps|maps=[\w,-]+|fly=[\w,-]+)$/.test(a));
if (wrong) stop(`Not an option: ${wrong} (pnpm test-site checkpoint --help)`);
const listed = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1].split(',').filter((slug) => slug !== 'none');

const root = resolve(import.meta.dirname, '..'), logs = join(root, '.cache/checkpoint'), record = join(homedir(), '.f-light/checkpoints.jsonl');
/** What one app's build takes at its peak; less, and Windows ends programs. */
const BUILD_GB = 6;
/** The largest maps, and those with the most of their own. */
const FLOWN = ['kbos', 'hoover-dam', 'national-mall', 'ksfo', 'grand-canyon', 'marshfield'];
const APPS = ['android --test', 'desktop build --test', 'android --dev', 'desktop build --dev'];

interface Checkpoint { at: string; commit: string; /** The commit whose API the test server runs. */ api: string; failed: string[] }

function stop(why: string): never {
  console.error(why);
  process.exit(1);
}
const git = (...what: string[]) => execFileSync('git', what, { cwd: root, encoding: 'utf8' }).trim();
const now = () => new Date().toTimeString().slice(0, 5);

const commit = git('rev-parse', 'HEAD');
const past = existsSync(record) ? readFileSync(record, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line) as Checkpoint) : [];
const lastApi = past.at(-1)?.api, apiChanged = !lastApi || !!git('diff', '--name-only', lastApi, commit, '--', 'apps/server', 'packages/core');
const maps = listed('maps'), fly = listed('fly') ?? FLOWN, apps = args.includes('--no-apps') ? [] : APPS;

git('fetch', '-q', 'origin', 'main');
const unready = [
  ...(git('status', '--porcelain') ? ['this copy has changes that are not committed'] : []),
  ...(git('rev-parse', 'origin/main') !== commit ? ['this copy is not on the newest commit of main (pnpm ship, or git pull --rebase)'] : []),
];
console.log([`Checkpoint of ${git('log', '-1', '--format=%h %s')}`,
  `  API: ${apiChanged ? `a backup, then the new one (${lastApi ? `server or core changed since ${lastApi.slice(0, 8)}` : 'no checkpoint on record'})` : `stays (nothing changed in it since ${lastApi!.slice(0, 8)})`}`,
  `  drafts: ${maps ? maps.join(', ') || 'none' : 'every map that has one'}`, `  flown on the site: ${fly.join(', ') || 'none'}`, `  apps: ${apps.join(', ') || 'none'}`,
  ...unready.map((why) => `Not yet: ${why}.`)].join('\n'));
if (!args.includes('--yes')) {
  console.log('Nothing was changed. To do it: --yes');
  process.exit();
}
if (unready.length) process.exit(1);

rmSync(logs, { recursive: true, force: true });
mkdirSync(logs, { recursive: true });
const failed: string[] = [];
/** Runs a command of ours, its words in a file of its own; true when it went well. `say`: the lines worth showing. */
async function step(name: string, command: string, say?: RegExp): Promise<boolean> {
  if (git('rev-parse', 'HEAD') !== commit) { failed.push(name); console.log(`${now()} FAIL ${name}: this copy has moved to another commit`); return false; }
  const from = Date.now(), file = join(logs, `${name.replaceAll(/\W+/g, '-')}.txt`), out = createWriteStream(file);
  let text = '';
  const code = await new Promise<number>((done) => {
    const child = spawn(`pnpm ${command}`, { cwd: root, shell: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (data: Buffer) => { text += data; out.write(data); });
    child.on('close', (ended) => done(ended ?? 1));
  });
  out.end();
  console.log(`${now()} ${code ? 'FAIL' : 'ok  '} ${name}, ${Math.round((Date.now() - from) / 1000)} s${code ? `: ${file}` : ''}`);
  if (say) for (const line of text.split(/\r?\n/)) if (say.test(line)) console.log(`       ${line.trim()}`);
  if (code) failed.push(name);
  return !code;
}

console.log(`${now()} waiting for main's check`);
if (!await followRun('--branch', 'main', '--commit', commit)) stop("Main's check is not green on this commit: nothing was published.");
if (apiChanged && !(await step('backup', 'test-site backup') && await step('api', 'test-site deploy-api'))) stop('The API did not get there: the game stays as it was.');
if (!await step('web', 'test-site deploy-web --yes', / has build |does not show it yet/)) stop('The game did not get there.');

async function onSite() {
  if (maps?.length !== 0) await step('drafts', `places drafts ${maps?.join(' ') ?? ''}`, /^\S+ {2,}/);
  if (fly.length) await step('flights', `test-site fly ${fly.join(' ')}`, /^(ok|FAIL|Pictures)/);
}
async function build() {
  for (const app of apps) {
    while (freemem() < BUILD_GB * 2 ** 30) await wait(15_000);
    await step(app, app, /^\s*"?version"?:/);
  }
}
await Promise.all([onSite(), build()]);
const done: Checkpoint = { at: new Date().toISOString(), commit, api: apiChanged ? commit : lastApi!, failed };
appendFileSync(record, JSON.stringify(done) + '\n');
console.log(failed.length ? `Checkpoint ${commit.slice(0, 8)}, but not all went well: ${failed.join(', ')}` : `Checkpoint ${commit.slice(0, 8)} is ready.`);
process.exit(failed.length ? 1 : 0);
