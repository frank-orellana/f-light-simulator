// Reading SDL_GameControllerDB (https://github.com/mdqinc/SDL_GameControllerDB, zlib licence) for
// controller names by USB vendor:product. Used by scripts/import-sdl-names.ts at build time; the
// apps read the generated table through sdlNames.ts. Only names: SDL's button and axis maps are
// for its own drivers, not for the browser (docs/CONTROLLER_DB.md, "Names from SDL"). No DOM.

// Names that say nothing about the model ("USB Gamepad"): left out, as describeController does.
const GENERIC = /^(generic\s+)?(usb\s+|wireless\s+|bluetooth\s+)?(unknown\s+)?(joystick|gamepad|game\s*pad|game\s*controller|controller|hid device)?$/i;

/** The generated file, packages/core/src/data/controllers/sdl-names.json. */
export interface SdlNames {
  source: { url: string; commit: string; license: string; at: string };
  /** "vendor:product" (4 hex digits each) → the name most entries give it. */
  names: Record<string, string>;
}

/**
 * The vendor and product ids in an SDL GUID, when it has them. A GUID is 16 bytes: bus (0x03 USB,
 * 0x05 Bluetooth), CRC, vendor (little endian), 0, product (little endian), 0, version, driver.
 * GUIDs made from a name (old Mac and XInput ones) have other bytes where the zeros are.
 */
export function guidIds(guid: string): string | null {
  if (!/^[0-9a-f]{32}$/i.test(guid)) return null;
  const b = Array.from({ length: 16 }, (_, i) => parseInt(guid.slice(i * 2, i * 2 + 2), 16));
  if ((b[0] !== 0x03 && b[0] !== 0x05) || b[6] || b[7] || b[10] || b[11]) return null;
  const vendor = b[4] | (b[5] << 8);
  const product = b[8] | (b[9] << 8);
  if (!vendor) return null;
  const hex = (n: number) => n.toString(16).padStart(4, '0');
  return `${hex(vendor)}:${hex(product)}`;
}

/**
 * One name per vendor:product. When entries disagree, a name given by more than half of them wins;
 * otherwise the ids are shared by unrelated pads (cheap clones) and the key is left out. Generic
 * names ("USB Gamepad") count as entries but are never the name.
 */
export function namesFromDb(text: string): Record<string, string> {
  const seen = new Map<string, Map<string, { name: string; n: number }>>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [guid, name] = line.split(',');
    const key = guid ? guidIds(guid) : null;
    const clean = name?.replace(/\s+/g, ' ').trim();
    if (!key || !clean) continue;
    const byName = seen.get(key) ?? new Map();
    // A generic name is counted, so it outvotes a lone product name on ids many clones share.
    const fold = GENERIC.test(clean) ? '' : clean.toLowerCase();
    const was = byName.get(fold);
    byName.set(fold, { name: fold ? (was?.name ?? clean) : '', n: (was?.n ?? 0) + 1 });
    seen.set(key, byName);
  }
  const out: Record<string, string> = {};
  for (const key of [...seen.keys()].sort()) {
    const options = [...seen.get(key)!.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
    const total = options.reduce((sum, o) => sum + o.n, 0);
    if (options[0].name && options[0].n * 2 > total) out[key] = options[0].name;
  }
  return out;
}
