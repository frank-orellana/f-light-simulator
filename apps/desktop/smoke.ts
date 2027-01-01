// Flies the desktop app with a profile of its own: pnpm smoke desktop [executable [--test | --dev]]
//   nothing: apps/desktop run by Electron, with the local API; an executable: a packaged app, the players' (no servers), or
//   the test or dev app, whose servers must answer
//   --offline=kdca[,lszh]: instead, that a map flown online flies again without a connection, and that the second, never
//   flown, says it cannot; of the test or dev app. --shots=<folder>: with pictures
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { _electron, type ElectronApplication, type JSHandle, type Page } from 'playwright';
import { checkFlight, checkPicture, flyFromWelcome } from '../web/e2e/freeFlight.ts';
import { offlineMaps } from './offlineMaps.ts';
import { help } from '../../scripts/help.ts';

help(import.meta.url);

/**
 * Minimised in flight: the flight is paused, and the 3D view and the menu's aircraft are no longer drawn, while the frames in which the
 * controllers are read go on. (Not the reads: the game leaves the controllers alone in an automated browser.) Back, it is drawn again.
 */
async function checkHidden(page: Page, game: JSHandle<BrowserWindow>) {
  await page.evaluate(() => {
    const counts = { draws: 0, frames: 0, told: 0, last: '' }, gl = WebGL2RenderingContext.prototype;
    // Not drawArrays: only packing photos uses it (packPhoto.ts), many times in one frame, and that goes on.
    for (const name of ['drawElements', 'drawElementsInstanced'] as const) {
      const draw = gl[name] as (...args: unknown[]) => void;
      (gl as unknown as Record<string, unknown>)[name] = function (this: unknown, ...args: unknown[]) {
        counts.draws++;
        if (document.hidden) counts.last = new Error().stack ?? '';
        draw.apply(this, args);
      };
    }
    const frame = () => { counts.frames++; requestAnimationFrame(frame); };
    frame();
    document.addEventListener('visibilitychange', () => { counts.told++; });
    Object.assign(globalThis, { counts });
  });
  /** What is counted from now over two seconds. */
  const count = () => page.evaluate(async () => {
    const { counts } = globalThis as unknown as { counts: { draws: number; frames: number; told: number; last: string } }, from = { ...counts };
    await new Promise((later) => setTimeout(later, 2000));
    return { ...counts, draws: counts.draws - from.draws, frames: counts.frames - from.frames };
  });
  const shown = await count();
  await game.evaluate((window) => { window.minimize(); });
  await page.waitForFunction(() => document.hidden, undefined, { timeout: 5000 });
  await page.getByRole('button', { name: /^Resume/ }).waitFor(); // the menu: paused
  await page.waitForTimeout(1000);
  // Scenery that is still being built goes on, and draws into its own textures: on a slow computer for a while. The view itself would never stop.
  const draws = ({ draws, frames }: { draws: number; frames: number }) => !frames || draws / frames > shown.draws / shown.frames / 10;
  let hidden = await count();
  for (const until = Date.now() + 60_000; draws(hidden) && Date.now() < until;) hidden = await count();
  await game.evaluate((window) => { window.restore(); });
  await page.waitForFunction(() => !document.hidden, undefined, { timeout: 5000 });
  console.log(`In 2 s: ${shown.draws} draws in ${shown.frames} frames in flight, ${hidden.draws} in ${hidden.frames} minimised.`);
  if (draws(hidden) || hidden.told !== 1) throw new Error(`The window draws while minimised, or its frames stop. ${hidden.last}`);
  await page.evaluate((before) => { Object.assign(globalThis, { before }); }, await page.evaluate(() => (globalThis as unknown as { counts: { draws: number } }).counts.draws));
  await page.waitForFunction(() => { const { counts, before } = globalThis as unknown as { counts: { draws: number }; before: number }; return counts.draws > before; });
}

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
    // A start of over 30 s is a warning: GitHub's Windows computer draws with its processor.
    if (message.type() === 'error' && !/status of (404|503)|flight_start_slow/.test(message.text())) errors.push(message.text());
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
    // At once: the screen moves on by itself after ten seconds, on a slow computer even in the middle of Playwright's click.
    await page.getByRole('checkbox').evaluate((box: HTMLInputElement) => box.click());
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
    await checkHidden(page, game);
    for (const action of ['hide', 'showInactive', 'minimize', 'restore'] as const) {
      await game.evaluate((window, action) => {
        window[action]();
      }, action);
      const muted = action === 'hide' || action === 'minimize';
      // By a timer: a hidden page gets no frames, and the usual wait looks once a frame.
      await page.waitForFunction((hidden) => document.hidden === hidden && document.visibilityState === (hidden ? 'hidden' : 'visible'), muted, { timeout: 5000, polling: 100 });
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
