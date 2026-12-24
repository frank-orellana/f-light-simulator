// The controller database (docs/CONTROLLER_DB.md): known controller models, their physical
// inputs as the maker labels them, how they read per connection, browser, OS and platform,
// default actions and known browser issues. Plain data, shared by the server (stored in D1),
// the dev screen that builds it and the game (shipped layouts as defaults). No DOM.
import { isInputName, type InputName, type StickMode } from '../input.ts';
import { CONTROLLER_TYPES, type ControllerType } from '../profile.ts';

/**
 * How far a fact can be trusted. guessed: made up from what the app saw (telemetry, counts);
 * looked_up: from a document (a URL); tested: the owner checked it on a real device (only set
 * by the capture flow); shipped: the owner made it a default for new players.
 */
export const FACT_STATUSES = ['guessed', 'looked_up', 'tested', 'shipped'] as const;
export type FactStatus = typeof FACT_STATUSES[number];
/** Statuses only the owner sets, in the dev screen; seeded data never has them. */
export const OWNER_STATUSES: readonly FactStatus[] = ['tested', 'shipped'];

/** Where a fact comes from. */
export interface Source {
  /** web: a document online (url required); doc: this project's docs (note says where);
   *  owner: the owner said or tested it; app: captured from the device or from telemetry. */
  kind: 'web' | 'doc' | 'owner' | 'app';
  url?: string;
  title?: string;
  /** When it was looked up or seen, YYYY-MM-DD. */
  at: string;
  note?: string;
}

/** Where a fact was tested: set by the capture flow on a real device. */
export interface Tested {
  by: string; // who tested, as the owner names himself
  browser: string; // e.g. "Edge 143"
  os: string;
  platform: Platform;
  at: string; // YYYY-MM-DD
}

/** What every record carries. editedBy: seed records may be refreshed by a newer seed;
 *  owner records never are (seeding never overwrites the owner). */
export interface Fact {
  status: FactStatus;
  sources: Source[];
  tested?: Tested;
  editedBy: 'seed' | 'owner';
  updatedAt: number; // ms
}

/** Where the game runs: a browser page, the Quest's flat browser, an immersive WebXR session,
 *  or a desktop shell later. */
export const PLATFORMS = ['web', 'quest-browser', 'webxr', 'electron'] as const;
export type Platform = typeof PLATFORMS[number];

export const CONNECTION_KINDS = ['usb', 'bluetooth', 'other'] as const;
export type ConnectionKind = typeof CONNECTION_KINDS[number];

/** Kinds of physical input. A stick entry is one continuous, two-way axis; paired axes can share a stick and axis. */
export const INPUT_KINDS = ['stick', 'switch', 'button', 'hat', 'trigger', 'slider', 'knob'] as const;
export type InputKind = typeof INPUT_KINDS[number];

/** A controller model: one entry per product, whatever it is connected with. */
export interface ControllerModel extends Fact {
  id: string; // stable: a slug for seeded entries ("radiomaster-pocket"), a UUID for new ones
  name: string;
  maker?: string;
  type: ControllerType;
  notes?: string;
  /** Set once the owner uploaded a reference image (served by the server, never committed). */
  image?: { mime: string; updatedAt: number };
}

/** A default action for an input: a function in core (input.ts), never a sim's action name.
 *  Stick actions are given for Mode 2 and moved to the pilot's mode (remapMode). */
export interface InputAction extends Omit<Fact, 'editedBy' | 'updatedAt'> {
  name: InputName;
  /** On a button, for a control one button moves one way only (takesTwoButtons): 1 right, up,
   *  nose up or more (flaps down), -1 the other way. Left out: what the button's place says
   *  (actionWay), such as left on the d-pad. */
  way?: 1 | -1;
}

/** One physical input as the maker labels it. */
export interface KnownInput extends Fact {
  id: string; // `${modelId}/${slug}`
  modelId: string;
  label: string; // "SA", "Button A", "Hat", "Left stick (left/right)"
  /** The name drawn beside it on the drawing, like "X" for Button 5; else one made from label. */
  short?: string;
  kind: InputKind;
  stick?: 'left' | 'right';
  axis?: 'x' | 'y';
  /** Whether a continuous, two-way axis springs back to centre (a radio's throttle stick does not). */
  selfCentring?: boolean;
  positions?: number; // a switch: 2 or 3
  momentary?: boolean; // a switch or button that springs back
  where?: string; // "top left shoulder", for us
  /** Where it is drawn, in the drawing's 200 × 120 box. */
  at?: { x: number; y: number };
  actions: InputAction[];
  order: number;
}

