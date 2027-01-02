// Wire format for usage reports (a random number per device, never linked to an account), shared by the web client and the server.
import { isRuntime, type Runtime } from './runtime.ts';
import { FLIGHT_MODES, type FlightMode } from './aircraft.ts';
import { isAssistLevel, type AssistLevel } from './assist.ts';
import { isInputName, isStickMode, type InputName, type Mapping, type StickMode } from './input.ts';
import { CONTROLLER_TYPES, type ControllerType } from './profile.ts';
import { RACE_FORMATS, type RaceFormat } from './race/track.ts';
import {
  GRAPHICS_PRESETS, SCENERY_DETAILS, SHADOW_DETAILS, type GraphicsPreset, type SceneryDetail, type ShadowDetail,
} from './settings.ts';
import { osFromUserAgent } from './controllers/system.ts';
import { DOWNLOAD_COUNTS, DOWNLOAD_KINDS, type DownloadKind, type Downloads, type FileSum } from './downloads.ts';

export const TELEMETRY_VERSION = 1;
export const LIMITS = { events: 50, id: 200, text: 64, version: 48, message: 500, bytes: 32 * 1024 };

/** warning: worked around; error: a feature broke; fatal: the game cannot be played. */
export const ERROR_LEVELS = ['warning', 'error', 'fatal'] as const;
export const MODEL_PLACES = ['preview', 'flight'] as const;
export type ModelPlace = typeof MODEL_PLACES[number];
export const MODEL_PLACEHOLDERS = ['low', 'shapes'] as const;
export type ModelPlaceholder = typeof MODEL_PLACEHOLDERS[number];
export type ErrorLevel = typeof ERROR_LEVELS[number];

/**
 * The cost of a frame in one camera view, averaged over the frames in it: cpu, the script's
 * work (simulation and handing the frame to the GPU) in ms; gpu, the GPU's ms where the
 * browser can measure it; draws, draw calls; triangles, thousands in the main view.
 */
export interface ViewCost { seconds: number; fps: number; cpu: number; draws: number; triangles: number; gpu?: number }
export const MAX_VIEWS = 8;

/**
 * Which raw channel drives each control, and which way: what a guess for another player with
 * the same controller, browser and system would need. Ranges are per unit, so not sent; the
 * rest position, to a tenth, tells how the browser reports it (a trigger resting at -1 or 0).
 * hat: a d-pad reported as one axis, and which of its axes; opposite: the input for the other
 * way of a control split over two (buttons, pedals); step: a button stepping a switch.
 */
export interface LayoutEntry {
  channel: number; sign: 1 | -1; rest?: number; hat?: 'x' | 'y'; step?: true;
  each?: number[]; none?: number; positions?: number[];
  opposite?: { channel: number; sign: 1 | -1; rest?: number };
}
export type Layout = Partial<Record<InputName, LayoutEntry>>;

