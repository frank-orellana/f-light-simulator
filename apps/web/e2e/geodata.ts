// The Geodata tool, for playthrough.ts: its own server on a folder made for the run and removed
// after, and its pages opened. No copy's data is read or written: the place is the Marshfield that
// is in Git, copied, and its airport one line of each airport list, so it runs on GitHub too.
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from 'playwright';
import { root } from './game.ts';
import { SLOW, type Note } from './screens.ts';

const TOOL = join(root, '../tools/geodata');
const BUILT = 'marshfield';
/** Has settings and no build once it is made, in the dialog for new places. */
const NEW = { code: 'KZZZ', name: 'Playthrough Field' };
const AIRPORTS = `ident,type,name,latitude_deg,longitude_deg,elevation_ft,iso_country,iso_region,municipality,gps_code,iata_code,local_code
KGHG,small_airport,Marshfield Municipal,42.0983,-70.6721,9,US,US-MA,Marshfield,KGHG,,GHG
${NEW.code},small_airport,${NEW.name},42.2,-71.2,50,US,US-MA,Nowhere,${NEW.code},,ZZZ
`;
const RUNWAYS = `airport_ident,length_ft,width_ft,surface,lighted,closed,le_ident,le_latitude_deg,le_longitude_deg,le_elevation_ft,le_heading_degT,le_displaced_threshold_ft,he_ident,he_latitude_deg,he_longitude_deg,he_elevation_ft,he_heading_degT,he_displaced_threshold_ft
KGHG,3900,100,ASPH,1,0,06,42.0946,-70.6782,9,46,,24,42.1020,-70.6678,9,226,
${NEW.code},3000,75,ASPH,1,0,09,42.2,-71.2055,50,90,,27,42.2,-71.1945,50,270,
`;

export async function geodataServer() {
  const folder = mkdtempSync(join(tmpdir(), 'f-light-geodata-'));
  const at = (...parts: string[]) => join(folder, ...parts);
  for (const made of ['home', 'data/cache', 'places', 'settings']) mkdirSync(at(made), { recursive: true });
  writeFileSync(at('data/cache/airports.csv'), AIRPORTS);
  writeFileSync(at('data/cache/runways.csv'), RUNWAYS);
  cpSync(join(root, 'public/places', BUILT), at('places', BUILT), { recursive: true });
  cpSync(join(TOOL, 'place-settings', `${BUILT}.json`), at('settings', `${BUILT}.json`));
  // As this builder made it, whichever that is: an older one's build has no release step to open.
  const version = /BUILDER_VERSION = (\d+)/.exec(readFileSync(join(TOOL, 'src/place/manifest.ts'), 'utf8'))![1];
  const place = JSON.parse(readFileSync(at('places', BUILT, 'place.json'), 'utf8')) as { builder: string };
  writeFileSync(at('places', BUILT, 'place.json'), JSON.stringify({ ...place, builder: `geodata build-place ${version}` }));

  const server = spawn(process.execPath, ['src/server.ts', '--dev'], {
    cwd: TOOL, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    env: {
      ...process.env, PORT: '5390', GEODATA_ON_DEMAND_TILES: '0',
      F_LIGHT_DATA: at('data'), DOWNLOAD_DIR: at('data/tiles'), F_LIGHT_BUILD_CACHE: at('data/cache/build'),
      F_LIGHT_PLACES: at('places'), F_LIGHT_PLACE_SETTINGS: at('settings'),
      // The online stores' keys are in the home folder: none here, so no store is asked.
      F_LIGHT_R2: at('home/r2.json'), HOME: at('home'), USERPROFILE: at('home'),
    },
  });
  const kill = () => { server.kill(); };
  process.once('exit', kill);
  const gone = new Promise<void>((done) => { server.once('exit', () => done()); });
  const close = async () => {
    if (server.connected) server.send('shutdown');
    const late = setTimeout(kill, 5000);
    await gone;
    clearTimeout(late);
    process.off('exit', kill);
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  };
  let said = '';
  const ready = new Promise<string>((done) => {
    const read = (chunk: Buffer) => {
      said += chunk.toString();
      const url = /geodata UI: (http:\S+)/.exec(said)?.[1];
      if (url) done(`${url}/`);
    };
    server.stdout!.on('data', read);
    server.stderr!.on('data', read);
  });
  const url = await Promise.race([ready, gone.then(() => ''), new Promise<string>((done) => { setTimeout(() => done(''), 60_000).unref(); })]);
  if (url) return { url, close };
  await close();
  throw new Error(`The geodata server did not start:\n${said}`);
}

