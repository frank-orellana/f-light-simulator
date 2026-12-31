// The branding check (docs/aircraft-references.md): fails if a real manufacturer's or
// model's name is in anything shipped: the game's source and strings, its public assets
// (file names, and the names and metadata inside glTF models), package metadata, the
// built dist/, and the desktop (Electron) and Android (Capacitor) apps' own files. Docs and Markdown are where real names may be, and are not checked. Licensed
// aircraft must have their licence on file in docs/licenses/.
//   node apps/tools/asset-pipeline/brand/check.ts        (pnpm test and the web build run it)
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { AIRCRAFT } from '../../../../packages/core/src/aircraft.ts';
import { brandProblems, glbJson, licenceProblems } from './scan.ts';

const root = join(import.meta.dirname, '../../../..');
const SHIPPED = [
  'apps/web/src', 'apps/web/public', 'apps/web/dist', 'apps/web/dist-android', 'apps/web/index.html', 'apps/web/package.json', 'apps/landing',
  'apps/server/src', 'apps/server/package.json', 'packages/core/src', 'packages/core/package.json',
  'package.json', 'apps/tools/asset-pipeline/models',
  // The apps around the web game: their sources, manifests and resources (app name, strings,
  // icons' file names), and what a build copied in.
  'apps/desktop', 'apps/web/android', 'apps/web/capacitor.config.ts',
];
const TEXT = new Set([
  '.ts', '.vue', '.js', '.mjs', '.cjs', '.json', '.html', '.css', '.svg', '.txt', '.webmanifest', '.py', '.xml',
  '.java', '.kt', '.gradle', '.kts', '.properties', '.pro',
]);
// Dependencies, local data and build output that isn't shipped (Gradle's build/ and caches;
// the desktop app's downloads in out/, checked before they are packed).
const SKIP_DIRS = new Set(['node_modules', '.wrangler', 'docs', 'build', '.gradle', '.idea', 'out']);

const problems: string[] = [];
function check(path: string) {
  const name = relative(root, path).replaceAll('\\', '/');
  const report = (where: 'name' | 'content', text: string) => problems.push(...brandProblems(name, where, text));
  report('name', name);
  const ext = extname(path).toLowerCase();
  if (ext === '.md') return;
  if (ext === '.glb') report('content', glbJson(readFileSync(path)));
  else if (TEXT.has(ext)) report('content', readFileSync(path, 'utf8'));
  // Other binaries (terrain tiles, images): their names only. Read as text, random bytes
  // spell short terms such as "r22" by chance.
}
function walk(path: string) {
  if (!existsSync(path)) return;
  if (statSync(path).isDirectory()) {
    for (const entry of readdirSync(path)) if (!SKIP_DIRS.has(entry)) walk(join(path, entry));
  } else check(path);
}
for (const p of SHIPPED) walk(join(root, p));

// A licensed name needs its licence on file.
problems.push(...licenceProblems(AIRCRAFT, (file) => existsSync(join(root, 'docs/licenses', file))));

if (problems.length) {
  console.error(`Brand check failed: real names in shipped files (see docs/aircraft-references.md):\n${problems.join('\n')}`);
  process.exit(1);
}
console.log('Brand check passed.');
