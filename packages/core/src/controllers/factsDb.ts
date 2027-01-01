// Reading what others found out about controllers, by USB vendor:product: SDL's list of controller types (zlib), which pads
// Chromium (BSD) and Firefox put into the standard layout, and the makers in the USB ID list (BSD). Used by
// scripts/import-controller-facts.ts; facts.ts looks things up in what it writes. Facts only, no code of theirs; of Firefox's file,
// which is MPL, only which ids it has (docs/CONTROLLER_DB.md, "Facts from free lists"). No DOM.

/** What a controller is a kind of, as SDL tells them apart; its sticks and buttons are then known. */
export const PAD_TYPES = {
  XBox360Controller: 'xbox360', XBoxOneController: 'xboxOne', XBoxEliteController: 'xboxElite',
  PS3Controller: 'ps3', PS4Controller: 'ps4', XInputPS4Controller: 'ps4XInput', PS5Controller: 'ps5', PS5EdgeController: 'ps5Edge',
  SwitchProController: 'switchPro', SwitchInputOnlyController: 'switchLike', XInputSwitchController: 'switchXInput',
  SwitchJoyConLeft: 'joyConLeft', SwitchJoyConRight: 'joyConRight', SwitchJoyConPair: 'joyConPair',
  Switch2ProController: 'switch2Pro', Switch2InputOnlyController: 'switch2Like', '8BitDoController': '8bitdo',
  SteamController: 'steam', SteamControllerV2: 'steam', SteamControllerTriton: 'steam2', SteamControllerNeptune: 'steamDeck', HoriSteamController: 'horiSteam',
} as const;
export type PadType = typeof PAD_TYPES[keyof typeof PAD_TYPES];

/** Where a browser puts a pad into the standard layout itself. */
export const PAD_SYSTEMS = ['windows', 'linux', 'mac'] as const;
export type PadSystem = typeof PAD_SYSTEMS[number];
export type XInputKind = 'xbox' | 'xbox360' | 'xboxOne';

interface Source { url: string; commit: string; license: string }
/** The generated file, packages/core/src/data/controllers/facts.json. Ids: "vendor:product", 4 hex digits each. */
export interface ControllerFacts {
  at: string;
  sources: { sdl: Source; chromium: Source; firefox: Source };
  /** SDL's type → the ids that are of it. */
  types: Partial<Record<PadType, string[]>>;
  /** Chromium gives these the standard layout, on the systems named by their first letters ("wlm"). */
  chromium: Record<string, string>;
  /** Firefox does, on any system. */
  firefox: string[];
  /** XInput devices, as Chromium knows them; known: those it knows and that are none. */
  xinput: Record<XInputKind, string[]>;
  known: string[];
}
/** The generated file, packages/core/src/data/controllers/usb-makers.json. */
export interface UsbMakers { at: string; source: Source & { version: string }; makers: Record<string, string> }

const hex = (id: string) => id.toLowerCase().padStart(4, '0');
const keyOf = (vendor: string, product: string) => `${hex(vendor)}:${hex(product)}`;
/** C++ without its comments. */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

/** SDL's controller_list.h. An id listed with two types is of neither; kinds we do not know by name are left out. */
export function typesFromSdl(text: string): ControllerFacts['types'] {
  const seen = new Map<string, Set<string>>();
  for (const [, vendor, product, type] of code(text).matchAll(/MAKE_CONTROLLER_ID\(\s*0x([0-9a-f]+)\s*,\s*0x([0-9a-f]+)\s*\)\s*,\s*k_eControllerType_(\w+)/gi)) {
    const key = keyOf(vendor, product);
    seen.set(key, (seen.get(key) ?? new Set()).add(type));
  }
  const types: ControllerFacts['types'] = {};
  for (const [key, of] of [...seen].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const type = (PAD_TYPES as Record<string, PadType | undefined>)[[...of][0]];
    if (of.size === 1 && type) (types[type] ??= []).push(key);
  }
  return types;
}

/** The names of ids in Chromium's gamepad_id_list.h and Firefox's GamepadRemapping.h; those made up for pads without ids are left out. */
function namedIds(header: string): Map<string, string> {
  const ids = new Map<string, string>();
  for (const [, name, vendor, product] of code(header).matchAll(/\b(k\w+)\s*=\s*0x([0-9a-f]{4})([0-9a-f]{4})\b/gi)) if (Number.parseInt(vendor, 16)) ids.set(name, keyOf(vendor, product));
  return ids;
}
/** The ids in a table of pads and the function that puts each into the standard layout. */
function remapped(header: string, file: string): string[] {
  const ids = namedIds(header), found = new Set<string>();
  for (const [, name] of code(file).matchAll(/\{\s*GamepadId::(k\w+)\s*,/g)) {
    const key = ids.get(name);
    if (key) found.add(key);
  }
  return [...found].sort();
}
export const firefoxRemaps = remapped;

/** Chromium's three files of remapped pads. */
export function chromiumRemaps(header: string, files: Record<PadSystem, string>): Record<string, string> {
  const on: Record<string, string> = {};
  for (const system of PAD_SYSTEMS) for (const key of remapped(header, files[system])) on[key] = (on[key] ?? '') + system[0];
  return Object.fromEntries(Object.entries(on).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** Chromium's gamepad_id_list.cc: all the pads it knows, and which talk XInput. */
export function chromiumIds(text: string): Pick<ControllerFacts, 'xinput' | 'known'> {
  const xinput: ControllerFacts['xinput'] = { xbox: [], xbox360: [], xboxOne: [] }, known: string[] = [];
  const lists: Record<string, string[] | undefined> = { None: known, Xbox: xinput.xbox, Xbox360: xinput.xbox360, XboxOne: xinput.xboxOne };
  for (const [, vendor, product, type] of code(text).matchAll(/\{\{0x([0-9a-f]+)\s*,\s*0x([0-9a-f]+)\}\s*,\s*kXInputType(\w+)\}/gi)) lists[type]?.push(keyOf(vendor, product));
  return { xinput, known };
}

/** The makers in usb.ids; their products start with a tab, and after the makers other lists follow. */
export function makersFromUsbIds(text: string): UsbMakers['makers'] {
  const makers: UsbMakers['makers'] = {};
  for (const line of text.split(/\r?\n/)) {
    if (/^[A-Z]+ /.test(line) && !/^[0-9a-f]{4} {2}/.test(line)) break;
    const [, vendor, name] = /^([0-9a-f]{4}) {2}(.+)$/.exec(line) ?? [];
    if (vendor) makers[vendor] = name.trim();
  }
  return makers;
}
