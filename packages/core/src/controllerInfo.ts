import type { ControllerType } from './profile.ts';

/** What the browser tells us about a controller (plain data, no DOM). */
export interface PadInfo { id: string; index: number; mapping: string; axes: number; buttons: number }

export interface ControllerInfo {
  name: string | null; // product name from the id, null when missing or generic
  vendorId?: string; // 4 hex digits
  productId?: string;
  vendor?: string; // manufacturer, from a short table of USB vendor ids
  type: ControllerType | null; // best guess, null when unknown
  /** Set when a drone's flight controller passes the radio through as a USB joystick. */
  relay?: { firmware: string; board: string };
}

// Flight-controller firmwares that can act as a USB joystick for the bound radio.
const FC_FIRMWARE: Record<string, string> = {
  betaflight: 'Betaflight', inav: 'INAV', emuflight: 'EmuFlight',
  quicksilver: 'QuickSilver', ardupilot: 'ArduPilot',
};
const FC_PATTERN = new RegExp(String.raw`\b(${Object.keys(FC_FIRMWARE).join('|')})\b\s*(.*)`, 'i');

// USB vendor ids. Brand names are proper nouns, so they are not translated.
const VENDORS: Record<string, { name: string; type?: ControllerType }> = {
  '045e': { name: 'Microsoft', type: 'gamepad' },
  '054c': { name: 'Sony', type: 'gamepad' },
  '057e': { name: 'Nintendo', type: 'gamepad' },
  '28de': { name: 'Valve', type: 'gamepad' },
  '2dc8': { name: '8BitDo', type: 'gamepad' },
  '0e6f': { name: 'PDP', type: 'gamepad' },
  '0f0d': { name: 'Hori', type: 'gamepad' },
  '1532': { name: 'Razer', type: 'gamepad' },
  '046d': { name: 'Logitech' },
  '0738': { name: 'Mad Catz' },
  '044f': { name: 'Thrustmaster', type: 'flightstick' },
  '06a3': { name: 'Saitek', type: 'flightstick' },
  '231d': { name: 'VKB', type: 'flightstick' },
  '3344': { name: 'Virpil', type: 'flightstick' },
  '0483': { name: 'STMicroelectronics', type: 'radio' }, // EdgeTX / OpenTX radios
  '1209': { name: 'pid.codes', type: 'radio' }, // open-source hardware, incl. ExpressLRS / EdgeTX
  '2ca3': { name: 'DJI', type: 'radio' }, // remote controllers that work as a USB joystick
};

// Exact vendor:product pairs; checked before VENDORS.
const PRODUCTS: Record<string, { name: string; type?: ControllerType }> = {
  '1209:4f54': { name: 'EdgeTX / OpenTX', type: 'radio' }, // radio in USB joystick mode
  // ST's joystick id, kept by many STM32 radios running OpenTX or EdgeTX (e.g. EMAX E8).
  '0483:5710': { name: 'EdgeTX / OpenTX', type: 'radio' },
  // Default id of the ESP32 BLE gamepad library, used by radios in Bluetooth joystick mode
  // (e.g. RadioMaster). Other ESP32 Bluetooth gamepads share it, so this is only a guess.
  'e502:bbab': { name: 'ESP32 Bluetooth', type: 'radio' },
};

// Model names for controllers whose id names nothing useful ("Wireless Gamepad"), by vendor:product.
const MODELS: Record<string, string> = {
  '057e:2009': 'Switch Pro Controller', // over Bluetooth; Windows shows none over USB without Steam
  '057e:2006': 'Joy-Con (L)',
  '057e:2007': 'Joy-Con (R)',
};

