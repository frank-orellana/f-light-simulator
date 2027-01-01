import { normalizeViews, type AircraftView, type FlightMode } from './aircraft.ts';
import type { AssistLevel } from './assist.ts';
import { controllerKey } from './controllerInfo.ts';
import {
  AUX_NAMES, CONTROL_NAMES, DEFAULT_STICK_MODE, isCentred, isStickMode, isTwoWay, powerMiddle, remapMode, withMiddle, type Binding, type ControlName, type Mapping, type PowerMiddle, type StickMode,
} from './input.ts';
import { defaultKeyRates, defaultKeys, normalizeKeyRates, normalizeKeys, type KeyBindings, type KeyRates } from './keys.ts';
import { emptyProgress, normalizeProgress, type Progress } from './progress.ts';
import { normalizeSetups, type AircraftSetup } from './setup.ts';
import { readStart, type StartChoice } from './starts.ts';
import { LOOK_MODES, type LookMode } from './look.ts';
import { DEFAULT_SOUND_VOLUME, normalizeVolume } from './sound.ts';
import { DEFAULT_WIND, WIND_SETTINGS, type WindSetting } from './wind.ts';
import {
  defaultGraphics, defaultOsd, normalizeGraphics, normalizeOsd, type GraphicsSettings, type OsdSettings,
} from './settings.ts';

/** The VR remotes' power: on the trigger, or on the stick, which springs back, and then what it does once let go. */
export const VR_POWERS = ['trigger', 'half', 'off', 'stays'] as const satisfies readonly ('trigger' | PowerMiddle)[];
export type VrPower = 'trigger' | PowerMiddle;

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

function normalizeLayouts(raw: unknown): Layouts | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const input = raw as Record<string, unknown>;
  const layouts: Layouts = {};
  let count = 0;
  for (const form of ['phone', 'tablet', 'desktop', 'xr'] as const) {
    const value = input[form];
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const entry = value as { touch?: unknown; osd?: unknown };
      layouts[form] = { touch: entry.touch === 'off' ? 'off' : 'on', osd: normalizeOsd(entry.osd) };
      count++;
    }
  }
  return count > 0 ? layouts : undefined;
}

const KNOWN_FLIGHT_MODES = ['freeflight', 'training', 'race', 'mission'] as const;
const KNOWN_ASSIST_LEVELS = ['easy', 'trainer', 'sport', 'acro'] as const;

