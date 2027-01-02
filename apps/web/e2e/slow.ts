// Temporary: the longest tasks between Fly and the flight with the CPU 4 times slower. node slow.ts LABEL
import { defaultProfile } from '@f-light/core/profile';
import { devServer, launch, withoutWorld } from './game.ts';
const [label] = process.argv.slice(2), server = await devServer(), browser = await launch(true);
for (const map of ['kowd', 'kbos']) for (let round = 0; round < 4; round++) {
  const context = await browser.newContext({ viewport: { width: 640, height: 360 } }), page = await context.newPage();
  page.setDefaultTimeout(120_000);
  const profile = defaultProfile();
  await page.addInitScript((text) => {
    localStorage.setItem('f-light.profile', text);
    const all: number[][] = (globalThis as never as { __long: number[][] }).__long = [];
    new PerformanceObserver((list) => { for (const e of list.getEntries()) all.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true });
  }, JSON.stringify({ ...profile, updatedAt: 1, showWelcome: false, graphics: { ...profile.graphics, scenery: 'high', autoPreset: false }, flight: { aircraft: 'cadet', mode: 'freeflight', map } }));
  await withoutWorld(page, server.url);
  await page.goto(server.url);
  await page.locator('.start').waitFor();
  await page.waitForTimeout(1500);
  if (!await page.locator('.start .bar button.fly').count()) await page.locator('.start .modes > button').nth(1).click();
  await page.locator('.start .bar button.fly').last().waitFor();
  await page.waitForTimeout(1000);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const from = await page.evaluate(() => performance.now());
  await page.locator('.start .bar button.fly').last().click();
  await page.waitForFunction(() => performance.getEntriesByName('setMap').length > 0);
  await page.waitForTimeout(round ? 9000 : 20000);
  const got = await page.evaluate((t) => ({
    setMap: performance.getEntriesByName('setMap').map((e) => Math.round(e.duration)), builds: performance.getEntriesByName('builds').filter((e) => e.startTime > t).map((e) => Math.round(e.duration)).sort((a, b) => b - a).slice(0, 4),
    at: performance.getEntriesByName('setMap').map((e) => Math.round(e.startTime)), long: (globalThis as never as { __long: number[][] }).__long.filter(([s]) => s > t),
  }), from);
  const holds = got.long.filter(([s, d]) => got.at.some((a) => a >= s && a <= s + d));
  console.log(`FOUND ${label} ${map} ${round} setMap ${got.setMap} its task ${holds.map(([, d]) => d)} builds ${got.builds} longest tasks ${got.long.map(([, d]) => d).sort((a, b) => b - a).slice(0, 6)}`);
  await context.close();
}
await browser.close(); server.close(); process.exit(0);