export type TelemetryEvent =
  | {
    type: 'controller_seen'; at: number; key: string; id: string;
    vendorId?: string; productId?: string; detectedType: ControllerType | null; relay?: string;
  }
  | {
    // Without the name the player gave it: no report carries what a player typed. id names the device.
    type: 'controller_saved'; at: number; key: string;
    controllerType: ControllerType; layout?: Layout;
    stickMode?: StickMode; // the mode the layout was calibrated in
    // The same controller can read differently by system, browser and connection (a cable
    // or Bluetooth often shows as another product id or name): id is the browser's own name
    // for it, browser a summary like "Chrome 140 Windows" (never the user agent), standard
    // whether the browser laid it out as its standard gamepad, axes and buttons the counts.
    id?: string; browser?: string; standard?: boolean; axes?: number; buttons?: number;
  }
  | {
    type: 'session_start'; at: number;
    aircraft: string; mode: FlightMode; locale: string; touch: boolean;
    /** The assist level, for aircraft that fly them. */
    assist?: AssistLevel;
  }
  | {
    // A race begins (Fly, or Race again): the track, what flies it, and its format.
    type: 'race_start'; at: number; track: string; aircraft: string; assist?: AssistLevel; format: RaceFormat;
  }
  | {
    // A race ends: finished, or left or restarted before the end (finished false). laps:
    // laps completed; seconds: the race's time when finished (penalties in); bestLap: its
    // best lap; missed: gates missed; crashes: crashes (each put back on the course).
    type: 'race_finish'; at: number; track: string; aircraft: string; assist?: AssistLevel; format: RaceFormat;
    finished: boolean; laps: number; seconds?: number; bestLap?: number; missed: number; crashes: number;
  }
  | {
    // A lesson begins (or is replayed): which one, its track, what flies it, where, and the
    // assist level. xr: flown in immersive VR (always false until WebXR is in).
    type: 'tutorial_start'; at: number; tutorial: string; track: string; aircraft: string; map: string;
    assist?: AssistLevel; xr: boolean;
  }
  | {
    // A lesson ends: all its steps done (completed), or left, replayed or replaced before the
    // end (completed false). stepReached: the step it got to, from 1; attempts: tries, step
    // restarts included; seconds: time flown in the lesson.
    type: 'tutorial_finish'; at: number; tutorial: string; aircraft: string; completed: boolean;
    stepReached: number; attempts: number; seconds: number; xr: boolean;
  }
  | {
    // Frame rate over a flight (pauses excluded; a new report when the graphics change, in and
    // out of VR, and after the page was hidden), measured in 1-second windows:
    // fps.min and fps.max are the slowest and fastest windows. slow: share of frames over
    // 50 ms (stutter). radioScreen: share of the time the radio screen was drawn.
    // width and height: pixels drawn (in VR, both eyes' together). xr: in immersive VR.
    // heat: the hottest it got, only from the Android app: the battery, °C, and near, how near the phone was to
    // slowing itself down (1: it did). downloads: what came in during the flight. Device details are coarse: no user agent.
    type: 'performance'; at: number; seconds: number;
    fps: { avg: number; min: number; max: number }; slow: number;
    preset: GraphicsPreset | 'custom'; autoPreset: boolean; radioScreen: number;
    width: number; height: number; browser?: string; gpu?: string; cores?: number; memory?: number;
    aircraft?: string; map?: string; shadows?: ShadowDetail; scenery?: SceneryDetail; views?: Record<string, ViewCost>;
    page?: number; // seconds since the page loaded: whether it runs the latest code
    xr?: boolean; heat?: { battery?: number; near?: number }; downloads?: Downloads;
  }
  | {
    // What had to come before the player could go on (downloads.ts). menu: from opening the page until the menu shows;
    // first: a browser that had not sent anything yet. map: from Fly until the flight can be flown; its downloads
    // are all since the last such report, so what came behind the menu too; first: this map's first on the page.
    type: 'download'; at: number; until: 'menu' | 'map'; first: boolean; seconds: number; map?: string;
    downloads: Downloads; browser?: string;
  }
  | {
    // How long an aircraft model took to show, ms: download (or bytes fetched before),
    // parse (glTF to meshes) and compile (until every mesh can be drawn: its shaders).
    // where: the setup screen's preview or the flight. first: the model's first fetch on the
    // page. placeholder: what showed meanwhile (its low-detail model, or simple shapes).
    type: 'model_load'; at: number; model: string; where: ModelPlace; first: boolean;
    download: number; parse: number; compile: number; total: number; bytes?: number;
    placeholder?: ModelPlaceholder; browser?: string; gpu?: string;
  }
  | {
    // code is a stable id (e.g. shader_compile); source says where (e.g. the shader name).
    // browser is a summary like "Firefox 146 Android", never the user agent.
    type: 'error'; at: number; level: ErrorLevel; code: string; message: string;
    source?: string; browser?: string; gpu?: string;
  };

