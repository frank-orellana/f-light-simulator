// Wire format for anonymous usage telemetry, shared by the web client and the server.
import { FLIGHT_MODES, type FlightMode } from './aircraft.ts';
import { parseGamepadId } from './controllerInfo.ts';
import { CONTROL_NAMES, type ControlName, type Mapping } from './input.ts';
import { CONTROLLER_TYPES, type ControllerType } from './profile.ts';

export const TELEMETRY_VERSION = 1;
export const LIMITS = { events: 50, name: 40, id: 200, text: 64, message: 500, bytes: 32 * 1024 };

/** warning: worked around; error: a feature broke; fatal: the game cannot be played. */
export const ERROR_LEVELS = ['warning', 'error', 'fatal'] as const;
export type ErrorLevel = typeof ERROR_LEVELS[number];

/** Which raw channel drives each control, and which way. Ranges are per unit, so not sent. */
export type Layout = Partial<Record<ControlName, { channel: number; sign: 1 | -1 }>>;

export type TelemetryEvent =
  | {
    type: 'controller_seen'; at: number; key: string; id: string;
    vendorId?: string; productId?: string; detectedType: ControllerType | null; relay?: string;
  }
  | {
    type: 'controller_saved'; at: number; key: string;
    controllerType: ControllerType; name?: string; layout?: Layout;
  }
  | {
    type: 'session_start'; at: number;
    aircraft: string; mode: FlightMode; locale: string; touch: boolean;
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
  events: TelemetryEvent[];
}

const clip = (s: string, max: number) => s.trim().replace(/\s+/g, ' ').slice(0, max);

/** Stable key for a controller model: "vid:pid" when the id carries USB ids, else the id. */
export function controllerKey(id: string): string {
  const { vendorId, productId } = parseGamepadId(id);
  return vendorId && productId ? `${vendorId}:${productId}` : clip(id, LIMITS.id);
}

export function layoutOf(mapping: Mapping): Layout {
  const out: Layout = {};
  for (const name of CONTROL_NAMES) out[name] = { channel: mapping[name].channel, sign: mapping[name].sign };
  return out;
}

// ---- validation (server side; hand-written so core keeps no dependencies) ----

type Result = { ok: true; batch: TelemetryBatch } | { ok: false; error: string };
type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const optStr = (v: unknown, max: number) => v === undefined || str(v, max);
const hex4 = (v: unknown) => v === undefined || (typeof v === 'string' && /^[0-9a-f]{4}$/.test(v));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validLayout(v: unknown): boolean {
  if (v === undefined) return true;
  if (!isObj(v)) return false;
  return Object.entries(v).every(([k, b]) => CONTROL_NAMES.includes(k as ControlName) && isObj(b)
    && Number.isInteger(b.channel) && (b.channel as number) >= 0 && (b.channel as number) < 256
    && (b.sign === 1 || b.sign === -1));
}

function validEvent(e: unknown): e is TelemetryEvent {
  if (!isObj(e) || typeof e.at !== 'number' || !Number.isFinite(e.at)) return false;
  switch (e.type) {
    case 'controller_seen':
      return str(e.key, LIMITS.id) && str(e.id, LIMITS.id) && hex4(e.vendorId) && hex4(e.productId)
        && (e.detectedType === null || CONTROLLER_TYPES.includes(e.detectedType as ControllerType))
        && optStr(e.relay, LIMITS.text);
    case 'controller_saved':
      return str(e.key, LIMITS.id) && CONTROLLER_TYPES.includes(e.controllerType as ControllerType)
        && optStr(e.name, LIMITS.name) && validLayout(e.layout);
    case 'session_start':
      return str(e.aircraft, LIMITS.text) && FLIGHT_MODES.includes(e.mode as FlightMode)
        && str(e.locale, LIMITS.text) && typeof e.touch === 'boolean';
    case 'error':
      return ERROR_LEVELS.includes(e.level as ErrorLevel) && str(e.code, LIMITS.text)
        && str(e.message, LIMITS.message) && optStr(e.source, LIMITS.text)
        && optStr(e.browser, LIMITS.text) && optStr(e.gpu, LIMITS.id);
    default:
      return false;
  }
}

export function validateBatch(input: unknown): Result {
  if (!isObj(input) || input.v !== TELEMETRY_VERSION) return { ok: false, error: 'version' };
  if (typeof input.installId !== 'string' || !UUID.test(input.installId)) return { ok: false, error: 'installId' };
  if (!str(input.appVersion, 32)) return { ok: false, error: 'appVersion' };
  const { events } = input;
  if (!Array.isArray(events) || events.length === 0 || events.length > LIMITS.events) {
    return { ok: false, error: 'events' };
  }
  const bad = events.findIndex((e) => !validEvent(e));
  if (bad >= 0) return { ok: false, error: `event ${bad}` };
  return {
    ok: true,
    batch: {
      v: TELEMETRY_VERSION, installId: input.installId.toLowerCase(), appVersion: input.appVersion,
      events: (events as TelemetryEvent[]).map(pickKnown),
    },
  };
}

// Only known fields are kept, so clients cannot store arbitrary data.
const FIELDS: Record<TelemetryEvent['type'], string[]> = {
  controller_seen: ['type', 'at', 'key', 'id', 'vendorId', 'productId', 'detectedType', 'relay'],
  controller_saved: ['type', 'at', 'key', 'controllerType', 'name', 'layout'],
  session_start: ['type', 'at', 'aircraft', 'mode', 'locale', 'touch'],
  error: ['type', 'at', 'level', 'code', 'message', 'source', 'browser', 'gpu'],
};
function pickKnown(e: TelemetryEvent): TelemetryEvent {
  const src = e as unknown as Obj;
  const out: Obj = {};
  for (const k of FIELDS[e.type]) if (src[k] !== undefined) out[k] = src[k];
  if (e.type === 'controller_saved' && e.layout) {
    out.layout = Object.fromEntries(Object.entries(e.layout)
      .map(([k, b]) => [k, { channel: b!.channel, sign: b!.sign }]));
  }
  return out as unknown as TelemetryEvent;
}
