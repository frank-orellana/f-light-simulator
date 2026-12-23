// The Windows download: an installer made with electron-builder (docs/DECISIONS.md, Desktop
// packaging tool), from the offline web build. Run through pnpm desktop:installer, which builds
// apps/web/dist first. Writes apps/desktop/.perf/release-*/: the installer
// (f-light-setup-<version>.exe) and win-unpacked/, the app it installs, whose f-light.exe the
// smoke test then flies.
// Auto-update: with FLIGHT_UPDATE_URL set (an https folder, policy.cjs updateFeed), the app checks
// that feed's latest.yml at each launch (update.cjs) and the build lists the files to upload there;
// without it, the installed app does not update itself. The installer is unsigned until the
// signing account exists (todo/platforms.md, Packaging).
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import electronModule from 'electron';
import { build, Platform, type Configuration } from 'electron-builder';
import policy from './policy.cjs';

if (process.platform !== 'win32') throw new Error('Build the Windows installer on Windows.');
const desktop = import.meta.dirname;
const web = join(desktop, '../web');
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
// Outside Electron, the electron package's export is the path to its executable.
const electron = electronModule as unknown as string;
const { version } = read(join(web, 'package.json'));
if (!existsSync(join(web, 'dist/index.html'))) throw new Error('Build apps/web/dist first: run pnpm desktop:installer.');
const feed = policy.updateFeed(process.env);

// The app as installed: the main process files, the built game and a package.json naming them.
// No dependencies, so nothing from node_modules goes in.
const output = join(desktop, '.perf');
mkdirSync(output, { recursive: true });
const folder = mkdtempSync(join(output, 'release-'));
const stage = join(folder, 'app');
mkdirSync(stage);
for (const file of ['main.cjs', 'policy.cjs', 'preload.cjs']) cpSync(join(desktop, file), join(stage, file));
// update.cjs with electron-updater in one file, so the app still needs no node_modules. esbuild is
// Vite's, found from the web game; its one function used here, typed by hand.
const vite = createRequire(join(web, 'package.json')).resolve('vite');
const { build: bundle } = await import(pathToFileURL(createRequire(vite).resolve('esbuild')).href) as {
  build: (options: Record<string, unknown>) => Promise<unknown>;
};
await bundle({
  entryPoints: [join(desktop, 'update.cjs')], outfile: join(stage, 'update.cjs'),
  bundle: true, platform: 'node', format: 'cjs', target: 'node22', external: ['electron'], logLevel: 'warning',
});
cpSync(join(web, 'dist'), join(stage, 'dist'), { recursive: true });
writeFileSync(join(stage, 'package.json'), JSON.stringify({
  name: 'f-light', productName: 'f-light simulator', version, main: 'main.cjs',
  description: 'RC and cockpit flight simulator', author: 'f-light simulator',
}, null, 2));

const config: Configuration = {
  appId: 'com.flightsimulator.flight',
  productName: 'f-light simulator',
  executableName: 'f-light',
  directories: { output: join(folder, 'out') },
  // The pinned Electron already installed, not a download.
  electronDist: dirname(electron),
  electronVersion: read(join(desktop, 'node_modules/electron/package.json')).version,
  files: ['main.cjs', 'policy.cjs', 'preload.cjs', 'update.cjs', 'package.json', 'dist/**'],
  // main.cjs serves the game's files from resources/app/dist, as the test folder has them.
  asar: false,
  npmRebuild: false,
  nodeGypRebuild: false,
  // The feed goes into resources/app-update.yml; electron-builder only writes the files, never uploads.
  publish: feed ? [{ provider: 'generic', url: feed }] : null,
  // The app icon: the game's high-res favicon for now (todo/platforms.md, Packaging); electron-builder
  // makes the .ico from a picture of 256 px or more.
  win: { target: ['nsis'], artifactName: 'f-light-setup-${version}.${ext}', icon: join(web, 'public/icon-512.png') },
  // One click, for this Windows user only: no administrator, no questions.
  nsis: { oneClick: true, perMachine: false, deleteAppDataOnUninstall: false },
};
const made = await build({ projectDir: stage, targets: Platform.WINDOWS.createTarget(), config });

const installer = made.find((file) => file.endsWith('.exe'));
if (!installer) throw new Error('No installer was made: ' + made.join(', '));
console.log('Installer', installer, (statSync(installer).size / 1048576).toFixed(2), 'MiB');
if (feed) {
  // What the feed folder needs for this version: latest.yml names the installer and its blockmap.
  const out = join(folder, 'out');
  const files = ['latest.yml', basename(installer), basename(installer) + '.blockmap'];
  for (const file of files) if (!existsSync(join(out, file))) throw new Error('Missing feed file: ' + file);
  console.log('Upload to', feed + ':', files.map((file) => join(out, file)).join(', '));
} else console.log('No FLIGHT_UPDATE_URL: this installer does not update itself.');
const executable = join(folder, 'out/win-unpacked/f-light.exe');
if (!existsSync(executable)) throw new Error('No unpacked app at ' + executable);
execFileSync(process.execPath, [join(desktop, 'smoke.ts'), executable], { stdio: 'inherit' });