export interface TelemetryBatch {
  v: typeof TELEMETRY_VERSION;
  installId: string;
  appVersion: string;
  /** The build that sent it (runtime.ts); absent from clients that predate it. */
  runtime?: Runtime;
  events: TelemetryEvent[];
}

const tenth = (v: number) => Math.round(v * 10) / 10 + 0; // + 0 turns -0 into 0

export function layoutOf(mapping: Mapping): Layout {
  const out: Layout = {};
  for (const [name, b] of Object.entries(mapping)) {
    if (!b || !isInputName(name)) continue;
    out[name] = {
      channel: b.channel, sign: b.sign, rest: tenth(b.rest),
      ...(b.hat && { hat: b.hat }), ...(b.step && { step: true as const }),
      ...(b.each && { each: [...b.each] }), ...(b.none !== undefined && { none: b.none }),
      ...(b.positions && { positions: [...b.positions] }),
      ...(b.opposite && { opposite: { channel: b.opposite.channel, sign: b.opposite.sign, rest: tenth(b.opposite.rest) } }),
    };
  }
  return out;
}

// ---- validation (server side; hand-written so core keeps no dependencies) ----

/** skipped: events of types this code does not know (a newer client), counted by type. */
type Result = { ok: true; batch: TelemetryBatch; skipped: Record<string, number> } | { ok: false; error: string };
type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const optStr = (v: unknown, max: number) => v === undefined || str(v, max);
const hex4 = (v: unknown) => v === undefined || (typeof v === 'string' && /^[0-9a-f]{4}$/.test(v));
const num = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const optNum = (v: unknown, min: number, max: number) => v === undefined || num(v, min, max);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const validInput = (b: unknown): b is Obj => isObj(b)
  && Number.isInteger(b.channel) && (b.channel as number) >= 0 && (b.channel as number) < 256
  && (b.sign === 1 || b.sign === -1) && optNum(b.rest, -2, 2);

const indexList = (v: unknown, max: number) => Array.isArray(v) && v.length > 0 && v.length <= 8
  && v.every((n) => Number.isInteger(n) && n >= 0 && n < max);

function validLayout(v: unknown): boolean {
  if (v === undefined) return true;
  if (!isObj(v)) return false;
  return Object.entries(v).every(([k, b]) => isInputName(k) && validInput(b)
    && (b.hat === undefined || b.hat === 'x' || b.hat === 'y')
    && (b.step === undefined || b.step === true)
    && (b.each === undefined || indexList(b.each, 256)) && (b.positions === undefined || indexList(b.positions, 8))
    && (b.none === undefined || (Array.isArray(b.each) && Number.isInteger(b.none) && (b.none as number) >= 0 && (b.none as number) <= b.each.length))
    && (b.opposite === undefined || validInput(b.opposite)));
}

/** Seconds in one performance report, which covers a whole flight: a day, more than anybody flies. */
const MAX_FLIGHT = 24 * 60 * 60;

function validViews(v: unknown): boolean {
  if (v === undefined) return true;
  if (!isObj(v) || Object.keys(v).length > MAX_VIEWS) return false;
  return Object.entries(v).every(([k, c]) => /^[a-z]{1,16}$/.test(k) && isObj(c)
    && num(c.seconds, 0, MAX_FLIGHT) && num(c.fps, 0, 1000) && num(c.cpu, 0, 10000)
    && num(c.draws, 0, 1e6) && num(c.triangles, 0, 1e6) && optNum(c.gpu, 0, 10000));
}

const validSum = (v: unknown) => isObj(v) && num(v.files, 0, 1e7) && num(v.bytes, 0, 1e12);
const validDownloads = (v: unknown) => isObj(v) && num(v.seconds, 0, 1e7) && isObj(v.kinds)
  && Object.entries(v.kinds).every(([kind, sum]) => DOWNLOAD_KINDS.includes(kind as DownloadKind) && validSum(sum))
  && optNum(v.firstByte, 0, 1e7) && (v.cached === undefined || validSum(v.cached)) && DOWNLOAD_COUNTS.every((c) => optNum(v[c], 0, 1e7));