function normalizeFlight(raw: unknown): Profile['flight'] {
  const base = defaultProfile().flight;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const f = raw as Record<string, unknown>;
  const out: Profile['flight'] = {
    aircraft: typeof f.aircraft === 'string' && f.aircraft.trim() ? f.aircraft.trim() : base.aircraft,
    mode: KNOWN_FLIGHT_MODES.includes(f.mode as FlightMode) ? f.mode as FlightMode : base.mode,
  };
  if (typeof f.map === 'string' && f.map.trim()) out.map = f.map.trim();
  else if (base.map !== undefined) out.map = base.map;
  if (KNOWN_ASSIST_LEVELS.includes(f.assist as AssistLevel)) out.assist = f.assist as AssistLevel;
  if (typeof f.tutorial === 'string' && f.tutorial.trim()) out.tutorial = f.tutorial.trim();
  if (typeof f.track === 'string' && f.track.trim()) out.track = f.track.trim();
  if (Number.isInteger(f.level) && (f.level as number) > 0) out.level = f.level as number;
  const start = readStart(f.start);
  if (start) out.start = start;
  return out;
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
  // track: race/tracks.ts, and level: which of a mission's levels, from 1; start: starts.ts.
  flight: { aircraft: string; mode: FlightMode; map?: string; assist?: AssistLevel; tutorial?: string; track?: string; level?: number; start?: StartChoice };
  setups: Record<string, AircraftSetup>; // per aircraft id: see setup.ts
  views: Record<string, AircraftView>; // per aircraft id: the last view chosen, which its flights start in
  progress: Progress; // completed lessons and unlocked achievements: see progress.ts
  telemetry: boolean; // anonymous usage data; the player can turn it off
  graphics: GraphicsSettings;
  osd: OsdSettings;
  keys: KeyBindings;
  keyRates: KeyRates; // how far a key press moves each control, and how fast power keys move
  stickMode: StickMode; // the pilot's mode: every controller and the touch sticks follow it
  restartInPlace: boolean; // after a crash: see FlightSession.restartInPlace
  showWelcome: boolean; // the welcome message at start, till the player turns it off
  vrGuideSeen: boolean; // the remotes' guide shown the first time in VR, then from the pause menu
  skipControlsIntro: boolean; // lessons leave out meeting the controls (LessonStep.intro)
  lessonStickHelp: boolean; // lessons show which way to move the sticks while steering (the rings): on until turned off
  realBattery: boolean; // the pack runs down as it flies (createFlightModel); off: unlimited flight time
  /** Free flight starts cold: engine off, parking brake on, the checklist open; an airplane also brakes by hand. */
  coldStart: boolean;
  vrPower: VrPower; // VR remotes: power on the trigger, or on the stick (xrRead.ts)
  vibration: boolean; // gamepads and VR remotes that can, vibrate at gates, crashes and lesson steps (haptics.ts); on by default
  mouseFlight: boolean; // the pointer's place on the screen rolls and pitches (mouse.ts); off by default
  lookMode: LookMode; // how the look controls move the view (look.ts): it goes back, stays, or quick views
  soundVolume: number; // 0 (off) to 1: see sound.ts
  raceGuide: RaceGuide; // the neon line through a race's gates: as the track sets it, or the player's
  raceGhost: boolean; // fly against the ghost of the personal best lap
  wind: WindSetting; // the wind in free flight (wind.ts, FlightSession.wind): off by default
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
  views: {},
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
  coldStart: false,
  skipControlsIntro: false,
  lessonStickHelp: true,
  vrGuideSeen: false,
  vrPower: 'trigger',
  vibration: true,
  mouseFlight: false,
  lookMode: 'back',
  soundVolume: DEFAULT_SOUND_VOLUME,
  raceGuide: 'track',
  raceGhost: true,
  wind: DEFAULT_WIND,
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
function byModel(controllers: unknown): Record<string, ControllerProfile> {
  if (!controllers || typeof controllers !== 'object' || Array.isArray(controllers)) return {};
  const out: Record<string, ControllerProfile> = {};
  for (const [id, c] of Object.entries(controllers as Record<string, unknown>)) {
    if (!c || typeof c !== 'object' || Array.isArray(c)) continue;
    const key = calibrationModel(id) === id ? controllerKey(id) : id;
    out[key] = withValidParts(c as ControllerProfile);
  }
  return out;
}
/**
 * Drops what a saved controller holds that isn't what it should be: a mode (it then reads as Mode 2), a type, a name, and each
 * binding that a controller file would be refused for. One such binding gave a control that is no number, or stopped the game
 * each frame as it was read; without it the control is not set up, and the rest of the controller flies.
 */
function withValidParts(saved: ControllerProfile): ControllerProfile {
  const c = { ...saved }, { mapping } = c;
  if (!isStickMode(c.mode)) delete c.mode;
  if (!CONTROLLER_TYPES.includes(c.type)) delete (c as Partial<ControllerProfile>).type;
  for (const key of ['name', 'product'] as const) if (typeof c[key] !== 'string') delete c[key];
  if (!Array.isArray(c.none)) delete c.none;
  if (!readMadeOn(c.madeOn)) delete c.madeOn;
  if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping)) delete c.mapping;
  else c.mapping = Object.fromEntries(Object.entries(mapping).filter(([, b]) => isBinding(b)));
  return c;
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
  if (!c?.mapping) return undefined;
  return asFlown(usesStickMode(c.type) ? remapMode(c.mapping, c.mode ?? DEFAULT_STICK_MODE, mode) : c.mapping, c.type);
}

/** Power on a stick that springs back to its middle: what that middle means can be picked. Not on a
 *  radio's stick or a lever, which stay where they are put, a trigger or buttons. */
export const powerSpringsBack = (b: Binding | undefined, type: ControllerType): boolean =>
  type === 'gamepad' && !!b && !isTwoWay(b) && isCentred(b);

/** A mapping as it is read, for this type of controller: power on a stick that springs back knows it
 *  (Binding.springs), and a middle picked for one means nothing on another input (the type was changed). */
export function asFlown(m: Mapping, type: ControllerType): Mapping {
  const b = m.throttle;
  if (!b) return m;
  if (powerSpringsBack(b, type)) return { ...m, throttle: { ...b, springs: true } };
  return powerMiddle(b) === 'half' ? m : { ...m, throttle: withMiddle(b, 'half') };
}