/** One way a model reaches the browser. Each has its own layouts. */
export interface Connection extends Fact {
  id: string; // `${modelId}/${slug}`
  modelId: string;
  kind: ConnectionKind;
  via?: string; // "ExpressLRS backpack (BLE joystick)", "Betaflight on a Tinyhawk 3"
  notes?: string;
}

/** What a layout applies to. key is required; anything left out matches anything. */
export interface LayoutMatch {
  key: string; // controllerKey(Gamepad.id), or "xr:<profile>:<hand>" for a WebXR remote
  ids?: string[]; // Gamepad.id strings seen with it
  standard?: boolean;
  axes?: number;
  buttons?: number;
  /** A browser family ("chrome", "edge", "firefox", "safari", "opera", "quest") or engine
   *  ("chromium", "gecko", "webkit"). */
  browser?: string;
  minVersion?: number;
  maxVersion?: number;
  os?: string; // "windows", "android", "macos", "linux", "ios", "chromeos", "horizon"
  platform?: Platform;
}

/** One move of a control, as a person is asked for it. Switches: up is away from the pilot. */
export const MOVES = ['right', 'left', 'forward', 'back', 'up', 'middle', 'down', 'clockwise', 'anticlockwise', 'press', 'pull'] as const;
export type Move = typeof MOVES[number];

/** Which raw channel an input reads on (readRaw order: axes first, then buttons). */
export interface ChannelFact extends Omit<Fact, 'editedBy' | 'updatedAt'> {
  input: string; // KnownInput id
  channel: number;
  hat?: 'x' | 'y';
  /** 1 when the input's positive way (right, back towards the pilot, up for a lever) reads
   *  as a higher value. */
  sign?: 1 | -1;
  rest?: number; // as seen, e.g. -1 for a throttle stick or a trigger on an axis
  /** What each move read when it was recorded (record.ts): how its sign is known. */
  reads?: Partial<Record<Move, number>>;
}

/** How one connection reads in one browser, OS and platform. */
export interface KnownLayout extends Fact {
  id: string;
  connectionId: string;
  match: LayoutMatch;
  channels: ChannelFact[];
  notes?: string;
}

/** A known problem with controllers in a browser. */
export interface KnownIssue extends Fact {
  id: string;
  title: string;
  details?: string;
  modelIds: string[]; // empty (and no keys): any controller
  /** Gamepad id keys it applies to, for controllers with no model in the game ("xinput"). */
  keys?: string[];
  browser?: string;
  minVersion?: number;
  maxVersion?: number;
  os?: string;
  platform?: Platform;
  connection?: ConnectionKind;
  state: 'open' | 'fixed';
  url?: string;
  /** Where the controller works better: a browser family or engine ("chromium", "chrome",
   *  "edge"), or "desktop" for the desktop app. Players with the issue are told. */
  betterIn?: string[];
}

/** The whole database, as the server sends it and the seed is written. */
export interface ControllerDb {
  models: ControllerModel[];
  inputs: KnownInput[];
  connections: Connection[];
  layouts: KnownLayout[];
  issues: KnownIssue[];
}

export const emptyDb = (): ControllerDb => ({ models: [], inputs: [], connections: [], layouts: [], issues: [] });

/** A slug for ids: lower case, words joined by "-". */
export const slug = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'x';

/** Today as YYYY-MM-DD (UTC). */
export const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

// --- Validation: everything that reaches the server is checked here, field by field. ---

export const DB_LIMITS = { text: 200, long: 4000, list: 200, url: 500 } as const;