export function validEvent(e: unknown): e is TelemetryEvent {
  if (!isObj(e) || typeof e.at !== 'number' || !Number.isFinite(e.at)) return false;
  switch (e.type) {
    case 'controller_seen':
      return str(e.key, LIMITS.id) && str(e.id, LIMITS.id) && hex4(e.vendorId) && hex4(e.productId)
        && (e.detectedType === null || CONTROLLER_TYPES.includes(e.detectedType as ControllerType))
        && optStr(e.relay, LIMITS.text);
    case 'controller_saved':
      return str(e.key, LIMITS.id) && CONTROLLER_TYPES.includes(e.controllerType as ControllerType)
        && validLayout(e.layout)
        && (e.stickMode === undefined || isStickMode(e.stickMode))
        && optStr(e.id, LIMITS.id) && optStr(e.browser, LIMITS.text)
        && (e.standard === undefined || typeof e.standard === 'boolean')
        && optNum(e.axes, 0, 256) && optNum(e.buttons, 0, 256);
    case 'session_start':
      return str(e.aircraft, LIMITS.text) && FLIGHT_MODES.includes(e.mode as FlightMode)
        && str(e.locale, LIMITS.text) && typeof e.touch === 'boolean'
        && (e.assist === undefined || isAssistLevel(e.assist));
    case 'race_start':
    case 'race_finish': {
      const common = str(e.track, LIMITS.text) && str(e.aircraft, LIMITS.text)
        && (e.assist === undefined || isAssistLevel(e.assist)) && RACE_FORMATS.includes(e.format as RaceFormat);
      if (e.type === 'race_start') return common;
      return common && typeof e.finished === 'boolean' && num(e.laps, 0, 10000)
        && optNum(e.seconds, 0, 1e6) && optNum(e.bestLap, 0, 1e6)
        && num(e.missed, 0, 1e6) && num(e.crashes, 0, 1e6);
    }
    case 'tutorial_start':
      return str(e.tutorial, LIMITS.text) && str(e.track, LIMITS.text) && str(e.aircraft, LIMITS.text)
        && str(e.map, LIMITS.text) && (e.assist === undefined || isAssistLevel(e.assist)) && typeof e.xr === 'boolean';
    case 'tutorial_finish':
      return str(e.tutorial, LIMITS.text) && str(e.aircraft, LIMITS.text) && typeof e.completed === 'boolean'
        && num(e.stepReached, 1, 1000) && num(e.attempts, 1, 1e6) && num(e.seconds, 0, 1e6)
        && typeof e.xr === 'boolean';
    case 'performance': {
      const fps = e.fps as Obj;
      return num(e.seconds, 1, MAX_FLIGHT) && isObj(fps)
        && num(fps.avg, 0, 1000) && num(fps.min, 0, 1000) && num(fps.max, 0, 1000)
        && num(e.slow, 0, 1) && num(e.radioScreen, 0, 1)
        && (e.preset === 'custom' || GRAPHICS_PRESETS.includes(e.preset as GraphicsPreset))
        && typeof e.autoPreset === 'boolean'
        && num(e.width, 1, 16384) && num(e.height, 1, 16384)
        && optStr(e.browser, LIMITS.text) && optStr(e.gpu, LIMITS.id)
        && optNum(e.cores, 1, 1024) && optNum(e.memory, 0, 1024)
        && optStr(e.aircraft, LIMITS.text) && optStr(e.map, LIMITS.text)
        && (e.shadows === undefined || SHADOW_DETAILS.includes(e.shadows as ShadowDetail))
        && (e.scenery === undefined || SCENERY_DETAILS.includes(e.scenery as SceneryDetail))
        && validViews(e.views) && optNum(e.page, 0, 1e7)
        && (e.heat === undefined || (isObj(e.heat) && optNum(e.heat.battery, -50, 150) && optNum(e.heat.near, 0, 100)))
        && (e.xr === undefined || typeof e.xr === 'boolean') && (e.downloads === undefined || validDownloads(e.downloads));
    }
    case 'download':
      return (e.until === 'menu' || e.until === 'map') && typeof e.first === 'boolean' && num(e.seconds, 0, 1e6)
        && optStr(e.map, LIMITS.text) && validDownloads(e.downloads) && optStr(e.browser, LIMITS.text);
    case 'model_load':
      return str(e.model, LIMITS.text) && MODEL_PLACES.includes(e.where as ModelPlace)
        && typeof e.first === 'boolean'
        && num(e.download, 0, 1e6) && num(e.parse, 0, 1e6) && num(e.compile, 0, 1e6) && num(e.total, 0, 1e6)
        && optNum(e.bytes, 0, 1e9)
        && (e.placeholder === undefined || MODEL_PLACEHOLDERS.includes(e.placeholder as ModelPlaceholder))
        && optStr(e.browser, LIMITS.text) && optStr(e.gpu, LIMITS.id);
    case 'error':
      return ERROR_LEVELS.includes(e.level as ErrorLevel) && str(e.code, LIMITS.text)
        && str(e.message, LIMITS.message) && optStr(e.source, LIMITS.text)
        && optStr(e.browser, LIMITS.text) && optStr(e.gpu, LIMITS.id);
    default:
      return false;
  }
}

