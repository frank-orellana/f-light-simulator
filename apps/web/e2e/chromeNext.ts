// The whole game in the next Chrome, before players get it: the start screen, then flights at Marshfield's runway and
// among its houses, over a city, a race and a lesson, on each preset, with pictures, fps and all the browser complains about.
//   pnpm chrome-next                      on this computer, in Playwright's Chromium (newer than Chrome): with OpenGL, whose
//                                         shaders Chrome checks as on phones, then with Direct3D, to compare the pictures
//   pnpm chrome-next --on SERIAL          on a USB phone or tablet, in Chrome Beta
// Options: --backends gl,d3d11, --package com.android.chrome (with --on: another Chrome), --presets low,medium,high,ultra,
//   --flights runway,houses,city,race,lesson, --url (a server that runs already), --out folder.
// Fails when a flight does not start or the browser says an error or a warning. When to run it: docs/TOOLS.md, "Check the next Chrome (Beta)".
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { defaultProfile, type Profile } from '@f-light/core/profile';
import { raceAircraft, TRACKS } from '@f-light/core/race/tracks';
import { withPreset, type GraphicsPreset } from '@f-light/core/settings';
import { defaultTutorialAircraft, defaultTutorialMap, isTutorialPlayable, TUTORIALS } from '@f-light/core/tutorials';
import type { Page } from 'playwright';
import { help } from '../../../scripts/help.ts';
import { devServer, launch, perf, type Backend } from './game.ts';
import { adbOf, browserTab, withDevice } from './usb.ts';

help(import.meta.url);
const { values: args } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: {
    on: { type: 'string' }, package: { type: 'string', default: 'com.chrome.beta' }, backends: { type: 'string', default: 'gl,d3d11' },
    presets: { type: 'string' }, flights: { type: 'string', default: 'runway,houses,city,race,lesson' },
    url: { type: 'string' }, out: { type: 'string', default: join(perf, 'chrome-next') },
  },
});
const LOAD_MS = 180_000;
/** After the loading screen: trees, textures and shaders still come in. */
const SETTLE_MS = 8000, VIEW_MS = 3000;

interface Flight { menu: RegExp; flight: Profile['flight']; views?: boolean }
const track = TRACKS[0], lesson = TUTORIALS.filter(isTutorialPlayable)[0];
const FLIGHTS: Record<string, Flight> = {
  runway: { menu: /Free flight/, flight: { aircraft: 'cadet', mode: 'freeflight', map: 'marshfield' }, views: true },
  houses: { menu: /Free flight/, flight: { aircraft: 'cadet', mode: 'freeflight', map: 'marshfield', start: { map: 'marshfield', at: [-409, 100], heading: 0.52 } } },
  city: { menu: /Free flight/, flight: { aircraft: 'tourer', mode: 'freeflight', map: 'kbos' }, views: true },
  race: { menu: /against the clock/, flight: { aircraft: raceAircraft(track)[0]?.id ?? 'racer', mode: 'race', map: track.map, track: track.id } },
  lesson: { menu: /Guided lessons/, flight: { aircraft: defaultTutorialAircraft(lesson) ?? 'cadet', mode: 'training', map: defaultTutorialMap(lesson), tutorial: lesson.id, assist: lesson.assist } },
};
const presets = (args.presets ?? (args.on ? 'medium,high' : 'low,medium,high,ultra')).split(',') as GraphicsPreset[];
const flights = args.flights.split(',').map((name) => {
  if (!FLIGHTS[name]) throw new Error(`Not a flight: ${name}. There are ${Object.keys(FLIGHTS).join(', ')}.`);
  return [name, FLIGHTS[name]] as const;
});
mkdirSync(args.out, { recursive: true });

/** What draws, and whether this Chrome refuses a function given textures and an array, as Chrome 160 began to with OpenGL. */
const drawnBy = () => {
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2')!;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const shader = gl.createShader(gl.FRAGMENT_SHADER)!;
  gl.shaderSource(shader, `#version 300 es
precision highp float; precision highp sampler2DShadow;
const vec3 P[64] = vec3[64](${Array.from({ length: 64 }, (_, i) => `vec3(${(i / 640).toFixed(5)}, 0., 0.)`).join(',')});
float sum(sampler2D d, sampler2DShadow s, vec3[64] p, vec2 at) { float r = 0.; for (int i = 0; i < 64; i++) r += texture(d, at + p[i].xy).r + texture(s, vec3(at + p[i].xy, .5)); return r; }
uniform sampler2D d; uniform sampler2DShadow s; in vec2 v; out vec4 o;
void main() { o = vec4(sum(d, s, P, v)); }`);
  gl.compileShader(shader);
  return {
    renderer: String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
    refuses: gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? '' : (gl.getShaderInfoLog(shader) ?? '').trim().split('\n')[0],
  };
};
const fps = (page: Page) => page.evaluate(() => new Promise<number>((done) => {
  let frames = 0, from: number | undefined;
  const next = (now: number) => {
    from ??= now;
    if (now - from >= 4000) { done(Math.round(frames * 1000 / (now - from))); return; }
    frames++;
    requestAnimationFrame(next);
  };
  requestAnimationFrame(next);
}));