/** The server's own answers, but for what it would ask the internet; nothing that builds, or changes this repository's files. */
export const geodataApi = (page: Page, url: string) =>
  page.route(`${url}api/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/api/aeroways') {
      return route.fulfill({ json: { taxiways: [{ points: [[42.096, -70.676], [42.1, -70.67]], width: 10, ref: 'A' }], aprons: [], helipads: [], gates: [] } });
    }
    if (pathname === '/api/probe') return route.fulfill({ json: [] });
    if (/^\/api\/(tile|geocode|estimate)\b/.test(pathname)) return route.fulfill({ status: 404, json: { error: 'not in a playthrough' } });
    // A new place is a file in the run's own folder.
    return route.request().method() === 'GET' || pathname === '/api/places' ? route.continue() : route.abort();
  });

/** Every page, and every step of a place that is built and of a new one. */
export async function geodata(page: Page, note: Note) {
  /** Once `there` is on the page: nothing on it says that something failed. */
  const look = async (where: string, there: string) => {
    await page.locator(there).filter({ visible: true }).first().waitFor({ timeout: SLOW });
    await page.waitForLoadState('networkidle', { timeout: SLOW }).catch(() => { /* its live connection stays open */ });
    await page.waitForTimeout(250);
    const wrong = await page.evaluate(() => [
      /.{0,40}(\bNaN\b|\bundefined\b|\[object|Infinity).{0,40}/.exec(document.body.innerText)?.[0],
      ...[...document.querySelectorAll<HTMLElement>('.notice.err, .err-text, [role=alert], .maphint')].map((el) => el.innerText.trim()),
    ].filter(Boolean));
    for (const text of wrong) note(`geodata, ${where}: ${text}`);
  };
  const steps = async (place: string) => {
    await page.locator('.ws-body .panel').waitFor({ timeout: SLOW });
    const all = page.locator('.steps .step'), count = await all.count();
    if (count < 7) note(`geodata, ${place}: only ${count} steps`);
    for (let i = 0; i < count; i++) {
      const name = (await all.nth(i).locator('span').last().innerText()).split('\n')[0];
      await all.nth(i).click();
      await look(`${place}, ${name}`, `.steps .step.cur:nth-child(${i + 1})`);
      if (!(await page.locator('.ws-body .panel .scroll').innerText()).trim()) note(`geodata, ${place}, ${name}: an empty step`);
      if (!await page.locator('.map .leaflet-marker-icon, .map canvas').count()) note(`geodata, ${place}, ${name}: nothing on the map`);
    }
  };
  const tabs = page.locator('header .nav a');

  await look('places', 'table.pl tr.click');
  await tabs.nth(1).click();
  await look('releases', '.home table.pl tbody tr');
  await tabs.nth(2).click();
  await look('sources', '.lib table.pl tr.click');
  await page.locator('.lib table.pl tr.click').first().click();
  await look('a source', '.drawer .form');
  await tabs.nth(3).click();
  await look('storage', '.home .budget .lg');
  await page.locator('.home > button.btn').last().click();
  await look('a new download', '.home .budget .form');

  await tabs.nth(0).click();
  await page.locator('table.pl tr.click').first().click();
  await steps(BUILT);
  await tabs.nth(0).click();
  await page.locator('.home-hd .btn.pri').click();
  await page.locator('.modal .bigsearch').fill(NEW.code);
  await look('a new place', '.modal .results .r.on');
  await page.locator('.modal .ft .btn.pri').click();
  await steps(NEW.name);
}
