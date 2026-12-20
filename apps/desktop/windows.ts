// Standalone Windows test folder. Run through pnpm desktop:windows after the offline Vite build.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import electronModule from 'electron';

if (process.platform !== 'win32') throw new Error('Build this test folder on Windows.');
const desktop = import.meta.dirname;
// Outside Electron, the electron package's export is the path to its executable.
const electron = electronModule as unknown as string;
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const web = join(desktop, '../web');
const output = join(desktop, '.perf');
mkdirSync(output, { recursive: true });
const folder = mkdtempSync(join(output, 'windows-'));
const app = join(folder, 'resources/app');
const dist = join(app, 'dist');
const executable = join(folder, 'f-light.exe');

// Use the pinned runtime and its licences. Only the main process and built game go into app.
cpSync(dirname(electron), folder, { recursive: true, filter: file => basename(file) !== 'default_app.asar' });
renameSync(join(folder, basename(electron)), executable);
mkdirSync(app);
for (const file of ['main.cjs', 'policy.cjs', 'preload.cjs']) cpSync(join(desktop, file), join(app, file));
const { version } = read(join(web, 'package.json'));
writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'f-light-offline', version, main: 'main.cjs' }));
cpSync(join(web, 'dist'), dist, { recursive: true });

const places = join(dist, 'places');
const catalog = read(join(places, 'index.json')).places;
if (!catalog.length) throw new Error('Empty bundled place catalog');
const expected = new Set(['index.json']);
for (const entry of catalog) {
  if (!entry.shippable || !/^[\w-]+$/.test(entry.slug) || entry.path !== entry.slug + '/place.json')
    throw new Error('Unexpected bundled place: ' + entry.path);
  expected.add(entry.path);
  const manifest = read(join(places, entry.path));
  if (manifest.id !== entry.id || manifest.version !== entry.version) throw new Error('Stale place: ' + entry.slug);
  for (const file of manifest.files) {
    if (!/^[\w.-]+$/.test(file.path)) throw new Error('Invalid place file: ' + file.path);
    const path = entry.slug + '/' + file.path;
    expected.add(path);
    const content = readFileSync(join(places, path));
    if (content.length !== file.bytes || createHash('sha256').update(content).digest('hex') !== file.sha256)
      throw new Error('Invalid bundled file: ' + path);
  }
}

const sizes = new Map<string, number>();
let total = 0;
for (const file of readdirSync(folder, { recursive: true, withFileTypes: true })) {
  if (!file.isFile()) continue;
  const path = join(file.parentPath, file.name);
  const asset = path.startsWith(dist + '\\') ? path.slice(dist.length + 1).replaceAll('\\', '/') : '';
  if (asset.startsWith('places/') && !expected.has(asset.slice(7))) throw new Error('Unlisted asset: ' + asset);
  const group = !asset ? 'runtime and shell' : asset.includes('/') ? asset.split('/')[0] : 'web root';
  const bytes = statSync(path).size;
  sizes.set(group, (sizes.get(group) ?? 0) + bytes);
  total += bytes;
}
for (const [group, bytes] of [...sizes, ['total', total] as const]) console.log(group, (bytes / 1048576).toFixed(2), 'MiB');
console.log('Verified', catalog.length, 'places. Executable:', executable);
execFileSync(process.execPath, [join(desktop, 'smoke.ts'), executable], { stdio: 'inherit' });