/** Dead zone a new calibration starts with, by type: gamepad sticks rarely rest exactly at
 *  centre (docs/CONTROLLERS.md, Conditioning). Radios and the rest start with none. */
export const DEAD_ZONE_GUESS: Partial<Record<ControllerType, number>> = { gamepad: 0.08 };

/** A new calibration with its type's dead zone on roll, pitch and yaw, and on power on
 *  a stick that springs back, unless already set (and not on hats, which are on or off). */
export function withDeadZones(m: Mapping, type: ControllerType): Mapping {
  const dead = DEAD_ZONE_GUESS[type];
  if (!dead) return m;
  const out = { ...m };
  for (const name of ['roll', 'pitch', 'yaw'] as const) {
    const b = out[name];
    if (b && !b.hat && b.dead === undefined) out[name] = { ...b, dead };
  }
  if (m.throttle && powerSpringsBack(m.throttle, type) && m.throttle.dead === undefined) out.throttle = { ...m.throttle, dead };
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
    && (v.fromRest === undefined || typeof v.fromRest === 'boolean') && (v.stays === undefined || typeof v.stays === 'boolean')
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
    const none = CONTROL_NAMES.filter((n) => (v.none as unknown[]).includes(n));
    if (none.length) out.none = none;
  }
  if (v.mapping !== undefined) {
    const m = v.mapping;
    // Stick controls may be missing (keys or touch cover them); any given must be valid.
    if (!m || !CONTROL_NAMES.every((n) => m[n] === undefined || isBinding(m[n]))) return undefined;
    out.mapping = Object.fromEntries([...CONTROL_NAMES, ...AUX_NAMES]
      .filter((n) => isBinding(m[n])).map((n) => [n, { ...(m[n] as Binding) }]));
  }
  return out;
}

/** What each realism preset sets (DECISIONS.md, Flight). */
export const REALISM_PRESETS = {
  relaxed: { wind: 'off', realBattery: false, coldStart: false },
  realistic: { wind: 'gusty', realBattery: true, coldStart: true },
} as const satisfies Record<string, Pick<Profile, 'wind' | 'realBattery' | 'coldStart'>>;
export type RealismPreset = keyof typeof REALISM_PRESETS;

export function selectRealism(profile: Profile, preset: RealismPreset) {
  Object.assign(profile, REALISM_PRESETS[preset]);
}

/** The preset the settings are, or 'custom' when they are neither's. */
export function realismOf(profile: Profile): RealismPreset | 'custom' {
  const presets = Object.keys(REALISM_PRESETS) as RealismPreset[];
  return presets.find((preset) => Object.entries(REALISM_PRESETS[preset])
    .every(([key, value]) => profile[key as keyof typeof REALISM_PRESETS[RealismPreset]] === value)) ?? 'custom';
}

/** How profiles are written now. */
const PROFILE_VERSION = 2;
/** Written by a newer game than this one, as after going back to an older build: what this one does not know is lost when it saves. */
export const isNewer = (saved: unknown) => (saved as { version?: unknown } | null)?.version as number > PROFILE_VERSION;

/**
 * Brings a stored profile up to date. Each part is read by itself, whatever its version says: one that is broken, or not
 * known here, is the default's, and the rest stays. What is no profile at all gives the default.
 */
