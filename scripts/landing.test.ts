import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { ASSETS, buildLanding, type Landing } from '../apps/landing/build.ts';
import { CONTACT, contactProblem } from '../apps/landing/contact.ts';
import { en, type Texts } from '../apps/landing/texts/en.ts';
import { es } from '../apps/landing/texts/es.ts';

const landing: Landing = { build: '2036', date: new Date('2026-12-30T18:05:00Z'), contact: 'players@example.com', firstDownloadMB: 12.46 };
const PAGES = [['index.html', en], ['es/index.html', es]] as const;

function build(options: Partial<Landing> = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'landing-'));
  buildLanding(folder, { ...landing, ...options });
  return { folder, page: (name: string) => readFileSync(join(folder, name), 'utf8') };
}
const site = build();

/** Every address in a page, a style sheet or the motion's file. */
const addresses = (text: string) => [
  ...[...text.matchAll(/ (?:src|href|data-motion)="([^"]+)"/g), ...text.matchAll(/url\("?([^")]+)"?\)/g), ...text.matchAll(/"([\w-]+\.webp)"/g)].map(([, address]) => address!),
  ...[...text.matchAll(/ srcset="([^"]+)"/g)].flatMap(([, set]) => set!.split(', ').map((one) => one.split(' ')[0]!)),
];
const outside = (address: string) => /^(#|https:|mailto:)/.test(address);

test('both languages have the same texts, with the same tags and links, and the page uses every one', () => {
  const tags = (text: string) => (text.match(/<[^>]+>/g) ?? []).sort();
  const template = readFileSync(join(import.meta.dirname, '../apps/landing/page.html'), 'utf8');
  assert.deepEqual(Object.keys(es).sort(), Object.keys(en).sort());
  for (const name of Object.keys(en) as (keyof Texts)[]) {
    assert.ok(en[name].trim() && es[name].trim(), name);
    assert.deepEqual(tags(es[name]), tags(en[name]), name);
    assert.ok(!`${en[name]}${es[name]}`.includes('"') || tags(en[name]).length, `${name}: a straight quote would end an attribute`);
    assert.ok(template.includes(`{{${name}}}`), `${name} is not in the page`);
  }
});

test('no placeholder is left, with every value and with none that may be missing', () => {
  for (const made of [site, build({ firstDownloadMB: undefined, vr: true })])
    for (const [name] of PAGES) assert.doesNotMatch(made.page(name), /\{\{|\}\}|\bNN|undefined|NaN/, name);
});

test('it has the contact address, and is not made without a real one', () => {
  for (const [name] of PAGES) assert.match(site.page(name), /<a href="mailto:players@example\.com">players@example\.com<\/a>/);
  for (const contact of ['CONTACT-ADDRESS-FROM-FRANK', '', '[contact address]', 'name@', 'a b@example.com', '"@example.com'])
    assert.throws(() => build({ contact }), /no contact address yet/, contact);
  // What contact.ts holds: Frank's address, or a placeholder that the build refuses.
  assert.ok(!contactProblem(CONTACT) || CONTACT === 'CONTACT-ADDRESS-FROM-FRANK');
});

test('the build, its time and the first download are as given; a download not known has no line', () => {
  assert.match(site.page('index.html'), /<dd>~12 MB<\/dd>/);
  assert.match(site.page('index.html'), /2036, <time id="built" datetime="2026-12-30T18:05:00\.000Z">[^<]*18:05 UTC</);
  assert.match(site.page('es/index.html'), /30 de diciembre/);
  assert.match(build({ firstDownloadMB: 7.46 }).page('es/index.html'), /~7,5 MB/);
  for (const [name, texts] of PAGES) assert.ok(!build({ firstDownloadMB: undefined }).page(name).includes(texts.firstDownload));
});

test('the page says there is VR only if the game has it', () => {
  const vr = build({ vr: true });
  for (const [name, texts] of PAGES) {
    assert.ok(site.page(name).includes(texts.headsetToday) && !site.page(name).includes(texts.headsetTodayVr));
    assert.ok(vr.page(name).includes(texts.headsetTodayVr) && !vr.page(name).includes(texts.headsetToday));
  }
});

test('every file named exists, and every file is used', () => {
  const used = new Set<string>();
  const follow = (file: string) => {
    for (const address of addresses(readFileSync(join(site.folder, file), 'utf8')).filter((a) => !outside(a) && !/^(\.\.\/)?play\/$/.test(a))) {
      const target = join(dirname(file), address.endsWith('/') ? join(address, 'index.html') : address);
      assert.ok(statSync(join(site.folder, target), { throwIfNoEntry: false })?.isFile(), `${file}: ${address}`);
      if (!used.has(target)) {
        used.add(target);
        if (/\.(css|json)$/.test(target)) follow(target);
      }
    }
  };
  for (const [name] of PAGES) follow(join(name));
  for (const file of readdirSync(join(site.folder, ASSETS))) assert.ok(used.has(join(ASSETS, file)), `${file} is not used`);
  for (const file of readdirSync(join(import.meta.dirname, '../apps/landing/pictures')))
    assert.ok([...used].some((name) => name.replace(/-\w{10}(?=\.\w+$)/, '') === join(ASSETS, file)), `pictures/${file} is not used`);
});

test('it keeps to the game\'s security policy: no script or style in the page, nothing from elsewhere', () => {
  for (const [name] of PAGES) {
    const page = site.page(name);
    assert.doesNotMatch(page, /<script(?![^>]* src=)|<style| style=| on\w+="|<base|<iframe/, name);
    // Links may leave the site; what the page loads may not.
    const loaded = page.replace(/<a [^>]*>/g, '');
    assert.deepEqual(addresses(loaded).filter(outside), [], name);
    assert.match(page, /<meta name="robots" content="noindex/);
  }
});

test('it is light: under 300 KB on a phone with a sharp screen', () => {
  const size = (address: string) => statSync(join(site.folder, address)).size;
  for (const [name] of PAGES) {
    const page = site.page(name).replaceAll('../', '');
    // The largest of each picture, but the first screen's only as the phone has it.
    const pictures = [...page.matchAll(/<source[^>]* srcset="([^"]+)"|<img[^>]* srcset="([^"]+)"/g)].map(([, phone, any]) => phone ?? any!)
      .filter((set) => !set.includes('/hero-1280')).map((set) => set.split(', ').at(-1)!.split(' ')[0]!);
    // The motion comes after the page: counted below.
    const others = readdirSync(join(site.folder, ASSETS)).filter((file) => !/\.(webp|json)$/.test(file)).map((file) => `${ASSETS}/${file}`);
    const bytes = [name, ...others, ...pictures].reduce((sum, file) => sum + size(file), 0);
    assert.equal(pictures.length, 4);
    assert.ok(bytes < 300_000, `${name}: ${Math.round(bytes / 1000)} KB`);
  }
});

test('what it sends is a popup that opens without the script too, and says why', () => {
  for (const [name, texts] of PAGES) {
    const page = site.page(name), popup = /<dialog id="what-it-sends".*?<\/dialog>/s.exec(page)?.[0] ?? '';
    assert.match(page, /<a class="ask" href="#what-it-sends">/);
    for (const [key, text] of Object.entries(texts))
      if (/^sent(?!Title)/.test(key)) assert.ok(popup.includes(text) && page.split(text).length === 2, `${key} is only in the popup`);
    assert.ok(popup.indexOf(texts.sentWhy) < popup.indexOf(texts.sentInTitle));
  }
  assert.match(readFileSync(join(import.meta.dirname, '../apps/landing/page.css'), 'utf8'), /dialog:target\{display:block/);
});

test('the first screen\'s motion: for every width of the picture, light, and from rest to rest', () => {
  interface Motion { pictures: Record<string, { atlas: string; size: number[]; regions: { at: number[]; top: number; across: number }[]; frames: number[][] }> }
  const file = readdirSync(join(site.folder, ASSETS)).find((name) => name.endsWith('.json'))!;
  const { pictures }: Motion = JSON.parse(readFileSync(join(site.folder, ASSETS, file), 'utf8'));
  const stills = new Set(addresses(site.page('index.html')).filter((name) => /\/hero-/.test(name) && name.endsWith('.webp')).map((name) => name.slice(ASSETS.length + 1)));
  assert.deepEqual(new Set(Object.keys(pictures)), stills);
  const size = (name: string) => statSync(join(site.folder, ASSETS, name)).size;
  for (const [still, { atlas, regions, frames }] of Object.entries(pictures)) {
    const most = still.includes('phone') ? 250_000 : 600_000;
    assert.ok(size(atlas) + size(file) < most, `${still}: ${Math.round((size(atlas) + size(file)) / 1000)} KB more`);
    for (const frame of frames) assert.equal(frame.length, regions.length);
    for (const frame of [frames[0]!, frames.at(-1)!]) assert.ok(frame.every((patch) => patch === -1), `${still}: the loop would jump`);
  }
});

test('the maps, lessons and settings it names are the game\'s', () => {
  const web = join(import.meta.dirname, '../apps/web');
  const places: { places: { name: string }[] } = JSON.parse(readFileSync(join(web, 'public/places/index.json'), 'utf8'));
  for (const map of ['Marshfield', 'Boston Logan', 'Norwood', 'Lake Tahoe', 'El Salvador']) {
    assert.ok(places.places.some(({ name }) => name.includes(map)), map);
    assert.ok(en.also.includes(map) && es.also.includes(map), map);
  }
  const named = {
    en: ['Training', 'How to fly', 'Approach, flaps & landing', 'Race', 'Strip loop', 'Parcel to the roof', 'Hiker rescue', 'Settings', 'General', 'Privacy', 'Share anonymous usage data', 'Send'],
    es: ['Entrenamiento', 'Cómo volar', 'Aproximación, flaps y aterrizaje', 'Carrera', 'Vuelta a la pista', 'Paquete a la azotea', 'Rescate de un excursionista', 'Ajustes', 'General', 'Privacidad', 'Compartir datos de uso anónimos', 'Enviar'],
  };
  for (const texts of [en, es]) {
    const folder = join(web, 'src/i18n/locales', texts.lang), page = Object.values(texts).join('\n').replaceAll('&amp;', '&');
    const game = readdirSync(folder).map((file) => readFileSync(join(folder, file), 'utf8')).join('\n');
    for (const name of named[texts.lang as 'en' | 'es']) {
      assert.ok(game.includes(`'${name}`), `the game has no "${name}"`);
      assert.ok(page.includes(name), `the page has no "${name}"`);
    }
  }
});
