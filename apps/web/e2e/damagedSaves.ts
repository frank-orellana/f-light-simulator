// A screen of pnpm playthrough: the game opened with broken data on the device, storage that is full, and none at all. It always
// gets to its menu, says what happened once, and keeps what was whole. Each broken part by itself: test/damagedSaves.test.ts.
import type { Page } from 'playwright';
import { defaultProfile } from '@f-light/core/profile';
import { withoutWorld } from './game.ts';

const KEYS = { profile: 'f-light.profile', places: 'f-light:places:v2', airports: 'f-light:basic-airports:v1', names: 'f-light:places:names', tiles: 'f-light:places:tiles', trials: 'f-light.presetTrials', boards: 'f-light.vrBoards' };
const SPANISH = { ...defaultProfile(), updatedAt: 1, showWelcome: false, language: 'es' };
const whole = JSON.stringify(SPANISH);
const everyKey = (text: string) => Object.fromEntries(Object.values(KEYS).map((key) => [key, text]));
/** Each: what is saved, what is said of it, and whether the language chosen before is still there. */
const CASES: { name: string; saved?: Record<string, string>; storage?: 'full' | 'none'; says?: RegExp; spanish?: boolean }[] = [
  { name: 'whole', saved: { [KEYS.profile]: whole }, spanish: true },
  { name: 'all cut short', saved: everyKey(whole.slice(0, whole.length >> 1)), says: /damaged/ },
  { name: 'all empty lists', saved: everyKey('[]'), says: /damaged/ },
  { name: 'every setting of a wrong type', saved: { [KEYS.profile]: JSON.stringify({ ...Object.fromEntries(Object.keys(SPANISH).map((key) => [key, [[null]]])), version: 2, language: 'es', showWelcome: false }) }, says: /dañado/, spanish: true },
  { name: 'from a newer version', saved: { [KEYS.profile]: JSON.stringify({ ...SPANISH, version: 9, hologram: { on: true } }) }, spanish: true },
  { name: 'huge', saved: { [KEYS.profile]: JSON.stringify({ ...SPANISH, controllers: Object.fromEntries(Array.from({ length: 3000 }, (_, i) => [`cal/a/usb/raw-8-4/${i}`, { type: 'radio', name: 'x'.repeat(900) }])) }) }, spanish: true },
  { name: 'full', saved: { [KEYS.profile]: whole }, storage: 'full', spanish: true },
  { name: 'refused', storage: 'none', says: /does not let the game save/ },
];

/** In the page, before its scripts. */
function refuse(how: 'full' | 'none') {
  const no = (name: string) => () => { throw new DOMException('not in this test', name); };
  if (how === 'full') Storage.prototype.setItem = no('QuotaExceededError');
  else for (const name of ['localStorage', 'sessionStorage', 'indexedDB', 'caches']) Object.defineProperty(globalThis, name, { configurable: true, get: no('SecurityError') });
}

export async function damagedSaves(page: Page, note: (text: string) => void) {
  const url = page.url(), browser = page.context().browser()!;
  await page.close(); // the computer draws one game at a time
  for (const { name, saved = {}, storage, says, spanish } of CASES) {
    const context = await browser.newContext({ viewport: { width: 900, height: 560 }, locale: 'en-US' });
    try {
      const own = await context.newPage(), wrong = (text: string) => note(`damaged saves, ${name}: ${text}`);
      own.on('pageerror', (err) => wrong(`page error: ${(err.stack ?? err.message).split('\n').slice(0, 3).join(' | ')}`));
      await withoutWorld(own, url);
      await own.addInitScript((values) => {
        if (sessionStorage.getItem('filled')) return; // not again as the page is opened the second time
        sessionStorage.setItem('filled', '1');
        for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value);
      }, saved);
      if (storage) await own.addInitScript(refuse, storage);
      const opened = async () => {
        await own.locator('button.fly, .start button').filter({ visible: true }).first().waitFor({ timeout: 60_000 });
        if (await own.locator('html').getAttribute('lang') !== (spanish ? 'es' : 'en')) wrong(`the game is in ${await own.locator('html').getAttribute('lang')}`);
      };
      const said = own.locator('.saved-trouble');
      await own.goto(url);
      await opened();
      await own.waitForTimeout(500);
      const text = await said.count() ? await said.innerText() : undefined;
      if (says ? !says.test(text ?? '') : text) wrong(`it says ${text}`);
      if (!says) continue;
      await said.getByRole('button').click();
      await said.waitFor({ state: 'detached' });
      if (storage) continue;
      await own.reload();
      await opened();
      await own.waitForTimeout(500);
      if (await said.count()) wrong('said again the next time');
    } catch (err) {
      note(`damaged saves, ${name}: stuck: ${String(err).split('\n')[0]}`);
    } finally {
      await context.close();
    }
  }
}
