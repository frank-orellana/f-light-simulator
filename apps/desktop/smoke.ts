// Flies the desktop app with a profile of its own: pnpm smoke desktop [executable [--test | --dev]]
//   nothing: apps/desktop run by Electron, with the local API; an executable: a packaged app, the players' (no servers), or
//   the test or dev app, whose servers must answer
//   --offline=kdca[,lszh]: instead, that a map flown online flies again without a connection, and that the second, never
//   flown, says it cannot; of the test or dev app. --shots=<folder>: with pictures
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, type ElectronApplication } from 'playwright';
import { checkFlight, checkPicture, flyFromWelcome } from '../web/e2e/freeFlight.ts';
import { offlineMaps } from './offlineMaps.ts';
import { help } from '../../scripts/help.ts';

help(import.meta.url);

const profile = mkdtempSync(join(tmpdir(), 'f-light-desktop-'));
const executablePath = process.argv[2], offline = !!executablePath && !process.argv.includes('--test') && !process.argv.includes('--dev');
const option = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const launch = (...more: string[]) => _electron.launch({
  executablePath,
  args: [
    ...(executablePath ? [] : [import.meta.dirname]),
    '--user-data-dir=' + profile, '--lang=en-US', '--aside',
    ...(process.env.CI ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : []),
    ...more,
  ],
});
const maps = option('offline')?.split(',');
if (maps) {
  try { await offlineMaps(launch, maps[0], maps[1], option('shots')); }
  finally { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); }
  process.exit();
}
let electron: ElectronApplication | undefined;
try {
  electron = await launch();
  if (await electron.evaluate(({ app }) => app.isPackaged) !== !!executablePath)
    throw new Error('Unexpected Electron launch mode');
  const errors: string[] = [];
  electron.context().on('weberror', error => errors.push(error.error().message));
  electron.context().on('console', message => {
    // 503: our test server has no accounts yet, and says so when asked who is signed in.
    if (message.type() === 'error' && !/status of (404|503)/.test(message.text())) errors.push(message.text());
  });
  const page = await electron.firstWindow();
  page.setDefaultTimeout(60_000);
  page.on('crash', () => errors.push('renderer crashed'));
  try {
    await page.waitForURL('flight://game/');
    await page.waitForLoadState();
    const ready = await page.evaluate(async offline => {
      const health = await fetch('/api/v1/health');
      const catalog = await fetch('/places/index.json');
      const desktop = (window as { fLightDesktop?: { version?: number; steam?: boolean } }).fLightDesktop;
      return isSecureContext && !('require' in window) && !('process' in window) &&
        desktop?.version === 1 && desktop.steam === false &&
        (await catalog.json()).places.length > 0 &&
        (offline ? health.status === 404 : health.ok && (await health.json()).ok) &&
        ((await fetch('/places-dev/index.json')).ok === !offline);
    }, offline);
    if (!ready) throw new Error('Check the renderer sandbox, bundled places and API mode.');
    await page.getByRole('checkbox').check();
    await flyFromWelcome(page, async () => {
      const button = page.getByRole('button', { name: 'Full screen', exact: true });
      for (const enter of [true, false]) {
        await button.click();
        await page.waitForFunction(expected => !!document.fullscreenElement === expected, enter, { timeout: 5000 });
      }
    });
    await checkPicture(page);
    await checkFlight(page);
    const game = await electron.browserWindow(page);
    for (const action of ['hide', 'showInactive', 'minimize', 'restore'] as const) {
      await game.evaluate((window, action) => {
        window[action]();
      }, action);
      const muted = action === 'hide' || action === 'minimize';
      const deadline = Date.now() + 5000;
      while (await game.evaluate(window => window.webContents.isAudioMuted()) !== muted) {
        if (Date.now() > deadline) throw new Error('Unexpected audio state after ' + action);
        await page.waitForTimeout(50);
      }
    }
  } finally {
    if (errors.length) throw new Error(errors.join('\n'));
  }
  await electron.close();
  electron = await launch();
  const reopened = await electron.firstWindow();
  await reopened.getByRole('button', { name: 'Fly', exact: true }).waitFor();
  if (await reopened.getByRole('button', { name: /^Continue/ }).isVisible())
    throw new Error('Welcome preference lost after restart');
  console.log('Electron smoke passed: free flight, window controls and saved preference after restart.');
} finally {
  await electron?.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
