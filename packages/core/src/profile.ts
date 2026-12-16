import type { FlightMode } from './aircraft.ts';
import type { AssistLevel } from './assist.ts';
import { controllerKey } from './controllerInfo.ts';
import {
  AUX_NAMES, CONTROL_NAMES, DEFAULT_STICK_MODE, isStickMode, remapMode, type Binding, type ControlName, type Mapping, type StickMode,
} from './input.ts';
import { defaultKeyRates, defaultKeys, normalizeKeyRates, normalizeKeys, type KeyBindings, type KeyRates } from './keys.ts';
import { emptyProgress, normalizeProgress, type Progress } from './progress.ts';
import { normalizeSetups, type AircraftSetup } from './setup.ts';
import { LOOK_MODES, type LookMode } from './look.ts';
import { DEFAULT_SOUND_VOLUME, normalizeVolume } from './sound.ts';
import {
  defaultGraphics, defaultOsd, normalizeGraphics, normalizeOsd, type GraphicsSettings, type OsdSettings,
} from './settings.ts';

/** The on-screen sticks: shown while flying, and touchable unless a controller is in use. */
export type TouchMode = 'on' | 'off';

/** Kinds of controller a calibration can be made for: the type picks the wording and suggestions (docs/CONTROLLERS.md). */
export type ControllerType = 'radio' | 'gamepad' | 'flightstick' | 'yoke' | 'wheel';
export const CONTROLLER_TYPES: ControllerType[] = ['radio', 'gamepad', 'flightstick', 'yoke', 'wheel'];
/** Two sticks (a radio, a gamepad) follow the pilot's stick mode. A flight stick, yoke or wheel
 *  keeps its axes whatever the mode: its stick is pitch and roll, its lever the throttle. */
export const usesStickMode = (type: ControllerType | undefined) => !type || type === 'radio' || type === 'gamepad';

/** A saved calibration for one controller model. */
export interface ControllerProfile {
  type: ControllerType;
  name?: string; // set by the player; a default is shown when missing
  product?: string; // the name the controller gave itself, to list it while unplugged
  mapping?: Mapping; // missing until calibrated
  mode?: StickMode; // the pilot's mode when it was calibrated; missing means Mode 2
  /** Stick controls this controller does not have ("My controller has no …"): keys or touch
   *  cover them, and the setup stops counting them as not set. */
  none?: ControlName[];
  /** Where the setup was last saved; exported with it (see MadeOn). */
  madeOn?: MadeOn;
}

/**
 * Where a setup was made, so a later guess can match a setup to its controller
 * (docs/CONTROLLERS.md, Gaps 8). The browser does not say how a controller is connected,
 * but what it reports (id, mapping, axis and button counts) differs between USB and
 * Bluetooth, so that is kept as reported.
 */
export interface MadeOn {
  /** Coarse browser and OS, e.g. "Edge 143 Windows"; never the full user agent. */
  system: string;
  /** The controller as the browser reported it. */
  pad?: { id: string; mapping: string; axes: number; buttons: number };
}

export type FormFactor = 'phone' | 'tablet' | 'desktop' | 'xr';
type Layout = Pick<Profile, 'touch' | 'osd'>;
type Layouts = Partial<Record<FormFactor, Layout>>;

function normalizeLayouts(raw: Layouts): Layouts {
  const layouts: Layouts = {};
  for (const form of ['phone', 'tablet', 'desktop', 'xr'] as const) {
    const value = raw[form];
    if (value) layouts[form] = { touch: value.touch === 'off' ? 'off' : 'on', osd: normalizeOsd(value.osd) };
  }
  return layouts;
}

/** Local play state. Cloud profiles omit device settings and group layouts by form factor. */
export interface Profile {
  version: 2;
  updatedAt: number;
  language: string | null; // null = follow the browser
  layoutsByForm?: Layouts;
  touch: TouchMode;
  controllers: Record<string, ControllerProfile>; // scoped calibration keys, or a legacy model key
  // The last choice on the start screen; map: see maps.ts; assist: assist.ts; tutorial: tutorials.ts;
  // track: race/tracks.ts.
  flight: { aircraft: string; mode: FlightMode; map?: string; assist?: AssistLevel; tutorial?: string; track?: string; realistic?: boolean };
  setups: Record<string, AircraftSetup>; // per aircraft id: see setup.ts
  progress: Progress; // completed lessons and unlocked achievements: see progress.ts
  telemetry: boolean; // anonymous usage data; the player can turn it off
  graphics: GraphicsSettings;
  osd: OsdSettings;
  keys: KeyBindings;
  keyRates: KeyRates; // how far a key press moves each control, and how fast power keys move
  stickMode: StickMode; // the pilot's mode: every controller and the touch sticks follow it
  restartInPlace: boolean; // after a crash: see FlightSession.restartInPlace
  showWelcome: boolean; // the welcome message at start, till the player turns it off
  realBattery: boolean; // the pack runs down as it flies (createFlightModel); off: unlimited flight time
  mouseFlight: boolean; // the pointer's place on the screen rolls and pitches (mouse.ts); off by default
  lookMode: LookMode; // how the look controls move the view (look.ts): it goes back, stays, or quick views
  soundVolume: number; // 0 (off) to 1: see sound.ts
  raceGuide: RaceGuide; // the neon line through a race's gates: as the track sets it, or the player's
  raceGhost: boolean; // fly against the ghost of the personal best lap
}

