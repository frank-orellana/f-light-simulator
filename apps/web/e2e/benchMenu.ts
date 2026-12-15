// pnpm bench --menu: what a returning player waits for, from opening the page to flying. Only
// uses the menu and what ?debug=1 writes, so that --against can measure older commits too.
import type { Browser } from 'playwright';
import { defaultProfile } from '@f-light/core/profile';
import { withPreset, type GraphicsPreset } from '@f-light/core/settings';
import { withoutWorld } from './game.ts';

/** How long the player looks at the aircraft before tapping Fly, and what is watched after. */
const LOOK_MS = 5000;
const AFTER_MS = 15_000;
/** The menu opens on the tourer; then the drones' first one is picked, and flown. */
const OPENS_ON = 'tourer', DRONES = 'Drone', WHOOP = 'whoop';

/** Times in ms. */
export interface MenuTimes {
  /** From opening the page until the aircraft shows; from picking another until it shows. */
  preview: number; next: number;
  /** From tapping Fly until the menu closes, and until the flight's model replaces its simple shapes. */
  fly: number; model: number;
  /** In the first 15 s after tapping Fly: how long the page was held by long tasks, and the longest. */
  held: number; longest: number;
}

export async function measureMenu(browser: Browser, url: string, { preset, throttle, size }: {
  preset: string; throttle: number; size: { width: number; height: number };
}): Promise<MenuTimes> {
  const context = await browser.newContext({ locale: 'en-US', viewport: size }); // nothing cached
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(60_000);
    await withoutWorld(page, url);
    const start = defaultProfile();
    const profile = {
      ...start, updatedAt: 1, showWelcome: false, flight: { ...start.flight, aircraft: OPENS_ON, mode: 'freeflight' },
      graphics: withPreset(start.graphics, preset as GraphicsPreset, false),
    };
    await page.addInitScript((saved) => {
      localStorage.setItem('f-light.profile', saved);
      const tasks: [start: number, ms: number][] = (globalThis as any).__tasks = [];
      new PerformanceObserver((list) => tasks.push(...list.getEntries().map((e): [number, number] => [e.startTime, e.duration]))).observe({ type: 'longtask' });
    }, JSON.stringify(profile));
    const ready: { model: string; at: number }[] = [];
    page.on('console', (message) => {
      const model = /model (\S+) \(flight/.exec(message.text())?.[1];
      if (model) ready.push({ model, at: performance.now() });
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });

    const opened = performance.now();
    await page.goto(`${url}?debug=1`, { waitUntil: 'commit' });
    await page.locator('.stage .drag').waitFor();
    const preview = performance.now() - opened;

    const name = await page.locator('.about h2').textContent(), picked = performance.now();
    await page.getByRole('button', { name: DRONES, exact: true }).click();
    await page.waitForFunction((old) => document.querySelector('.about h2')?.textContent !== old && document.querySelector('.stage .drag'), name);
    const next = performance.now() - picked;

    await page.waitForTimeout(LOOK_MS);
    const from = await page.evaluate(() => performance.now());
    const tapped = performance.now();
    await page.getByRole('button', { name: 'Fly', exact: true }).click();
    await page.locator('.start').waitFor({ state: 'detached' });
    const fly = performance.now() - tapped;
    const flown = () => ready.find((r) => r.model === WHOOP);
    while (!flown() || performance.now() - tapped < AFTER_MS) {
      if (performance.now() - tapped > 60_000) throw new Error('The flight\'s model never came.');
      await page.waitForTimeout(100);
    }
    const tasks = (await page.evaluate<[number, number][]>('globalThis.__tasks'))
      .filter(([at]) => at >= from && at < from + AFTER_MS).map(([, ms]) => ms);
    return {
      preview, next, fly, model: Math.max(0, flown()!.at - tapped),
      held: tasks.reduce((a, b) => a + b, 0), longest: Math.max(0, ...tasks),
    };
  } finally {
    await context.close();
  }
}