type Check = (v: unknown) => boolean;
const str = (max: number = DB_LIMITS.text): Check => (v) => typeof v === 'string' && v.length > 0 && v.length <= max;
const optStr = (max: number = DB_LIMITS.text): Check => (v) => v === undefined || str(max)(v);
const optNum: Check = (v) => v === undefined || (typeof v === 'number' && Number.isFinite(v));
const optInt = (lo: number, hi: number): Check => (v) => v === undefined || (Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi);
const oneOf = <T>(list: readonly T[]): Check => (v) => list.includes(v as T);
const optOneOf = <T>(list: readonly T[]): Check => (v) => v === undefined || list.includes(v as T);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isDate = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isUrl = (v: unknown) => typeof v === 'string' && v.length <= DB_LIMITS.url && /^https?:\/\/\S+$/.test(v);
/** Absent, or a short list of non-empty strings. */
const optList = (v: unknown, max: number, len: number) =>
  v === undefined || (Array.isArray(v) && v.length <= max && v.every((x) => str(len)(x)));
const isId = (v: unknown) => typeof v === 'string' && /^[a-z0-9][a-z0-9/_:.-]{0,199}$/i.test(v);

function validSource(s: unknown): boolean {
  return isObj(s) && oneOf(['web', 'doc', 'owner', 'app'])(s.kind) && isDate(s.at)
    && (s.url === undefined ? s.kind !== 'web' : isUrl(s.url))
    && optStr()(s.title) && optStr(DB_LIMITS.long)(s.note);
}
function validTested(t: unknown): boolean {
  return t === undefined || (isObj(t) && str()(t.by) && str()(t.browser) && str()(t.os)
    && oneOf(PLATFORMS)(t.platform) && isDate(t.at));
}
/** A fact's status and sources; tested needs a Tested record, and owner statuses only
 *  arrive from the owner (seed: false). */
function validMeta(f: Record<string, unknown>, opts: { seed?: boolean }): string | null {
  if (!oneOf(FACT_STATUSES)(f.status)) return 'status';
  if (opts.seed && OWNER_STATUSES.includes(f.status as FactStatus)) return 'owner_status';
  if (!Array.isArray(f.sources) || f.sources.length > 20 || !f.sources.every(validSource)) return 'sources';
  if (!validTested(f.tested)) return 'tested';
  if (f.status === 'tested' && !f.tested) return 'tested';
  return null;
}

export interface ValidateOptions {
  /** Data written by an agent or the seed: never tested or shipped. */
  seed?: boolean;
}

type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** Keeps only the known fields, so stored records never carry extras. */
function pick<T>(o: Record<string, unknown>, keys: readonly string[]): T {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (o[k] !== undefined) out[k] = o[k];
  return out as T;
}

const META = ['status', 'sources', 'tested', 'editedBy', 'updatedAt'] as const;

export function validateModel(v: unknown, opts: ValidateOptions = {}): Result<ControllerModel> {
  if (!isObj(v)) return fail('model');
  if (!isId(v.id)) return fail('model.id');
  if (!str()(v.name) || !optStr()(v.maker) || !optStr(DB_LIMITS.long)(v.notes)) return fail('model.name');
  if (!oneOf(CONTROLLER_TYPES)(v.type)) return fail('model.type');
  if (v.image !== undefined && !(isObj(v.image) && str(60)(v.image.mime) && optNum(v.image.updatedAt))) return fail('model.image');
  const meta = validMeta(v, opts);
  if (meta) return fail(`model.${meta}`);
  return { ok: true, value: pick(v, ['id', 'name', 'maker', 'type', 'notes', 'image', ...META]) };
}

function validAction(a: unknown, opts: ValidateOptions): boolean {
  return isObj(a) && typeof a.name === 'string' && isInputName(a.name) && optOneOf([1, -1])(a.way) && validMeta(a, opts) === null;
}

