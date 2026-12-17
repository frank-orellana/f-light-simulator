import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, type ElectronApplication } from 'playwright';
import { flyFromWelcome } from '../web/e2e/freeFlight.ts';

const profile = mkdtempSync(join(tmpdir(), 'f-light-desktop-'));
let electron: ElectronApplication | undefined;
try {
  electron = await _electron.launch({
    args: [import.meta.dirname, '--user-data-dir=' + profile, '--lang=en-US'],
  });
  const errors: string[] = [];
  electron.context().on('weberror', error => errors.push(error.error().message));
  electron.context().on('console', message => {
    if (message.type() === 'error' && !message.text().includes('status of 404')) errors.push(message.text());
  });
  const page = await electron.firstWindow();
  page.setDefaultTimeout(60_000);
  page.on('crash', () => errors.push('renderer crashed'));
  try {
    await page.waitForURL('flight://game/');
    await page.waitForLoadState();
    const ready = await page.evaluate(async () => {
      const health = await fetch('/api/v1/health');
      return isSecureContext && !('require' in window) && !('process' in window) &&
        health.ok && (await health.json()).ok;
    });
    if (!ready) throw new Error('Check the renderer sandbox and local Worker.');
    await flyFromWelcome(page, async () => {
      const button = page.getByRole('button', { name: 'Full screen', exact: true });
      for (const enter of [true, false]) {
        await button.click();
        await page.waitForFunction(expected => !!document.fullscreenElement === expected, enter, { timeout: 5000 });
      }
    });
    const game = await electron.browserWindow(page);
    for (const action of ['hide', 'show', 'minimize', 'restore'] as const) {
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
  console.log('Electron smoke passed: free flight started.');
} finally {
  await electron?.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
