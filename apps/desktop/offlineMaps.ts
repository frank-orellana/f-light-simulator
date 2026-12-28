// smoke.ts --offline: a map that was only flown online flies again with no connection, and one that never was says so.
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import type { ElectronApplication, Page } from 'playwright';
import { defaultProfile } from '../../packages/core/src/profile.ts';

/** The network cut off: every request goes to a proxy that is not there. */
const NO_NETWORK = '--proxy-server=127.0.0.1:9';
/** The list of maps stays good for 60 s in the browser's own cache: sooner, being offline shows nothing. */
const LIST_STALE_MS = 65_000;
/** The game waits up to 60 s for a flight's own loading before it fetches the rest of a map (platform/placeFiles.ts). */
const WHOLE_MS = 120_000;
interface Stored { entry: { slug: string }; whole?: boolean; kept: boolean }

export async function offlineMaps(launch: (...more: string[]) => Promise<ElectronApplication>, flown: string, never?: string, shots?: string) {
  /** Opens the app on this map and presses Fly; true: it flies there. */
  const fly = async (page: Page, map: string) => {
    const start = defaultProfile();
    await page.evaluate((text) => { localStorage.setItem('f-light.profile', text); }, JSON.stringify({
      ...start, updatedAt: 1, showWelcome: false, flight: { ...start.flight, mode: 'freeflight', map },
    }));
    await page.reload();
    const button = page.locator('button.fly').first(), mode = page.getByRole('button', { name: /Free flight/ }), said = page.locator('output.hint');
    await button.or(mode).first().waitFor();
    if (!await button.isVisible()) await mode.click(); // the menu opens on the modes, or on the last flight
    await button.click();
    const from = Date.now();
    const up = await Promise.race([
      button.waitFor({ state: 'detached', timeout: 60_000 }).then(() => true),
      said.filter({ hasText: 'downloaded' }).waitFor({ timeout: 60_000 }).then(() => false),
    ]);
    return { up, ms: Date.now() - from, said: up ? '' : await said.innerText() };
  };
  const inApp = async (more: string[], run: (page: Page) => Promise<void>) => {
    const electron = await launch(...more);
    try {
      const page = await electron.firstWindow();
      page.setDefaultTimeout(60_000);
      await page.waitForLoadState();
      await run(page);
    } finally { await electron.close(); }
  };
  const picture = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: join(shots, `offline-${name}.png`) }); };

  await inApp([], async (page) => {
    const { up, said } = await fly(page, flown);
    if (!up) throw new Error(`${flown} does not fly online: ${said}`);
    const from = Date.now();
    await page.waitForFunction((slug) => (JSON.parse(localStorage.getItem('f-light:places:v2') ?? '[]') as Stored[])
      .some((p) => p.entry.slug === slug && p.whole && !p.kept), flown, { timeout: WHOLE_MS, polling: 500 });
    console.log(`${flown}: flown online, all here ${Math.round((Date.now() - from) / 1000)} s after take-off`);
    await picture(page, 'online');
  });
  await wait(LIST_STALE_MS);
  await inApp([NO_NETWORK], async (page) => {
    const refused = new Map<string, number>();
    page.on('response', (r) => {
      if (r.status() < 500) return;
      const what = new URL(r.url()).pathname.split('/').slice(1, 4).join('/');
      refused.set(what, (refused.get(what) ?? 0) + 1);
    });
    const there = await fly(page, flown);
    if (!there.up) throw new Error(`${flown} does not fly offline: ${there.said}`);
    await page.waitForTimeout(12_000);
    await picture(page, 'offline');
    console.log(`${flown}: flies offline, up in ${there.ms} ms; asked in vain: ${JSON.stringify(Object.fromEntries(refused))}`);
    if (!never) return;
    const away = await fly(page, never);
    await picture(page, 'never');
    if (away.up) throw new Error(`${never} was never here, and something else is flown in its place`);
    if (away.said.includes(never)) throw new Error('Not its name: ' + away.said);
    console.log(`${never}: refused in ${away.ms} ms: ${away.said}`);
  });
}