/** Where an event is not valid, for the log: what validEvent, which stops at the first fault, read last. Of a value only a number is told. */
export function invalidField(event: object): string {
  let field = 'type', value: unknown;
  const watched = (of: object, path: string): object => new Proxy(of, {
    get(target, key) {
      const read: unknown = Reflect.get(target, key);
      if (typeof key === 'symbol') return read;
      field = path + key;
      value = read;
      return typeof read === 'object' && read ? watched(read, `${field}.`) : read;
    },
  });
  validEvent(watched(event, ''));
  return `${field} (${typeof value === 'number' ? value : typeof value})`;
}

export function validateBatch(input: unknown): Result {
  if (!isObj(input) || input.v !== TELEMETRY_VERSION) return { ok: false, error: 'version' };
  if (typeof input.installId !== 'string' || !UUID.test(input.installId)) return { ok: false, error: 'installId' };
  if (!str(input.appVersion, LIMITS.version)) return { ok: false, error: 'appVersion' };
  const { events } = input;
  if (!Array.isArray(events) || events.length === 0 || events.length > LIMITS.events) {
    return { ok: false, error: 'events' };
  }
  // A type this code does not know (a client newer than the server) is skipped, and counted;
  // a known one that does not check out fails the batch.
  const skipped = new Map<string, number>();
  const known = events.filter((e) => {
    if (isObj(e) && Object.hasOwn(FIELDS, e.type as string)) return true;
    const type = isObj(e) && typeof e.type === 'string' && SKIPPED_TYPE.test(e.type) ? e.type : '(other)';
    skipped.set(type, (skipped.get(type) ?? 0) + 1);
    return false;
  });
  const bad = known.findIndex((e) => !validEvent(e));
  if (bad >= 0) return { ok: false, error: `event ${events.indexOf(known[bad])}` };
  return {
    ok: true,
    batch: {
      v: TELEMETRY_VERSION, installId: input.installId.toLowerCase(), appVersion: input.appVersion,
      // A runtime this code does not know (a newer client) is dropped, not a failed batch.
      ...(isRuntime(input.runtime) ? { runtime: input.runtime } : {}),
      events: (known as TelemetryEvent[]).map(pickKnown),
    },
    skipped: Object.fromEntries(skipped),
  };
}

/** How a skipped type is kept (else as '(other)'): event types are snake_case words. */
const SKIPPED_TYPE = /^[a-z][a-z0-9_]{0,31}$/;

