// Tidies what this copy changed, in seconds: takes `export` off what nothing else uses (knip), drops
// unused imports and fixes what the linter can (ESLint), then lists only what is left to do by hand.
//   pnpm tidy          the files that differ from origin/main, committed or not
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
if (process.argv.includes('--help')) {
  console.log('Usage: pnpm tidy\nFixes unused exports and imports and lint errors in the files that differ from origin/main; lists what is left.');
  process.exit(0);
}
const git = (...args) => {
  const { status, stdout, stderr } = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (status) throw new Error(`git ${args[0]}: ${stderr}`);
  return stdout.split('\n').filter(Boolean);
};
/** node_modules' own .js, without a shell: file names need no quoting. */
const node = (...args) => spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' }).status === 0;

const knip = node('node_modules/knip/bin/knip.js', '--fix', '--fix-type', 'exports,types');
const base = git('merge-base', 'HEAD', 'origin/main')[0];
const changed = [...new Set([...git('diff', '--name-only', base), ...git('ls-files', '--others', '--exclude-standard')])]
  .filter((file) => /^(apps\/.*\/src\/.*\.(ts|vue)|packages\/core\/src\/.*\.ts)$/.test(file) && existsSync(new URL(`../${file}`, import.meta.url)));
const lint = !changed.length || node('node_modules/eslint/bin/eslint.js', '--fix', '--max-warnings', '0', ...changed);
console.log(`${changed.length} changed source files${knip && lint ? ', tidy' : ': fix what is listed above by hand'}. See git diff.`);
process.exit(knip && lint ? 0 : 1);
