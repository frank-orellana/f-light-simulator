// Temporary: the frames round the end of the loading screen, the CPU slowed. node slow.ts LABEL RATE ROUNDS
import { defaultProfile } from '@f-light/core/profile';
import { devServer, launch, withoutWorld } from './game.ts';
const [label, rate, rounds, preset] = process.argv.slice(2), server = await devServer(), browser = await launch(true);
for (const map of ['kowd']) for (let round = 0; round <= Number(rounds); round++) {
  const context = await browser.newContext({ viewport: { width: 480, height: 270 } }), page = await context.newPage();
  page.setDefaultTimeout(120_000);
  const profile = defaultProfile();
  await page.addInitScript((text) => {
    localStorage.setItem('f-light.profile', text);
    const ticks: number[] = (globalThis as never as { __ticks: number[] }).__ticks = [];
    const tick = (now: number) => { ticks.push(now); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    const all: number[][] = (globalThis as never as { __long: number[][] }).__long = [];
    new PerformanceObserver((list) => { for (const e of list.getEntries()) all.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true });
  }, JSON.stringify({ ...profile, updatedAt: 1, showWelcome: false, graphics: { ...profile.graphics, scenery: preset, autoPreset: false }, flight: { aircraft: 'cadet', mode: 'freeflight', map } }));
  await withoutWorld(page, server.url);
  await page.goto(server.url);
  await page.locator('.start').waitFor();
  await page.waitForTimeout(1500);
  if (!await page.locator('.start .bar button.fly').count()) await page.locator('.start .modes > button').nth(1).click();
  await page.locator('.start .bar button.fly').last().waitFor();
  await page.waitForTimeout(1500);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(rate) });
  const fly = await page.evaluate(() => performance.now());
  await page.locator('.start .bar button.fly').last().click();
  await page.waitForFunction(() => (globalThis as never as { __log: { off?: number } }).__log?.off, undefined, { timeout: 60_000 });
  await page.waitForTimeout(6000);
  const got = await page.evaluate(() => ({ ticks: (globalThis as never as { __ticks: number[] }).__ticks, log: (globalThis as never as { __log: unknown[][] & { off: number } }).__log.slice(), off: (globalThis as never as { __log: { off: number } }).__log.off, long: (globalThis as never as { __long: number[][] }).__long }));
  if (round) {
    const gaps = got.ticks.slice(1).map((at, i) => [Math.round(got.ticks[i] - got.off), Math.round(at - got.ticks[i])]);
    const within = (ms: number) => Math.max(...gaps.filter(([from, took]) => from + took > 0 && from < ms).map(([, took]) => took));
    console.log(`SUM ${label} ${round} flight ${Math.round(got.off - fly)} gap within 100 ms ${within(100)}, 500 ms ${within(500)}; gaps ${gaps.filter(([from, took]) => from > -1500 && from < 600 && took > 45).map(([from, took]) => `${from}:${took}`).join(' ')}`);
    console.log(`FOUND ${label} ${round}: fly to flight ${Math.round(got.off - fly)} ms; long tasks (from the end): ${got.long.filter(([s]) => s > got.off - 1500 && s < got.off + 3000).map(([s, d]) => `${Math.round(s - got.off)}:${d}`).join(' ')}`);
    let last = '';
    for (const [at, dt, covered, tiles, builds, slices, whole, version, trees, draws, cpu, built] of got.log as (number | boolean)[][]) {
      const t = Math.round(Number(at) - got.off), state = [covered && 'covered', tiles && 'tiles', builds && `builds ${builds}`, slices && 'slices', whole && 'whole', `v${version}`, `t${trees}`].filter(Boolean).join(' ');
      const now = state.replace(/builds \d+/, 'builds');
      if (t > -2500 && t < 4000 && (now !== last || Number(cpu) > 60 || (t > -500 && t < 500))) console.log(`  ${t} ms: after ${Math.round(Number(dt))}, ${state}, draws ${draws}, script ${Math.round(Number(cpu))} builds ${Math.round(Number(built))}`);
      last = now;
    }
  }
  await context.close();
}
await browser.close(); server.close(); process.exit(0);