// Only known fields are kept, so clients cannot store arbitrary data.
const FIELDS: Record<TelemetryEvent['type'], string[]> = {
  controller_seen: ['type', 'at', 'key', 'id', 'vendorId', 'productId', 'detectedType', 'relay'],
  controller_saved: [
    'type', 'at', 'key', 'controllerType', 'layout', 'stickMode',
    'id', 'browser', 'standard', 'axes', 'buttons',
  ],
  session_start: ['type', 'at', 'aircraft', 'mode', 'locale', 'touch', 'assist'],
  race_start: ['type', 'at', 'track', 'aircraft', 'assist', 'format'],
  race_finish: [
    'type', 'at', 'track', 'aircraft', 'assist', 'format', 'finished', 'laps', 'seconds', 'bestLap', 'missed', 'crashes',
  ],
  tutorial_start: ['type', 'at', 'tutorial', 'track', 'aircraft', 'map', 'assist', 'xr'],
  tutorial_finish: ['type', 'at', 'tutorial', 'aircraft', 'completed', 'stepReached', 'attempts', 'seconds', 'xr'],
  performance: [
    'type', 'at', 'seconds', 'fps', 'slow', 'preset', 'autoPreset', 'radioScreen',
    'width', 'height', 'browser', 'gpu', 'cores', 'memory', 'aircraft', 'map', 'shadows', 'scenery', 'page', 'xr',
  ],
  download: ['type', 'at', 'until', 'first', 'seconds', 'map', 'browser'],
  model_load: [
    'type', 'at', 'model', 'where', 'first', 'download', 'parse', 'compile', 'total', 'bytes',
    'placeholder', 'browser', 'gpu',
  ],
  error: ['type', 'at', 'level', 'code', 'message', 'source', 'browser', 'gpu'],
};
const pickSum = ({ files, bytes }: FileSum): FileSum => ({ files, bytes });
const pickDownloads = (d: Downloads): Downloads => ({
  seconds: d.seconds, kinds: Object.fromEntries(Object.entries(d.kinds).map(([kind, sum]) => [kind, pickSum(sum)])),
  ...(d.firstByte !== undefined && { firstByte: d.firstByte }), ...(d.cached && { cached: pickSum(d.cached) }),
  ...Object.fromEntries(DOWNLOAD_COUNTS.filter((c) => d[c] !== undefined).map((c) => [c, d[c]])),
});
function pickKnown(e: TelemetryEvent): TelemetryEvent {
  const src = e as unknown as Obj;
  const out: Obj = {};
  for (const k of FIELDS[e.type]) if (src[k] !== undefined) out[k] = src[k];
  if ((e.type === 'performance' || e.type === 'download') && e.downloads) out.downloads = pickDownloads(e.downloads);
  if (e.type === 'performance') {
    out.fps = { avg: e.fps.avg, min: e.fps.min, max: e.fps.max };
    if (e.heat) out.heat = { ...(e.heat.battery !== undefined && { battery: e.heat.battery }), ...(e.heat.near !== undefined && { near: e.heat.near }) };
    if (e.views) {
      out.views = Object.fromEntries(Object.entries(e.views).map(([k, c]) => [k, {
        seconds: c.seconds, fps: c.fps, cpu: c.cpu, draws: c.draws, triangles: c.triangles,
        ...(c.gpu === undefined ? {} : { gpu: c.gpu }),
      }]));
    }
  }
  if (e.type === 'controller_saved' && e.layout) {
    const input = (b: { channel: number; sign: 1 | -1; rest?: number }) =>
      ({ channel: b.channel, sign: b.sign, ...(b.rest !== undefined && { rest: b.rest }) });
    out.layout = Object.fromEntries(Object.entries(e.layout).map(([k, b]) => [k, {
      ...input(b), ...(b.hat && { hat: b.hat }), ...(b.step && { step: true }),
      ...(b.each && { each: [...b.each] }), ...(b.none !== undefined && { none: b.none }),
      ...(b.positions && { positions: [...b.positions] }),
      ...(b.opposite && { opposite: input(b.opposite) }),
    }]));
  }
  return out as unknown as TelemetryEvent;
}