export function migrateProfile(saved: unknown): Profile {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return defaultProfile();
  const p = saved as { version?: unknown; mappings?: unknown };
  if (p.version !== 1) {
    // lookStays (one day on 2026-12-15) became lookMode 'stay'.
    const s = p as Partial<Record<keyof Profile | 'lookStays' | 'touchStickMode', unknown>>;
    const layoutsByForm = normalizeLayouts(s.layoutsByForm);
    const updatedAt = typeof s.updatedAt === 'number' && Number.isFinite(s.updatedAt) && s.updatedAt >= 0
      ? Math.min(Number.MAX_SAFE_INTEGER, Math.floor(s.updatedAt))
      : 0;
    const language = typeof s.language === 'string' && s.language.trim() ? s.language.trim().slice(0, 16) : null;
    return {
      version: 2,
      updatedAt,
      language,
      ...(layoutsByForm ? { layoutsByForm } : {}),
      touch: s.touch === 'off' ? 'off' : 'on', // 'auto' before 0.3: now always shown
      controllers: byModel(s.controllers),
      flight: normalizeFlight(s.flight),
      setups: normalizeSetups(s.setups),
      views: normalizeViews(s.views),
      progress: normalizeProgress(s.progress),
      telemetry: s.telemetry !== false,
      graphics: normalizeGraphics(s.graphics),
      osd: normalizeOsd(s.osd),
      keys: normalizeKeys(s.keys),
      keyRates: normalizeKeyRates(s.keyRates),
      stickMode: pilotMode(s as Partial<Profile> & { touchStickMode?: unknown }),
      restartInPlace: s.restartInPlace === true,
      showWelcome: s.showWelcome !== false,
      realBattery: s.realBattery === true,
      coldStart: s.coldStart === true,
      skipControlsIntro: s.skipControlsIntro === true,
      lessonStickHelp: s.lessonStickHelp !== false,
      vrGuideSeen: s.vrGuideSeen === true,
      vrPower: VR_POWERS.includes(s.vrPower as VrPower) ? s.vrPower as VrPower : 'trigger',
      vibration: s.vibration !== false,
      mouseFlight: s.mouseFlight === true,
      lookMode: LOOK_MODES.includes(s.lookMode as LookMode) ? s.lookMode as LookMode : s.lookStays === true ? 'stay' : 'back',
      soundVolume: normalizeVolume(s.soundVolume),
      raceGuide: RACE_GUIDES.includes(s.raceGuide as RaceGuide) ? s.raceGuide as RaceGuide : 'track',
      raceGhost: s.raceGhost !== false,
      wind: WIND_SETTINGS.includes(s.wind as WindSetting) ? s.wind as WindSetting : DEFAULT_WIND,
    };
  }
  const { mappings, ...rest } = p as Record<string, unknown>;
  const controllers: Record<string, ControllerProfile> = {};
  if (mappings && typeof mappings === 'object' && !Array.isArray(mappings)) {
    for (const [id, mapping] of Object.entries(mappings as Record<string, unknown>)) {
      if (mapping && typeof mapping === 'object' && !Array.isArray(mapping)) {
        controllers[id] = { type: 'radio', mapping: mapping };
      }
    }
  }
  return migrateProfile({ ...rest, version: 2, controllers });
}

/**
 * The settings of a profile that reading it back would lose or change, as paths ("graphics.fov"):
 * a new one that migrateProfile was not told about, or a value it does not accept.
 */
export function lostInSaving(profile: Profile): string[] {
  const lost: string[] = [];
  const compare = (was: unknown, is: unknown, path: string) => {
    if (was && is && typeof was === 'object' && typeof is === 'object' && !Array.isArray(was)) {
      for (const [k, v] of Object.entries(was)) compare(v, (is as Record<string, unknown>)[k], path ? `${path}.${k}` : k);
    } else if (JSON.stringify(was) !== JSON.stringify(is)) lost.push(path);
  };
  const saved = JSON.parse(JSON.stringify(profile)) as Profile;
  compare(saved, migrateProfile(saved), '');
  return lost;
}

/** What the player made: of these, what is not read back was broken. Elsewhere it may be a setting from another version. */
const MADE = /^(controllers|setups|views|progress|layoutsByForm)(\.|$)/;
/**
 * What of a stored profile could not be read, as paths ("controllers.cal/….mapping.roll"). Not a setting this version does not
 * have, or one that is missing: those come and go with the versions.
 */
export function damagedIn(saved: unknown): string[] {
  const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  if (!isObject(saved)) return [''];
  const damaged: string[] = [];
  const compare = (was: Record<string, unknown>, is: Record<string, unknown>, path: string) => {
    for (const [name, value] of Object.entries(was)) {
      const at = path ? `${path}.${name}` : name;
      if (!Object.hasOwn(is, name)) {
        const keyedAnew = path === 'controllers' && calibrationModel(name) === name; // byModel
        if (MADE.test(at) && !keyedAnew) damaged.push(at);
      } else if (isObject(value) && isObject(is[name])) compare(value, is[name], at);
      else if (JSON.stringify(value) !== JSON.stringify(is[name])) damaged.push(at);
    }
  };
  const { version: _, ...parts } = saved;
  compare(parts, migrateProfile(saved) as unknown as Record<string, unknown>, '');
  return damaged;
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
