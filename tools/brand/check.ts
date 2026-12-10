// The branding check (docs/aircraft-references.md): fails if a real manufacturer's or
// model's name is in anything shipped: the game's source and strings, its public assets
// (file names, and the names and metadata inside glTF models), package metadata and the
// built dist/. Docs and Markdown are where real names may be, and are not checked. Licensed
// aircraft must have their licence on file in docs/licenses/.
//   node tools/brand/check.ts        (pnpm test and the web build run it)
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { findBrandTerms } from './terms.ts';
import { AIRCRAFT } from '../../packages/core/src/aircraft.ts';

const root = join(import.meta.dirname, '../..');
const SHIPPED = [
  'apps/web/src', 'apps/web/public', 'apps/web/dist', 'apps/web/index.html', 'apps/web/package.json',
  'apps/server/src', 'apps/server/package.json', 'packages/core/src', 'packages/core/package.json',
  'package.json', 'tools/models',
];
const TEXT = new Set(['.ts', '.vue', '.js', '.mjs', '.cjs', '.json', '.html', '.css', '.svg', '.txt', '.webmanifest', '.py', '.xml']);
const SKIP_DIRS = new Set(['node_modules', '.wrangler', 'docs']);

/** The JSON chunk of a binary glTF: node, mesh, material and texture names, and its metadata. */
function glbJson(bytes: Buffer) {
  if (bytes.length < 20 || bytes.toString('latin1', 0, 4) !== 'glTF') return '';
  const length = bytes.readUInt32LE(12);
  return bytes.toString('utf8', 20, 20 + length);
}

const problems: string[] = [];
function check(path: string) {
  const name = relative(root, path).replaceAll('\\', '/');
  const report = (where: string, text: string) => {
    for (const { term, index } of findBrandTerms(text)) {
      const line = text.slice(0, index).split('\n').length;
      problems.push(`${name}${where === 'name' ? ' (file name)' : `:${line}`}: "${term}"`);
    }
  };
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
for (const a of AIRCRAFT) {
  const brand = a.brand;
  if (brand?.status !== 'licensed') continue;
  if (!brand.licenseRef || !existsSync(join(root, 'docs/licenses', brand.licenseRef))) {
    problems.push(`aircraft ${a.id}: licensed, but no licence in docs/licenses/ (${brand.licenseRef ?? 'none given'})`);
  }
}

if (problems.length) {
  console.error(`Brand check failed: real names in shipped files (see docs/aircraft-references.md):\n${problems.join('\n')}`);
  process.exit(1);
}
console.log('Brand check passed.');
