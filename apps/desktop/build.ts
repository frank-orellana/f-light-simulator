// Makes the Windows downloads with electron-builder (docs/DECISIONS.md, Desktop packaging tool): the offline game,
// with no API or remote places, in apps/desktop/out, which each build replaces:
//   f-light-setup-<version>.exe      the installer
//   f-light-portable-<version>.exe   the game in one file, with nothing to install
//   win-unpacked/                    the app in both, whose f-light.exe the smoke test flies
// Run on Windows:
//   pnpm desktop:build               build, check and fly it
//   pnpm desktop:build --no-smoke    without the flight
// Auto-update: with FLIGHT_UPDATE_URL set (an https folder, policy.cjs updateFeed), the installed app checks
// that feed's latest.yml at each launch (update.cjs) and the build lists the files to upload there;
// without it, the installed app does not update itself. The files are unsigned until the
// signing account exists (todo/platforms.md, Packaging).
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import electronModule from 'electron';
import { build, Platform, type Configuration } from 'electron-builder';
import { build as bundle } from 'esbuild';
import { readVersion } from '../../packages/core/src/version.ts';
import { help } from '../../scripts/help.ts';
import { currentVersion } from '../web/version.ts';
import policy from './policy.cjs';
import { buildWeb, checkPacked, node } from './web.ts';

help(import.meta.url);
if (process.platform !== 'win32') throw new Error('Build the Windows downloads on Windows.');
const desktop = import.meta.dirname, out = join(desktop, 'out'), stage = join(desktop, 'stage');
const feed = policy.updateFeed(process.env);
const built = currentVersion(), { release, build: number } = readVersion(built);
console.log(`Building f-light for Windows, ${built}`);
try {
  for (const folder of [out, stage]) rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
} catch (cause) {
  throw new Error(`${out} is in use: close the game that was opened from there.`, { cause });
}

// The app as installed: the main process files, the built game and a package.json naming them.
// No dependencies, so nothing from node_modules goes in.
mkdirSync(stage);
await buildWeb('offline', join(stage, 'dist'));
node('apps/tools/asset-pipeline/brand/check.ts');
for (const file of ['main.cjs', 'policy.cjs', 'preload.cjs']) cpSync(join(desktop, file), join(stage, file));
// update.cjs with electron-updater in one file, so the app still needs no node_modules.
await bundle({
  entryPoints: [join(desktop, 'update.cjs')], outfile: join(stage, 'update.cjs'),
  bundle: true, platform: 'node', format: 'cjs', target: 'node24', external: ['electron'], logLevel: 'warning',
});
writeFileSync(join(stage, 'package.json'), JSON.stringify({
  name: 'f-light', productName: 'f-light simulator', version: release, main: 'main.cjs',
  description: 'RC and cockpit flight simulator', author: 'f-light simulator',
}, null, 2));

const config: Configuration = {
  appId: 'com.flightsimulator.flight',
  productName: 'f-light simulator',
  executableName: 'f-light',
  // The files' version in Windows' Properties: 0.2.0.2326, the last part the build number.
  buildVersion: `${release}.${number ?? 0}`,
  directories: { output: out },
  // The pinned Electron already installed, not a download. Outside Electron, its package's export is its executable's path.
  electronDist: dirname(electronModule as unknown as string),
  electronVersion: (JSON.parse(readFileSync(join(desktop, 'node_modules/electron/package.json'), 'utf8')) as { version: string }).version,
  files: ['main.cjs', 'policy.cjs', 'preload.cjs', 'update.cjs', 'package.json', 'dist/**'],
  // main.cjs serves the game's files from resources/app/dist.
  asar: false,
  npmRebuild: false,
  nodeGypRebuild: false,
  // The feed goes into resources/app-update.yml; electron-builder only writes the files, never uploads.
  publish: feed ? [{ provider: 'generic', url: feed }] : null,
  win: { target: ['dir'], icon: join(desktop, 'icon.ico') },
};
const unpacked = join(out, 'win-unpacked');
// electron-builder changes the config it is given: each run gets its own.
const pack = (own: Configuration = {}, prepackaged?: string) => build({
  projectDir: stage, prepackaged, targets: Platform.WINDOWS.createTarget(prepackaged ? 'nsis' : 'dir'), config: structuredClone({ ...config, ...own }),
});
await pack();
checkPacked(unpacked);
await Promise.all([
  // One click, for this Windows user only: no administrator, no questions.
  pack({ nsis: { oneClick: true, perMachine: false, deleteAppDataOnUninstall: false, artifactName: 'f-light-setup-${version}.${ext}' } }, unpacked),
  // Not electron-builder's portable target, which unpacks again on every start (portable.nsi).
  pack({
    publish: null, directories: { output: join(stage, 'portable') },
    nsis: { script: join(desktop, 'portable.nsi'), artifactName: 'f-light-portable-${version}.${ext}' },
  }, unpacked),
]);
renameSync(join(stage, 'portable', `f-light-portable-${release}.exe`), join(out, `f-light-portable-${release}.exe`));
rmSync(stage, { recursive: true, maxRetries: 5 });

const setup = join(out, `f-light-setup-${release}.exe`), portable = join(out, `f-light-portable-${release}.exe`);
for (const file of [setup, portable]) if (!existsSync(file)) throw new Error('Not made: ' + file);
if (feed) {
  // What the feed folder needs for this version: latest.yml names the installer and its blockmap.
  const files = ['latest.yml', basename(setup), basename(setup) + '.blockmap'].map((file) => join(out, file));
  for (const file of files) if (!existsSync(file)) throw new Error('Missing feed file: ' + file);
  console.log('Upload to', feed + ':', files.join(', '));
} else console.log('No FLIGHT_UPDATE_URL: the installed app does not update itself.');
if (!process.argv.includes('--no-smoke')) node('apps/desktop/smoke.ts', join(unpacked, 'f-light.exe'));
const size = (file: string) => `${file}: ${(statSync(file).size / 1e6).toFixed(1)} MB`;
console.log(`f-light for Windows, ${built}\nInstaller: ${size(setup)}\nPortable:  ${size(portable)}`);