export function validateInput(v: unknown, opts: ValidateOptions = {}): Result<KnownInput> {
  if (!isObj(v)) return fail('input');
  if (!isId(v.id) || !isId(v.modelId) || !(v.id as string).startsWith(`${v.modelId}/`)) return fail('input.id');
  if (!str()(v.label) || !oneOf(INPUT_KINDS)(v.kind)) return fail('input.label');
  if (!optOneOf(['left', 'right'])(v.stick) || !optOneOf(['x', 'y'])(v.axis)) return fail('input.stick');
  if (v.selfCentring !== undefined && typeof v.selfCentring !== 'boolean') return fail('input.selfCentring');
  if (v.momentary !== undefined && typeof v.momentary !== 'boolean') return fail('input.momentary');
  if (!optStr(8)(v.short)) return fail('input.short');
  if (!optInt(2, 6)(v.positions) || !optStr()(v.where) || !optInt(0, 1000)(v.order ?? 0)) return fail('input.positions');
  if (v.at !== undefined && !(isObj(v.at) && typeof v.at.x === 'number' && typeof v.at.y === 'number'
    && v.at.x >= 0 && v.at.x <= 200 && v.at.y >= 0 && v.at.y <= 120)) return fail('input.at');
  if (!Array.isArray(v.actions) || v.actions.length > 10 || !v.actions.every((a) => validAction(a, opts))) return fail('input.actions');
  const meta = validMeta(v, opts);
  if (meta) return fail(`input.${meta}`);
  const out = pick<KnownInput>(v, ['id', 'modelId', 'label', 'short', 'kind', 'stick', 'axis', 'selfCentring', 'positions', 'momentary', 'where', 'at', 'order', ...META]);
  out.order ??= 0;
  out.actions = (v.actions as Record<string, unknown>[]).map((a) => pick(a, ['name', 'way', 'status', 'sources', 'tested']));
  return { ok: true, value: out };
}

export function validateConnection(v: unknown, opts: ValidateOptions = {}): Result<Connection> {
  if (!isObj(v)) return fail('connection');
  if (!isId(v.id) || !isId(v.modelId) || !(v.id as string).startsWith(`${v.modelId}/`)) return fail('connection.id');
  if (!oneOf(CONNECTION_KINDS)(v.kind) || !optStr()(v.via) || !optStr(DB_LIMITS.long)(v.notes)) return fail('connection.kind');
  const meta = validMeta(v, opts);
  if (meta) return fail(`connection.${meta}`);
  return { ok: true, value: pick(v, ['id', 'modelId', 'kind', 'via', 'notes', ...META]) };
}

function validMatch(m: unknown): boolean {
  return isObj(m) && str()(m.key)
    && (m.ids === undefined || (Array.isArray(m.ids) && m.ids.length <= 20 && m.ids.every(str())))
    && (m.standard === undefined || typeof m.standard === 'boolean')
    && optInt(0, 64)(m.axes) && optInt(0, 256)(m.buttons) && optStr(30)(m.browser)
    && optInt(0, 10000)(m.minVersion) && optInt(0, 10000)(m.maxVersion) && optStr(30)(m.os)
    && optOneOf(PLATFORMS)(m.platform);
}

const validReads: Check = (v) => v === undefined
  || (isObj(v) && Object.entries(v).every(([move, read]) => oneOf(MOVES)(move) && read !== undefined && optNum(read)));

function validChannel(c: unknown, opts: ValidateOptions): boolean {
  return isObj(c) && isId(c.input) && Number.isInteger(c.channel) && (c.channel as number) >= 0 && (c.channel as number) < 320
    && optOneOf(['x', 'y'])(c.hat) && optOneOf([1, -1])(c.sign) && optNum(c.rest) && validReads(c.reads) && validMeta(c, opts) === null;
}

export function validateLayout(v: unknown, opts: ValidateOptions = {}): Result<KnownLayout> {
  if (!isObj(v)) return fail('layout');
  if (!isId(v.id) || !isId(v.connectionId)) return fail('layout.id');
  if (!validMatch(v.match)) return fail('layout.match');
  if (!Array.isArray(v.channels) || v.channels.length > DB_LIMITS.list || !v.channels.every((c) => validChannel(c, opts))) return fail('layout.channels');
  if (!optStr(DB_LIMITS.long)(v.notes)) return fail('layout.notes');
  const meta = validMeta(v, opts);
  if (meta) return fail(`layout.${meta}`);
  const out = pick<KnownLayout>(v, ['id', 'connectionId', 'match', 'notes', ...META]);
  out.match = pick(v.match as Record<string, unknown>, ['key', 'ids', 'standard', 'axes', 'buttons', 'browser', 'minVersion', 'maxVersion', 'os', 'platform']);
  out.channels = (v.channels as Record<string, unknown>[]).map((c) => pick(c, ['input', 'channel', 'hat', 'sign', 'rest', 'reads', 'status', 'sources', 'tested']));
  return { ok: true, value: out };
}