// Checked in order; the first match wins.
const KEYWORDS: [RegExp, ControllerType][] = [
  [/wheel|driving force|\bg2[39]\b|\bg92[03]\b|\bt(150|248|300|gt)\b|\btmx\b/i, 'wheel'],
  [/yoke|pedal|throttle quadrant|flight panel/i, 'yoke'],
  [/edgetx|opentx|radiomaster|frsky|taranis|jumper|tx16|tx12|zorro|boxer|flysky|spektrum|transmitter|\bradio\b/i, 'radio'],
  [/hotas|flight ?stick|t\.?16000|extreme 3d|x5[256]|warthog|gladiator|\bstick\b/i, 'flightstick'],
  [/xbox|dualshock|dualsense|playstation|switch pro|joy-con|gamepad|game controller/i, 'gamepad'],
];

const GENERIC = /^(generic\s+)?(usb\s+|wireless\s+)?(unknown\s+)?(joystick|gamepad|game\s*controller|controller|hid device)?$/i;

const hex4 = (s: string) => s.toLowerCase().padStart(4, '0');

/** Splits a Gamepad.id into name and USB ids. Handles Chrome, Firefox and Safari formats. */
export function parseGamepadId(id: string): { name: string; vendorId?: string; productId?: string } {
  const firefox = /^([0-9a-f]{1,4})-([0-9a-f]{1,4})-(.*)$/i.exec(id);
  if (firefox) return { name: firefox[3].trim(), vendorId: hex4(firefox[1]), productId: hex4(firefox[2]) };
  const chrome = /^(.*?)\s*\([^()]*Vendor: ([0-9a-f]{4}) Product: ([0-9a-f]{4})\)\s*$/i.exec(id);
  if (chrome) return { name: chrome[1].trim(), vendorId: hex4(chrome[2]), productId: hex4(chrome[3]) };
  return { name: id.replace(/\s*\([^()]*STANDARD GAMEPAD[^()]*\)\s*$/i, '').trim() };
}

/**
 * Stable key for a controller model: "vid:pid" when the id carries USB ids, else the cleaned
 * name. Browsers format Gamepad.id differently, so configs, telemetry and (later) the server's
 * default configs all use this key, never the raw id. One model shares one config; note that
 * some browsers may order a model's axes differently, which matters once configs sync.
 */
export function controllerKey(id: string): string {
  const { vendorId, productId } = parseGamepadId(id);
  return vendorId && productId ? `${vendorId}:${productId}` : id.trim().replace(/\s+/g, ' ').slice(0, KEY_LENGTH);
}
/** Whether many models share this key, so it names none of them: Firefox on Windows calls every
 *  controller that uses XInput (all the Xbox-style ones) "xinput", with the standard layout. */
export const isSharedKey = (key: string): boolean => key === 'xinput';
const KEY_LENGTH = 200; // same as the telemetry limit for ids

/** A saved controller's model in words, from its key: "Logitech (046d:c262)", or the name. */
export function describeKey(key: string): string {
  const ids = /^([0-9a-f]{4}):([0-9a-f]{4})$/.exec(key);
  if (!ids) return key;
  if (MODELS[key]) return `${MODELS[key]} (${key})`;
  const known = PRODUCTS[key] ?? VENDORS[ids[1]];
  return known ? `${known.name} (${key})` : key;
}

export function describeController(pad: PadInfo): ControllerInfo {
  const { name, vendorId, productId } = parseGamepadId(pad.id);
  const known = vendorId ? (PRODUCTS[`${vendorId}:${productId}`] ?? VENDORS[vendorId]) : undefined;
  const model = vendorId ? MODELS[`${vendorId}:${productId}`] : undefined;
  const cleanName = isSharedKey(name) || GENERIC.test(name.replace(/\s+/g, ' ')) ? (model ?? null) : name.replace(/\s+/g, ' ');
  const fc = FC_PATTERN.exec(name);
  if (fc) {
    const relay = { firmware: FC_FIRMWARE[fc[1].toLowerCase()], board: fc[2].trim() };
    return { name: null, vendorId, productId, vendor: known?.name, type: 'radio', relay };
  }
  const type = (cleanName ? KEYWORDS.find(([re]) => re.test(cleanName))?.[1] : undefined)
    ?? known?.type
    ?? (pad.mapping === 'standard' ? 'gamepad' : null);
  return { name: cleanName, vendorId, productId, vendor: known?.name, type };
}
