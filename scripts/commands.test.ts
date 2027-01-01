// Every root command can be found: in the developer dashboard (dev-dashboard.json) and in docs/TOOLS.md. And every command
// answers --help instead of doing its work.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, globSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { comment } from './help.ts';

const ROOT = join(import.meta.dirname, '..');

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };

test('the dashboard describes every root command, and no other', () => {
  const { scripts: described } = JSON.parse(read('dev-dashboard.json')) as { scripts: Record<string, unknown> };
  assert.deepEqual(Object.keys(described).sort(), Object.keys(scripts).sort());
});

test('docs/TOOLS.md names every root command', () => {
  const tools = read('docs/TOOLS.md');
  assert.deepEqual(Object.keys(scripts).filter((name) => !new RegExp(`pnpm ${name}(?![\\w:-])`).test(tools)), []);
});

/** The file each command runs, in every app and group (group.ts). */
function commandFiles(): string[] {
  const files = new Set<string>();
  for (const folder of ['.', ...globSync('{apps,packages}/*', { cwd: ROOT }), ...globSync('apps/tools/*', { cwd: ROOT })]) {
    if (!existsSync(join(ROOT, folder, 'package.json'))) continue;
    const own = (JSON.parse(read(`${folder}/package.json`)) as { scripts?: Record<string, string> }).scripts ?? {};
    for (const line of Object.values(own)) for (const [, file] of line.matchAll(/(?:^|\s)((?:\.\.\/)*[\w./-]+\.(?:ts|mjs))(?=\s|$)/g)) files.add(join(folder, file));
  }
  const group = read('scripts/group.ts'), folders = Object.fromEntries([...group.matchAll(/(\w+) = '(apps\/[^']+)'/g)].map(([, name, folder]) => [name, folder]));
  for (const [, file, folder] of group.matchAll(/file: '([^']+)'(?:, in: (\w+))?/g)) files.add(join(folders[folder] ?? '', file));
  return [...files].map((file) => file.replaceAll('\\', '/')).filter((file) => existsSync(join(ROOT, file)) && !/\.test\.ts$|\.config\.ts$|\/register\.|\/test\//.test(file)).sort();
}
/** Without options, or kept running by another command: asked for help, they may do their work. */
const NO_HELP = ['apps/server/scripts/nodeBuild.ts', 'apps/tools/app-updates/src/server.ts', 'apps/tools/asset-pipeline/brand/check.ts', 'apps/tools/geodata/src/server.ts'];

test('every command answers --help, with the comment at its top, before it does anything', () => {
  const files = commandFiles();
  assert.ok(files.length > 60, `${files.length} found`);
  const silent = files.filter((file) => {
    const source = read(file);
    return !(source.includes('help(import.meta.url)') ? comment(source) : source.includes("'--help'"));
  });
  assert.deepEqual(silent, NO_HELP);
});

test('pnpm devices lock SERIAL --help prints the help, and takes no lock', () => {
  const folder = mkdtempSync(join(tmpdir(), 'f-light-locks-'));
  try {
    for (const args of [['devices.mjs', 'lock', 'ABC', '--help'], ['copies.mjs', 'lock', '2', '--by', 'me', '--why', 'x', '-h']]) {
      const { status, stdout } = spawnSync(process.execPath, [join(ROOT, 'scripts', ...args.slice(0, 1)), ...args.slice(1)], {
        encoding: 'utf8', env: { ...process.env, PATH: '', DEVICE_LOCKS: folder, COPY_LOCKS: folder },
      });
      assert.deepEqual([status, stdout.trim()], [0, comment(read(`scripts/${args[0]}`)).trim()]);
    }
    assert.deepEqual(readdirSync(folder), []);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