export function validateIssue(v: unknown, opts: ValidateOptions = {}): Result<KnownIssue> {
  if (!isObj(v)) return fail('issue');
  if (!isId(v.id) || !str()(v.title) || !optStr(DB_LIMITS.long)(v.details)) return fail('issue.title');
  if (!Array.isArray(v.modelIds) || v.modelIds.length > 50 || !v.modelIds.every(isId)) return fail('issue.modelIds');
  if (!optList(v.keys, 50, DB_LIMITS.text) || !optList(v.betterIn, 10, 30)) return fail('issue.keys');
  if (!optStr(30)(v.browser) || !optInt(0, 10000)(v.minVersion) || !optInt(0, 10000)(v.maxVersion) || !optStr(30)(v.os)) return fail('issue.browser');
  if (!optOneOf(PLATFORMS)(v.platform) || !optOneOf(CONNECTION_KINDS)(v.connection)) return fail('issue.platform');
  if (!oneOf(['open', 'fixed'])(v.state)) return fail('issue.state');
  if (v.url !== undefined && !isUrl(v.url)) return fail('issue.url');
  const meta = validMeta(v, opts);
  if (meta) return fail(`issue.${meta}`);
  return { ok: true, value: pick(v, ['id', 'title', 'details', 'modelIds', 'browser', 'minVersion', 'maxVersion', 'os', 'platform', 'connection', 'state', 'url', 'keys', 'betterIn', ...META]) };
}

/** Checks a whole database (a seed or an import): every record, and that every reference
 *  points at a record that exists. */
export function validateDb(v: unknown, opts: ValidateOptions = {}): Result<ControllerDb> {
  if (!isObj(v)) return fail('db');
  const out = emptyDb();
  const lists = [
    ['models', validateModel], ['inputs', validateInput], ['connections', validateConnection],
    ['layouts', validateLayout], ['issues', validateIssue],
  ] as const;
  for (const [name, check] of lists) {
    const list = v[name];
    if (!Array.isArray(list) || list.length > 5000) return fail(name);
    for (const item of list) {
      const r = check(item, opts);
      if (!r.ok) return fail(`${r.error} (${isObj(item) ? String(item.id) : '?'})`);
      (out[name] as unknown[]).push(r.value);
    }
  }
  const models = new Set(out.models.map((m) => m.id));
  const inputs = new Set(out.inputs.map((i) => i.id));
  const connections = new Set(out.connections.map((c) => c.id));
  for (const i of out.inputs) if (!models.has(i.modelId)) return fail(`input.modelId (${i.id})`);
  for (const c of out.connections) if (!models.has(c.modelId)) return fail(`connection.modelId (${c.id})`);
  for (const l of out.layouts) {
    if (!connections.has(l.connectionId)) return fail(`layout.connectionId (${l.id})`);
    for (const c of l.channels) if (!inputs.has(c.input)) return fail(`layout.channels.input (${l.id}: ${c.input})`);
  }
  for (const i of out.issues) for (const m of i.modelIds) if (!models.has(m)) return fail(`issue.modelIds (${i.id})`);
  for (const name of ['models', 'inputs', 'connections', 'layouts', 'issues'] as const) {
    const ids = out[name].map((r) => r.id);
    if (new Set(ids).size !== ids.length) return fail(`${name}.duplicate`);
  }
  return { ok: true, value: out };
}

/** The model a layout belongs to, through its connection. */
export function modelOfLayout(db: ControllerDb, layout: KnownLayout): ControllerModel | undefined {
  const c = db.connections.find((x) => x.id === layout.connectionId);
  return c && db.models.find((m) => m.id === c.modelId);
}

/** Whether every fact in a layout is trusted enough to ship: tested or already shipped. */
export const isTrusted = (s: FactStatus) => s === 'tested' || s === 'shipped';

/** The stick mode stick actions are written in. */
export const ACTION_MODE: StickMode = 2;
