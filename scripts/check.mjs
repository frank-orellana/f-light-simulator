// Everything that must hold before a push, at once and in a few lines: lint, types and tests of what
// differs from origin/main and of all that uses it (scope.ts); of everything when core, the lockfile, a
// tsconfig or the lint rules changed. What already passed here on the same files is not run again.
// Says nothing more about what passes; shows what fails.
//   pnpm check          lint, types and tests of what changed
//   pnpm check --full   of everything, each run anew; also the production build, its brand check, the smoke test (a flight), the
//                       settings, controller setup and builder (pnpm playthrough screen tool) and
//                       the render guard's visit (pnpm renders)
//   pnpm check --browser   only what --full adds to lint, types and tests: GitHub does the two side by side
//                       (--part 2/3: the second of three parts of its screens, for as many machines; the first does the rest too)
//   pnpm check --only tests   the tests without lint and types; --only code: lint and types without them. Two of GitHub's machines share it so
//   pnpm check --github    all of it, of the commit you are on, on GitHub's machines (--no-renders: nothing here; checkOnGitHub.ts)
// A check of everything that finds another heavy run on this computer waits two minutes for it; then GitHub checks the commit, if all is committed.
import { execFileSync, spawn } from 'node:child_process';
import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statfsSync, writeFileSync } from 'node:fs';
import { availableParallelism, constants, setPriority, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { help } from './help.ts';
import { createScope, fromGit } from './scope.ts';
import { takeTurn } from './turn.ts';

help(import.meta.url);
if (process.argv.includes('--github')) {
  await import('./checkOnGitHub.ts');
  process.exit();
}

const root = fileURLToPath(new URL('..', import.meta.url));
const browser = process.argv.includes('--browser') && !process.argv.includes('--full');
const part = browser && process.argv.includes('--part') ? process.argv[process.argv.indexOf('--part') + 1] : undefined;
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : undefined;
if (only !== undefined && !['tests', 'code'].includes(only)) throw new Error(`--only ${only}: use tests or code`);
const full = browser || process.argv.includes('--full');

// GitHub checks everything, whatever its command says.
const everyStep = full || !!process.env.CI;
// The computer stays usable: what else runs on it goes first, and each test run has a few processes
// (--test-concurrency in the projects' package.json). What is started from here inherits it.
if (!process.env.CI) setPriority(constants.priority.PRIORITY_BELOW_NORMAL);

// The other projects' build only checks types; the web app's also builds. Each has unit tests.
const PROJECTS = [
  ['@f-light/core', 'packages/core'], ['@f-light/server', 'apps/server'],
  ...['asset-pipeline', 'race-track-builder', 'game-controllers', 'geodata', 'app-updates'].map((name) => [name, `apps/tools/${name}`]),
];
/** The projects that `pnpm lint` goes through. */
const LINTED_PROJECTS = globSync(['apps/*/src', 'apps/tools/*/src', 'packages/core/src'], { cwd: root }).map((src) => src.replaceAll('\\', '/').replace(/\/src$/, ''));
const ESLINT = 'node node_modules/eslint/bin/eslint.js --max-warnings 0';
/** Each step's name, its command and the folder of the project it checks (none: all of them). */
const EVERY = [
  // As `pnpm lint`, each project by itself: its types are its own anyway, and together they took longer than all else.
  ...LINTED_PROJECTS.map((folder) => [`lint: ${folder.split('/').pop()}`, `${ESLINT} "${folder}/src/**/*.{ts,vue}"`, folder]),
  ['unused code', 'pnpm knip'],
  ['docs', 'node scripts/docs.ts'],
  ['types: web', 'pnpm --filter @f-light/web exec vue-tsc --noEmit', 'apps/web'],
  // Its tests and browser tools, with Node's types (apps/web/tsconfig.test.json).
  ['types: web tests', 'pnpm --filter @f-light/web exec tsc --noEmit -p tsconfig.test.json', 'apps/web'],
  ...PROJECTS.map(([name, folder]) => [`types: ${name.replace('@f-light/', '')}`, `pnpm --filter ${name} build`, folder]),
  ...PROJECTS.map(([name, folder]) => [`tests: ${name.replace('@f-light/', '')}`, `pnpm --filter ${name} test`, folder]),
  ['types: virtual-controller', 'pnpm --filter virtual-controller build', 'apps/tools/virtual-controller'], // played by hand: it needs its Pico
  ['types: scripts', 'pnpm exec tsc --noEmit -p scripts/tsconfig.json', 'scripts'],
  ['tests: scripts', 'node --test "scripts/!(lessons).test.ts"', 'scripts'],
  ['tests: lessons', 'node --import ./scripts/lessons/register.mjs --test scripts/lessons.test.ts', 'scripts'],
  // The web app's types and build are above; its tests are scans of its sources and profile
  // sync's run through Vite's module loader, with no browser.
  ['tests: web', 'pnpm --filter @f-light/web test', 'apps/web'],
  // The desktop app: its scripts and Electron files' types, and its rules (policy.cjs).
  ['types: desktop', 'pnpm --filter @f-light/desktop build', 'apps/desktop'],
  ['tests: desktop', 'pnpm --filter @f-light/desktop test', 'apps/desktop'],
];
// The longest go first: one begun last is waited for alone.
const LONGEST = ['tests: core', 'lint: web', 'tests: web', 'tests: geodata', 'tests: asset-pipeline'], turnOf = ([name]) => (LONGEST.includes(name) ? LONGEST.indexOf(name) : LONGEST.length);
const STEPS = EVERY.filter(([name]) => !only || name.startsWith('tests: ') === (only === 'tests')).sort((a, b) => turnOf(a) - turnOf(b));
const FULL = [
  ['web: build', 'pnpm --filter @f-light/web build:bundle'],
  ['web: smoke test', 'pnpm --filter @f-light/web smoke:built'],
  // Every setting, the controller setup, a flight that fails, the track builder and the model
  // editor (pnpm playthrough for the rest).
  ['web: screens', `node apps/web/e2e/playthrough.ts screen tool${part ? ` --part ${part}` : ''}`],
  // The controllers app's Record, played from start to end over the owner's own Xbox entry.
  ['controllers: record', 'node apps/web/e2e/record.ts'],
  // GitHub draws in software, too slowly to tell what renders every frame.
  ...(process.env.CI ? [] : [['web: renders', 'node apps/web/e2e/renders.ts']]),
].filter(([name]) => !part || part.startsWith('1/') || name === 'web: screens');

// What Node makes of each source is kept for the next process that reads it: hundreds of test files load the same ones.
const NODE_COMPILE_CACHE = `${root}node_modules/.cache/f-light/compiled`;

// The tests' temporary folders go into one that is removed at the end: left behind, they had filled 8 GB of the disk by
// January 2027. Only theirs: Playwright and others keep what they use again in the usual place.
const temp = mkdtempSync(join(tmpdir(), 'f-light-check-'));
process.on('exit', () => {
  try { rmSync(temp, { recursive: true, force: true, maxRetries: 3 }); } catch { /* a program that a test started still holds it */ }
});
const { bavail, bsize } = statfsSync(temp), freeGB = (bavail * bsize) / 1e9;
if (!process.env.CI && freeGB < 10) console.log(`Only ${freeGB.toFixed(1)} GB free on the disk of ${tmpdir()}: make room first, steps fail in odd ways when it is full.`);

const run = ([name, command]) => new Promise((resolve) => {
  const started = Date.now();
  let output = '';
  const child = spawn(command, { cwd: root, shell: true, env: { ...process.env, NODE_COMPILE_CACHE, ...(name.startsWith('tests') && { TEMP: temp, TMP: temp, TMPDIR: temp }) } });
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });
  child.on('error', (error) => { output += `\n${error.message}\n`; });
  child.on('close', (code, signal) => {
    const passed = code === 0;
    if (signal) output = `Terminated by ${signal}\n${output}`;
    if (code && !output.trim()) output = `It said nothing and ended with code ${code}.`;
    const seconds = ((Date.now() - started) / 1000).toFixed(0);
    const tests = [...output.matchAll(/(?:ℹ|#) (pass|fail) (\d+)/g)].map(([, what, n]) => `${n} ${what}`).join(', ');
    console.log(`${passed ? 'ok  ' : 'FAIL'} ${name.padEnd(20)} ${seconds.padStart(3)} s${tests ? `  ${tests}` : ''}`);
    // A step that passed keeps its output to itself, but not GitHub's warnings (a playthrough run right the second time),
    // nor which screens a part had and how long each took.
    if (passed) for (const line of output.split('\n')) if (line.startsWith('::warning::') || (part && /^ok   (screen|tool) /.test(line))) console.log(line);
    resolve(passed ? undefined : { name, command, output });
  });
});

/** The steps to run, each with the mark of the files it reads. */
function plan() {
  if (everyStep) return STEPS.map((step) => ({ step }));
  const tree = fromGit(root), scope = createScope(tree), { changed } = tree;
  const all = !changed || scope.everything(changed);
  console.log(all ? 'Checking everything: the change reaches it all.' : `Checking what ${changed.length} changed files reach; pnpm check --full checks everything.`);
  const files = all ? [] : scope.toLint(changed);
  const steps = STEPS.flatMap(([name, command, project]) => {
    if (!all && project && !scope.affected(project, changed)) return [];
    if (!all && name === 'unused code' && !changed.some((file) => /\.(ts|vue|mjs|cjs|js|json)$/.test(file))) return [];
    if (!all && name.startsWith('lint')) {
      const own = files.filter((file) => file.startsWith(`${project}/`));
      if (!own.length) return [];
      // Past this the list no longer fits a command line.
      if (own.length <= MOST_LINTED) command = `${ESLINT} ${own.map((file) => `"${file}"`).join(' ')}`;
    }
    // The documents each time: a file that is gone is a fault in them too, and it is over at once.
    return [{ step: [name, command], mark: name === 'docs' ? undefined : `${process.version} ${scope.mark(project)}` }];
  });
  const left = steps.filter(({ step, mark }) => !mark || passedBefore[step[0]] !== mark);
  if (left.length < steps.length) console.log(`Passed already on the same files: ${steps.filter((s) => !left.includes(s)).map(({ step }) => step[0]).join(', ')}`);
  return left;
}

const MOST_LINTED = 100;
const MEMORY = `${root}node_modules/.cache/f-light/check.json`;
let passedBefore = {};
try { passedBefore = JSON.parse(readFileSync(MEMORY, 'utf8')); } catch { /* the first check here */ }

const failed = [];
const queue = browser ? [] : plan();
// Lint and types of everything take some 6 GB: one copy of the repo at a time, and one at a time in the browser.
const turn = async (part, most) => (process.env.CI ? () => {} : takeTurn(`${part} of pnpm check in ${root}`, undefined, undefined, undefined, most));
/** So long it waits for another heavy run, ms: a bake can take hours, GitHub checks a commit in seven minutes. */
const PATIENCE = 2 * 60_000;
const committed = () => !execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim();
let over = queue.length >= STEPS.length / 2 ? await turn('lint, types and tests', committed() ? PATIENCE : Infinity) : () => {};
if (!over) {
  console.log('It still runs: GitHub checks this commit instead.');
  process.argv.push('--no-renders');
  await import('./checkOnGitHub.ts'); // ends the program
}
await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, async () => {
  for (let next = queue.shift(); next; next = queue.shift()) {
    const failure = await run(next.step);
    if (failure) failed.push(failure);
    else if (next.mark) passedBefore[next.step[0]] = next.mark;
  }
}));
if (!everyStep) {
  mkdirSync(dirname(MEMORY), { recursive: true });
  writeFileSync(MEMORY, JSON.stringify(passedBefore, null, 1));
}
over();
// Fly the exact bundle that passed the brand check.
if (full && !failed.length) {
  over = await turn('the build and its flights');
  for (const step of FULL) {
    const failure = await run(step);
    if (failure) { failed.push(failure); break; }
  }
}

/** A test run's failures, without the tests that passed; anything else whole, its end at least. */
function worth(output) {
  const lines = output.split('\n');
  const from = lines.findIndex((text) => /failing tests:/.test(text));
  if (from >= 0) return lines.slice(from, from + 120).join('\n');
  if (lines.length <= 120) return output;
  return [...lines.slice(0, 10), '...', ...lines.slice(-109)].join('\n');
}
for (const { name, command, output } of failed) console.log(`\n== ${name}: ${command}\n${worth(output)}`);
process.exit(failed.length ? 1 : 0);
