// Everything that must hold before a push, at once and in a few lines: lint, every project's types
// and tests. Says nothing more about what passes; shows what fails.
//   pnpm check          lint, types and tests
//   pnpm check --full   also the production build, its brand check, the smoke test (a flight), the
//                       settings, controller setup and builder (pnpm playthrough screen tool) and
//                       the render guard's visit (pnpm renders)
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { help } from './help.ts';

help(import.meta.url);

const root = fileURLToPath(new URL('..', import.meta.url));
const full = process.argv.includes('--full');

// The other projects' build only checks types; the web app's also builds. Each has unit tests.
const PROJECTS = ['@f-light/core', '@f-light/server', 'asset-pipeline', 'race-track-builder', 'game-controllers', 'geodata', 'app-updates'];
const STEPS = [
  ['lint', 'pnpm lint'],
  ['unused code', 'pnpm knip'],
  ['types: web', 'pnpm --filter @f-light/web exec vue-tsc --noEmit'],
  // Its tests and browser tools, with Node's types (apps/web/tsconfig.test.json).
  ['types: web tests', 'pnpm --filter @f-light/web exec tsc --noEmit -p tsconfig.test.json'],
  ...PROJECTS.map((name) => [`types: ${name.replace('@f-light/', '')}`, `pnpm --filter ${name} build`]),
  ...PROJECTS.map((name) => [`tests: ${name.replace('@f-light/', '')}`, `pnpm --filter ${name} test`]),
  ['types: virtual-controller', 'pnpm --filter virtual-controller build'], // played by hand: it needs its Pico
  ['types: scripts', 'pnpm exec tsc --noEmit -p scripts/tsconfig.json'],
  // The web app's types and build are above; its tests are scans of its sources and profile
  // sync's run through Vite's module loader, with no browser.
  ['tests: web', 'pnpm --filter @f-light/web test'],
  // The desktop app: its scripts and Electron files' types, and its rules (policy.cjs).
  ['types: desktop', 'pnpm --filter @f-light/desktop build'],
  ['tests: desktop', 'pnpm --filter @f-light/desktop test'],
];
const FULL = [
  ['web: build', 'pnpm --filter @f-light/web build:bundle'],
  ['web: smoke test', 'pnpm --filter @f-light/web smoke:built'],
  // Every setting, the controller setup, a flight that fails, the track builder and the model
  // editor (pnpm playthrough for the rest).
  ['web: screens', 'node apps/web/e2e/playthrough.ts screen tool'],
  // GitHub draws in software, too slowly to tell what renders every frame.
  ...(process.env.CI ? [] : [['web: renders', 'node apps/web/e2e/renders.ts']]),
];

const run = ([name, command]) => new Promise((resolve) => {
  const started = Date.now();
  let output = '';
  const child = spawn(command, { cwd: root, shell: true });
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
    // A step that passed keeps its output to itself, but not GitHub's warnings (a playthrough run right the second time).
    if (passed) for (const line of output.split('\n')) if (line.startsWith('::warning::')) console.log(line);
    resolve(passed ? undefined : { name, command, output });
  });
});

const failed = [];
const queue = [...STEPS];
await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, async () => {
  for (let step = queue.shift(); step; step = queue.shift()) {
    const failure = await run(step);
    if (failure) failed.push(failure);
  }
}));
// Types already passed. Fly the exact bundle that passed the brand check.
if (full && !failed.length) {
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
