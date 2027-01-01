// Writes packages/core/src/data/controllers/facts.json and usb-makers.json: what free lists know of controllers by USB
// vendor:product (packages/core/src/controllers/factsDb.ts says what is taken of each, and what is not).
//
//   node scripts/import-controller-facts.ts              downloads the commits below
//   node scripts/import-controller-facts.ts --from DIR   reads files downloaded before, named as in FILES
// For newer lists change COMMITS, run it, and read what changed.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromiumIds, chromiumRemaps, firefoxRemaps, makersFromUsbIds, typesFromSdl, type ControllerFacts, type UsbMakers } from '../packages/core/src/controllers/factsDb.ts';
import { brandProblems } from '../apps/tools/asset-pipeline/brand/scan.ts';
import { help } from './help.ts';

help(import.meta.url);

const COMMITS = {
  sdl: ['libsdl-org/SDL', 'd1e3b87a37fa5cde6644f48b822cf9ec822fd5a9'],
  chromium: ['chromium/chromium', 'ed9db39dc3f547d42045e5f4655eb96b50873943'],
  firefox: ['mozilla-firefox/firefox', '34584aaaffc35358be189d67cf7fea3064e4da8d'],
  usb: ['usbids/usbids', '1db7614e9a896ff26041f2d4a1e2b0fe022e9101'],
} as const;
const FILES = {
  sdl: ['sdl', 'src/joystick/controller_list.h'],
  ids: ['chromium', 'device/gamepad/gamepad_id_list.cc'],
  idNames: ['chromium', 'device/gamepad/gamepad_id_list.h'],
  windows: ['chromium', 'device/gamepad/gamepad_standard_mappings_win.cc'],
  linux: ['chromium', 'device/gamepad/gamepad_standard_mappings_linux.cc'],
  mac: ['chromium', 'device/gamepad/gamepad_standard_mappings_mac.mm'],
  firefox: ['firefox', 'dom/gamepad/GamepadRemapping.cpp'],
  firefoxNames: ['firefox', 'dom/gamepad/GamepadRemapping.h'],
  usb: ['usb', 'usb.ids'],
} as const;
const OUT = new URL('../packages/core/src/data/controllers/', import.meta.url);

const { values: { from } } = parseArgs({ options: { from: { type: 'string' } } });
async function read([source, path]: typeof FILES[keyof typeof FILES]) {
  const name = `${source}_${path.split('/').at(-1)}`;
  if (from) return readFileSync(join(from, name), 'utf8');
  const [repo, commit] = COMMITS[source], res = await fetch(`https://raw.githubusercontent.com/${repo}/${commit}/${path}`);
  if (!res.ok) throw new Error(`${res.status} ${res.url}`);
  return await res.text();
}
const source = (of: keyof typeof COMMITS, path: string, license: string) => {
  const [repo, commit] = COMMITS[of];
  return { url: `https://github.com/${repo}/blob/${commit}/${path}`, commit, license };
};

const text = Object.fromEntries(await Promise.all(Object.entries(FILES).map(async ([name, file]) => [name, await read(file)]))) as Record<keyof typeof FILES, string>;
const at = new Date().toISOString().slice(0, 10);
const facts: ControllerFacts = {
  at,
  sources: {
    sdl: source('sdl', FILES.sdl[1], 'zlib'),
    chromium: source('chromium', FILES.ids[1], 'BSD-3-Clause'),
    firefox: source('firefox', FILES.firefox[1], 'MPL-2.0, of which only ids are taken'),
  },
  types: typesFromSdl(text.sdl),
  chromium: chromiumRemaps(text.idNames, text),
  firefox: firefoxRemaps(text.firefoxNames, text.firefox),
  ...chromiumIds(text.ids),
};
const makers: UsbMakers = {
  at, source: { ...source('usb', FILES.usb[1], 'BSD-3-Clause or GPL-2.0-or-later'), version: /^# Version: (\S+)/m.exec(text.usb)?.[1] ?? '' },
  // Not the two that make real aircraft: their names stay out of what we ship (docs/aircraft-references.md).
  makers: Object.fromEntries(Object.entries(makersFromUsbIds(text.usb)).filter(([, name]) => !brandProblems('', 'content', name).length)),
};
/** One line for each list or maker: a newer version's changes are then few lines. */
const lines = (data: object) => JSON.stringify(data, null, 1).replace(/\[\s+([^[\]{}]*?)\s+\]/g, (_, list: string) => `[${list.replace(/\s+/g, ' ')}]`);
writeFileSync(new URL('facts.json', OUT), `${lines(facts)}\n`);
writeFileSync(new URL('usb-makers.json', OUT), `${lines(makers)}\n`);
console.log(`${Object.values(facts.types).flat().length} types, ${Object.keys(facts.chromium).length} pads Chromium remaps and ${facts.firefox.length} Firefox does, ${facts.known.length + Object.values(facts.xinput).flat().length} ids Chromium knows, ${Object.keys(makers.makers).length} makers`);