/** The race guide setting: the track's own, or one for every track. */
export const RACE_GUIDES = ['track', 'full', 'ahead', 'off'] as const;
export type RaceGuide = typeof RACE_GUIDES[number];

/** Async on purpose: an account-sync store can replace the local one later. */
export interface ProfileStore {
  load(): Promise<Profile>;
  save(profile: Profile): Promise<void>;
}

export const defaultProfile = (): Profile => ({
  version: 2, updatedAt: 0, language: null, touch: 'on', controllers: {},
  flight: { aircraft: 'cadet', mode: 'freeflight', map: 'marshfield' },
  setups: {},
  progress: emptyProgress(),
  telemetry: true,
  graphics: defaultGraphics(),
  osd: defaultOsd(),
  keys: defaultKeys(),
  keyRates: defaultKeyRates(),
  stickMode: DEFAULT_STICK_MODE,
  restartInPlace: false,
  showWelcome: true,
  realBattery: false,
  mouseFlight: false,
  lookMode: 'back',
  soundVolume: DEFAULT_SOUND_VOLUME,
  raceGuide: 'track',
  raceGhost: true,
});

/** Gamepad has no transport property. Keep distinct reported layouts separate even
 * when the browser omits the connection name or normalizes it to the same model. */
export function calibrationKey(model: string, platform: string, id: string, mapping: string, axes: number, buttons: number) {
  const transport = /bluetooth|\bbt\b/i.test(id) ? 'bluetooth' : /usb/i.test(id) ? 'usb' : 'unknown';
  return 'cal/' + platform + '/' + transport + '/' + (mapping || 'raw') + '-' + axes + '-' + buttons + '/' + model;
}