let problems = 0;
async function check(page: Page, name: string, url: string, backend?: Backend) {
  page.setDefaultTimeout(LOAD_MS);
  const said = new Map<string, number>();
  const hear = (text: string) => said.set(text, (said.get(text) ?? 0) + 1);
  // The driver has its own remarks about the pictures taken; what did not load is told below, with its address.
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/Failed to load resource|GPU stall|GL Driver Message|the last page stopped on screen/.test(m.text())) hear(`${m.type()}: ${m.text().slice(0, 600)}`); });
  page.on('pageerror', (err) => hear(`page error: ${err.message.slice(0, 600)}`));
  // The API may not run here, and a map tile that has nothing is a 404.
  page.on('response', (r) => { if (r.status() >= 400 && !/^\/(api|v1|tiles)\//.test(new URL(r.url()).pathname)) hear(`${r.status()} ${r.url()}`); });
  const tell = () => {
    for (const [text, times] of said) console.log(`    ${times} x ${text}`);
    problems += said.size;
    said.clear();
  };
  const shot = (what: string) => page.screenshot({ path: join(args.out, `${name}-${what}.png`) });
  const blank = new URL('favicon.svg', url).href;

  await page.goto(blank);
  const it = await page.evaluate(drawnBy);
  console.log(`${name}: Chrome ${page.context().browser()!.version()}, ${it.renderer}\n  a shader function with textures and an array: ${it.refuses ? `refused (${it.refuses})` : 'accepted'}`);
  if (backend && process.platform === 'win32' && !(backend === 'gl' ? /OpenGL/ : /Direct3D11/).test(it.renderer)) throw new Error(`Not drawn with ${backend}`);

  for (const preset of presets) for (const [what, { menu, flight, views }] of flights) {
    let rate = 0;
    try {
      const profile = defaultProfile();
      await page.goto(blank); // the game, if open, would save its own over it
      await page.evaluate((text) => localStorage.setItem('f-light.profile', text), JSON.stringify({
        ...profile, updatedAt: 1, showWelcome: false, telemetry: false, soundVolume: 0, flight, graphics: withPreset(profile.graphics, preset, false, !!args.on),
      }));
      await page.goto(url);
      const fly = page.locator('button.fly').filter({ visible: true }).first();
      const entry = page.locator('button').filter({ hasText: menu, visible: true }).first();
      await fly.or(entry).first().waitFor();
      if (what === flights[0][0]) { await page.waitForTimeout(VIEW_MS); await shot(`${preset}-start`); }
      if (!await fly.isVisible()) await entry.click();
      await fly.click();
      await page.locator('button.fly').waitFor({ state: 'detached' });
      await page.locator('.race-loading').waitFor({ state: 'detached' });
      await page.waitForTimeout(SETTLE_MS);
      rate = await fps(page);
      await shot(`${preset}-${what}`);
      if (views) {
        for (const view of ['view2', 'view3']) {
          await page.keyboard.press('KeyV');
          await page.waitForTimeout(VIEW_MS);
          await shot(`${preset}-${what}-${view}`);
        }
        await page.keyboard.down('KeyW');
        await page.waitForTimeout(4000);
        await page.keyboard.down('ArrowDown');
        await page.waitForTimeout(1500);
        await page.keyboard.up('ArrowDown');
        for (const view of ['view3', 'view1', 'view2']) {
          await shot(`${preset}-${what}-flying-${view}`);
          await page.keyboard.press('KeyV');
          await page.waitForTimeout(500);
        }
        await page.keyboard.up('KeyW');
      }
      if (await page.locator('.graphics-error').count()) hear('the game says that its graphics failed');
    } catch (err) {
      hear(`did not finish: ${String(err).split('\n')[0]}`);
      await shot(`${preset}-${what}-failed`).catch(() => { /* the page is gone */ });
    }
    console.log(`  ${said.size ? 'FAIL' : 'ok  '} ${preset} ${what}, ${rate} fps`);
    tell();
  }
}

const server = args.url ? undefined : await devServer();
const url = args.url ?? server!.url;
try {
  if (args.on) {
    const serial = args.on, undo: (() => unknown)[] = [];
    await withDevice(serial, async () => {
      try {
        const page = await browserTab({ url }, adbOf(serial), undo, args.package);
        // The device is ours for now: the game left open in another tab slows this one.
        for (const old of page.context().pages()) if (old !== page && /^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(old.url())) await old.close();
        const blank = new URL('favicon.svg', url).href;
        await page.goto(blank);
        const before = await page.evaluate(() => localStorage.getItem('f-light.profile'));
        undo.push(async () => {
          await page.goto(blank);
          await page.evaluate((text) => { if (text === null) localStorage.removeItem('f-light.profile'); else localStorage.setItem('f-light.profile', text); }, before);
        });
        await check(page, `${serial.slice(0, 6)}-${args.package.split('.').at(-1)}`, url);
      } finally {
        for (const step of undo.reverse()) try { await step(); } catch (err) { console.warn(`${serial}: ${String(err)}`); }
      }
    }, 'pnpm chrome-next');
  } else {
    for (const backend of args.backends.split(',') as Backend[]) {
      const browser = await launch(false, backend);
      try {
        await check(await browser.newPage({ locale: 'en-US', viewport: { width: 1280, height: 640 } }), backend, url, backend);
      } finally {
        await browser.close();
      }
    }
  }
} finally {
  await server?.close();
}
console.log(problems ? `\n${problems} problems. Pictures: ${args.out}` : `\nNothing wrong. Pictures, to look at: ${args.out}`);
process.exit(problems ? 1 : 0);