/** Coarse browser and OS, e.g. "Firefox 146 Android": what reports keep, never the user agent. */
export function browserSummaryOf(ua: string, touchPoints = 0): string {
  const browsers: [RegExp, string][] = [
    [/Edg(?:A|iOS)?\/(\d+)/, 'Edge'], [/OPR\/(\d+)/, 'Opera'], [/(?:Firefox|FxiOS)\/(\d+)/, 'Firefox'],
    [/(?:Chrome|CriOS)\/(\d+)/, 'Chrome'], [/Version\/(\d+)/, 'Safari'], // checked last: Chrome and Firefox are matched first
  ];
  const NAMES: Record<string, string> = {
    android: 'Android', ios: 'iOS', chromeos: 'ChromeOS', windows: 'Windows', macos: 'macOS', linux: 'Linux', horizon: 'Android',
  };
  let browser = 'Other';
  for (const [re, name] of browsers) {
    const m = re.exec(ua);
    if (m) { browser = `${name} ${m[1]}`; break; }
  }
  // A phone in desktop-site mode claims Linux or a Mac: its touch screen says otherwise.
  return `${browser} ${NAMES[osFromUserAgent(ua, touchPoints)] ?? 'Other'}`;
}

/** Crash reports come from the browser, not from an install: they are stored under this id. */
export const BROWSER_REPORT_INSTALL = '00000000-0000-0000-0000-000000000000';
/** Breadcrumb keys the game sets with window.crashReport (CRASH_KEYS.version: its version). */
export const CRASH_KEYS = { version: 'version' } as const;

/**
 * Chrome's and Edge's crash reports (the Reporting API, POSTed as application/reports+json to
 * the page's crash-reporting endpoint) as fatal error events, with the breadcrumbs the page left
 * (window.crashReport) in the message. Other report types are ignored. Undefined: not reports.
 */
export function crashReportsToBatch(input: unknown, now: number): TelemetryBatch | undefined {
  if (!Array.isArray(input)) return undefined;
  const clip = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);
  let appVersion = 'unknown';
  const events: TelemetryEvent[] = [];
  for (const r of input.slice(0, LIMITS.events) as { type?: unknown; age?: unknown; url?: unknown; user_agent?: unknown; body?: Record<string, unknown> }[]) {
    if (!r || r.type !== 'crash' || typeof r.body !== 'object' || !r.body) continue;
    const b = r.body;
    const crumbs = typeof b.crash_report_api === 'object' && b.crash_report_api ? b.crash_report_api as Record<string, unknown> : {};
    appVersion = clip(crumbs[CRASH_KEYS.version], LIMITS.version) || appVersion;
    const reason = clip(b.reason, 20) || 'unknown';
    const lines = [
      `${reason}${b.page_visibility ? ` (${clip(b.page_visibility, 20)})` : ''}${b.is_top_level === false ? ' in a frame' : ''}`,
      ...Object.entries(crumbs).filter(([k]) => k !== CRASH_KEYS.version).map(([k, v]) => `${clip(k, 40)}: ${clip(v, 200)}`),
      clip(b.stack, LIMITS.message) ?? '',
    ];
    const path = typeof r.url === 'string' ? /^[a-z]+:\/\/[^/?#]+(\/[^?#]*)?/i.exec(r.url)?.[1] ?? '/' : undefined;
    events.push({
      type: 'error', at: now - (typeof r.age === 'number' && Number.isFinite(r.age) && r.age > 0 ? r.age : 0), level: 'fatal',
      code: `crash_${reason}`.replace(/[^\w]/g, '_'), message: lines.filter(Boolean).join('\n').slice(0, LIMITS.message),
      source: path?.slice(0, LIMITS.text), browser: typeof r.user_agent === 'string' ? browserSummaryOf(r.user_agent) : undefined,
    });
  }
  return { v: TELEMETRY_VERSION, installId: BROWSER_REPORT_INSTALL, appVersion, events };
}