export function calibrationModel(key: string) {
  return key.replace(/^cal\/[^/]+\/[^/]+\/[^/]+\//, '');
}

/** Re-key raw Gamepad IDs from before 0.3 without collapsing scoped calibrations. */
const byModel = (controllers: Record<string, ControllerProfile>) =>
  Object.fromEntries(Object.entries(controllers).map(([id, c]) => [calibrationModel(id) === id ? controllerKey(id) : id, withValidMode(c)]));
/** Drops a stored mode that isn't one (it then reads as Mode 2). */
function withValidMode({ mode, ...c }: ControllerProfile): ControllerProfile {
  return isStickMode(mode) ? { ...c, mode } : c;
}

/** The pilot's mode; 0.3 development builds saved it as touchStickMode. */
function pilotMode(saved: Partial<Profile> & { touchStickMode?: unknown }): StickMode {
  const mode = saved.stickMode ?? saved.touchStickMode;
  return isStickMode(mode) ? mode : DEFAULT_STICK_MODE;
}

/**
 * A controller's mapping as flown in the pilot's mode. It is saved in the mode it was
 * calibrated in; when the pilot changes mode, the controls move between the physical
 * sticks (see remapMode) and the saved calibration is left as it was. Only for two sticks
 * (usesStickMode): a flight stick, yoke or wheel is flown as saved.
 */
export function mappingInMode(c: ControllerProfile | undefined, mode: StickMode): Mapping | undefined {
  if (!c?.mapping || !usesStickMode(c.type)) return c?.mapping;
  return remapMode(c.mapping, c.mode ?? DEFAULT_STICK_MODE, mode);
}

/** Dead zone a new calibration starts with, by type: gamepad sticks rarely rest exactly at
 *  centre (docs/CONTROLLERS.md, Conditioning). Radios and the rest start with none. */
export const DEAD_ZONE_GUESS: Partial<Record<ControllerType, number>> = { gamepad: 0.08 };

/** A new calibration with its type's dead zone on roll, pitch and yaw, and on power that is
 *  off at rest, unless already set (and not on hats, which are on or off). */
export function withDeadZones(m: Mapping, type: ControllerType): Mapping {
  const dead = DEAD_ZONE_GUESS[type];
  if (!dead) return m;
  const out = { ...m };
  for (const name of ['roll', 'pitch', 'yaw'] as const) {
    const b = out[name];
    if (b && !b.hat && b.dead === undefined) out[name] = { ...b, dead };
  }
  if (m.throttle?.fromRest && m.throttle.dead === undefined) out.throttle = { ...m.throttle, dead };
  return out;
}

/**
 * Controller files: a saved controller exported to move it to another device, keep it, or
 * send it in as a built-in default. JSON, named "<name>.controller.json" so it is told apart
 * from other JSON and still opens in any editor.
 */
export const CONTROLLER_FILE_END = '.controller.json';
const CONTROLLER_FORMAT = 'f-light-controller';

/** A controller as a file's text; model: the controller model it was made with. */
export const controllerToFile = (model: string, c: ControllerProfile) =>
  JSON.stringify({ format: CONTROLLER_FORMAT, version: 1, model, ...c }, null, 2);

/** A controller read from a file, with the model it was made with when the file says. */
export interface ImportedController { model?: string; controller: ControllerProfile }

/** Our own files; also the bare JSON of earlier builds (no format field). */
function readOwnFile(text: string): ImportedController | undefined {
  let v: { format?: unknown; model?: unknown } | null;
  try { v = JSON.parse(text); } catch { return undefined; }
  if (!v || typeof v !== 'object' || (v.format !== undefined && v.format !== CONTROLLER_FORMAT)) return undefined;
  const controller = controllerFromText(text);
  if (!controller) return undefined;
  return typeof v.model === 'string' && v.model ? { model: v.model, controller } : { controller };
}

/**
 * Readers of controller files, tried in order. Other formats (SDL game controller mappings,
 * Betaflight, Steam Input's VDF) can be added here, each turning its file into a controller.
 */
const CONTROLLER_READERS: ((text: string, fileName: string) => ImportedController | undefined)[] = [readOwnFile];

/** A controller file of any known format; undefined if none can read it. */
export function readControllerFile(text: string, fileName: string): ImportedController | undefined {
  for (const read of CONTROLLER_READERS) {
    const imported = read(text, fileName);
    if (imported) return imported;
  }
  return undefined;
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** A short list of whole numbers from 0 up to below max (channels, switch positions). */
const isIndexList = (v: unknown, max: number) => Array.isArray(v) && v.length > 0 && v.length <= 8
  && v.every((n) => Number.isInteger(n) && n >= 0 && n < max);
const isBinding = (b: unknown): b is Binding => {
  const v = b as Partial<Binding> | null;
  return !!v && Number.isInteger(v.channel) && v.channel! >= 0 && isNumber(v.rest) && isNumber(v.min)
    && isNumber(v.max) && v.min <= v.max && (v.sign === 1 || v.sign === -1)
    && (v.opposite === undefined || (isBinding(v.opposite) && v.opposite.opposite === undefined))
    && (v.hat === undefined || v.hat === 'x' || v.hat === 'y') && (v.step === undefined || typeof v.step === 'boolean')
    && (v.easy === undefined || typeof v.easy === 'boolean')
    && (v.fromRest === undefined || typeof v.fromRest === 'boolean')
    && (v.dead === undefined || (isNumber(v.dead) && v.dead >= 0 && v.dead <= 0.5))
    && (v.each === undefined || isIndexList(v.each, 256)) && (v.positions === undefined || isIndexList(v.positions, 8))
    && (v.none === undefined || (v.each !== undefined && Number.isInteger(v.none) && v.none >= 0 && v.none <= v.each.length));
};

const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= max;
const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 256;
/** A saved or imported madeOn, checked and cut to what we write; undefined if unusable. */
function readMadeOn(v: unknown): MadeOn | undefined {
  const m = v as { system?: unknown; pad?: { id?: unknown; mapping?: unknown; axes?: unknown; buttons?: unknown } } | null;
  if (!m || typeof m !== 'object' || !isText(m.system, 60)) return undefined;
  const out: MadeOn = { system: m.system.trim() };
  const p = m.pad;
  if (p && typeof p === 'object' && isText(p.id, 200) && typeof p.mapping === 'string' && p.mapping.length <= 20
    && isCount(p.axes) && isCount(p.buttons)) {
    out.pad = { id: p.id, mapping: p.mapping, axes: p.axes, buttons: p.buttons };
  }
  return out;
}

/** A controller from JSON, checked; undefined unless it is a whole, valid controller. */
export function controllerFromText(text: string): ControllerProfile | undefined {
  let v: (Partial<ControllerProfile> & { mapping?: Record<string, unknown> }) | null;
  try { v = JSON.parse(text); } catch { return undefined; }
  if (!v || typeof v !== 'object' || !CONTROLLER_TYPES.includes(v.type!)) return undefined;
  const out: ControllerProfile = { type: v.type! };
  if (typeof v.name === 'string' && v.name.trim()) out.name = v.name.trim().slice(0, 40);
  if (typeof v.product === 'string' && v.product.trim()) out.product = v.product.trim().slice(0, 100);
  if (isStickMode(v.mode)) out.mode = v.mode;
  const madeOn = readMadeOn(v.madeOn);
  if (madeOn) out.madeOn = madeOn;
  if (Array.isArray(v.none)) {
    const none = CONTROL_NAMES.filter((n) => (v!.none as unknown[]).includes(n));
    if (none.length) out.none = none;
  }
  if (v.mapping !== undefined) {
    const m = v.mapping;
    // Stick controls may be missing (keys or touch cover them); any given must be valid.
    if (!m || !CONTROL_NAMES.every((n) => m[n] === undefined || isBinding(m[n]))) return undefined;
    out.mapping = Object.fromEntries([...CONTROL_NAMES, ...AUX_NAMES]
      .filter((n) => isBinding(m[n])).map((n) => [n, { ...(m[n] as Binding) }])) as Mapping;
  }
  return out;
}

/** Changing presets sets a default once. Re-selecting it preserves the flight-time override. */
export function selectRealism(profile: Profile, realistic: boolean) {
  if ((profile.flight.realistic === true) !== realistic) profile.realBattery = realistic;
  profile.flight.realistic = realistic;
}

/** Brings a stored profile of any known version up to date; anything else gives the default. */
export function migrateProfile(saved: unknown): Profile {
  const p = saved as { version?: number; mappings?: Record<string, Mapping> } | null;
  if (p?.version === 2) {
    // lookStays (one day on 2026-12-15) became lookMode 'stay'.
    const { lookStays, ...saved } = p as Partial<Profile> & { lookStays?: unknown };
    return {
      ...defaultProfile(), ...saved, layoutsByForm: saved.layoutsByForm ? normalizeLayouts(saved.layoutsByForm) : undefined, graphics: normalizeGraphics(saved.graphics), osd: normalizeOsd(saved.osd),
      keys: normalizeKeys(saved.keys), keyRates: normalizeKeyRates(saved.keyRates), controllers: byModel(saved.controllers ?? {}),
      setups: normalizeSetups(saved.setups),
      progress: normalizeProgress(saved.progress),
      stickMode: pilotMode(saved),
      restartInPlace: saved.restartInPlace === true,
      showWelcome: saved.showWelcome !== false,
      realBattery: saved.realBattery === true,
      mouseFlight: saved.mouseFlight === true,
      lookMode: LOOK_MODES.includes(saved.lookMode as LookMode) ? saved.lookMode as LookMode : lookStays === true ? 'stay' : 'back',
      soundVolume: normalizeVolume(saved.soundVolume),
      raceGuide: RACE_GUIDES.includes(saved.raceGuide as RaceGuide) ? saved.raceGuide as RaceGuide : 'track',
      raceGhost: saved.raceGhost !== false,
      touch: saved.touch === 'off' ? 'off' : 'on', // 'auto' before 0.3: now always shown
    };
  }
  if (p?.version === 1) {
    const { mappings = {}, ...rest } = p;
    const controllers = byModel(Object.fromEntries(Object.entries(mappings)
      .map(([id, mapping]) => [id, { type: 'radio' as const, mapping }])));
    return { ...defaultProfile(), ...rest, version: 2, controllers };
  }
  return defaultProfile();
}

export type CloudProfile = Omit<Profile, 'graphics' | 'flight' | 'touch' | 'osd'> & Partial<Layout>;

/** Keep legacy layouts readable until a client can assign them to a form factor. */
export function cloudProfile(profile: Profile, form?: FormFactor): CloudProfile {
  const { graphics, flight, touch, osd, layoutsByForm, ...shared } = profile;
  if (!form && !layoutsByForm) return { ...shared, touch, osd };
  return { ...shared, layoutsByForm: form ? { ...layoutsByForm, [form]: { touch, osd } } : layoutsByForm };
}

export function profileForDevice(raw: unknown, form: FormFactor, local: Profile): Profile {
  const remote = migrateProfile(raw);
  const layout = remote.layoutsByForm ? remote.layoutsByForm[form] ?? local : remote;
  return { ...remote, touch: layout.touch, osd: layout.osd, graphics: local.graphics, flight: local.flight };
}

export function guestProfile(local: Profile): Profile {
  return { ...defaultProfile(), graphics: local.graphics, flight: local.flight, telemetry: local.telemetry };
}
