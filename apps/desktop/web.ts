// The game's files for the desktop app: built by Vite, with only the places bundled in desktop, and
// origins.json for the app's content security policy (policy.cjs).
import { execFileSync, execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import policy from './policy.cjs';

const root = resolve(import.meta.dirname, '../..'), web = join(root, 'apps/web');
export const node = (script: string, ...args: string[]) =>
  void execFileSync(process.execPath, [join(root, script), ...args], { cwd: root, stdio: 'inherit' });

/** Builds the game into a folder of its own: a preview may be serving apps/web/dist meanwhile. */
export async function buildWeb(mode: 'preview' | 'offline', dist: string, settings: NodeJS.ProcessEnv = {}): Promise<void> {
  execSync(`pnpm --filter @f-light/web exec vite build --mode ${mode} --outDir "${dist}" --emptyOutDir --logLevel warn`, { cwd: root, stdio: 'inherit', env: { ...process.env, ...settings } });
  node('scripts/places-bundle.ts', '--target', 'desktop', '--dist', dist);
  const vite = createRequire(join(web, 'package.json')).resolve('vite');
  // Vite is the web game's, found from there; its one function used here, typed by hand.
  const { loadEnv } = await import(pathToFileURL(vite).href) as {
    loadEnv: (mode: string, envDir: string, prefixes: string) => Record<string, string>;
  };
  // The API and remote places of that build mode, which the page may reach.
  writeFileSync(join(dist, 'origins.json'), JSON.stringify({ connect: policy.buildOrigins(loadEnv(mode, web, 'VITE_')) }) + '\n');
}

interface Place { id: string; slug: string; path: string; version: number; shippable: boolean; preview?: string }
interface Manifest { id: string; version: number; files: { path: string; bytes: number; sha256: string }[] }

/** Checks the places in a packed app, file by file, and that nothing else is with them; says what takes the room. */
export function checkPacked(folder: string): void {
  const read = <T>(path: string) => JSON.parse(readFileSync(path, 'utf8')) as T;
  const dist = join(folder, 'resources/app/dist'), places = join(dist, 'places');
  const catalog = read<{ places: Place[] }>(join(places, 'index.json')).places;
  if (!catalog.length) throw new Error('Empty bundled place catalog');
  const expected = new Set(['index.json']);
  for (const entry of catalog) {
    if (!entry.shippable || !/^[\w-]+$/.test(entry.slug) || entry.path !== entry.slug + '/place.json')
      throw new Error('Unexpected bundled place: ' + entry.path);
    expected.add(entry.path);
    if (entry.preview) {
      if (!/^previews\/[\w-]+\.webp$/.test(entry.preview) || !existsSync(join(places, entry.preview)))
        throw new Error('No picture of the place: ' + entry.preview);
      expected.add(entry.preview);
    }
    const manifest = read<Manifest>(join(places, entry.path));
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
    const asset = path.startsWith(dist + sep) ? path.slice(dist.length + 1).replaceAll('\\', '/') : '';
    if (asset.startsWith('places/') && !expected.has(asset.slice(7))) throw new Error('Unlisted asset: ' + asset);
    const group = !asset ? 'runtime and shell' : asset.includes('/') ? asset.split('/')[0] : 'web root';
    const bytes = statSync(path).size;
    sizes.set(group, (sizes.get(group) ?? 0) + bytes);
    total += bytes;
  }
  for (const [group, bytes] of [...sizes, ['total', total] as const]) console.log(group, (bytes / 1048576).toFixed(2), 'MiB');
  console.log('Verified', catalog.length, 'places.');
}
