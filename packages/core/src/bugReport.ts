// A bug report from inside the game: what the web client sends and the server keeps (POST /v1/bugs, a multipart form:
// "report", this as JSON, and a file for each name in BUG_FILES that there is). docs/ARCHITECTURE.md, Bug reports.
import { isRuntime, type Runtime } from './runtime.ts';

export const BUG_REPORT_VERSION = 1;
/** bug: the player saw something wrong; crash: the page before this one died; fatal: the game says it cannot go on. */
export const BUG_KINDS = ['bug', 'crash', 'fatal'] as const;
export type BugKind = typeof BUG_KINDS[number];
/** Whether a report sends its picture unless the player unticks it: an ordinary report does; one made after a crash or a fatal error does not. */
export const pictureByDefault = (kind: BugKind) => kind === 'bug';
export const BUG_STATUSES = ['open', 'done'] as const;
export type BugStatus = typeof BUG_STATUSES[number];

/**
 * What may come with a report, the types each may have, and its largest size. screenshot to screenshot5: pictures of the
 * screen, taken when info.pictures says; log: this page's last lines; previous: those of
 * the page before it; flight and previousFlight: the last minutes flown, as the game opens them (flightRecording.ts);
 * changes: on a dev server, the code not committed; added1 to added4: what the player added, whose own names are in info.added.
 */
const ADDED = { types: { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png', 'application/json': 'json', 'text/plain': 'txt' }, bytes: 3_000_000 } as const;
const PICTURE = { types: { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' }, bytes: 2_500_000 } as const;
export const BUG_FILES = {
  screenshot: PICTURE, screenshot2: PICTURE, screenshot3: PICTURE, screenshot4: PICTURE, screenshot5: PICTURE,
  log: { types: { 'text/plain': 'txt' }, bytes: 500_000 },
  previous: { types: { 'text/plain': 'txt' }, bytes: 500_000 },
  flight: { types: { 'application/json': 'json' }, bytes: 2_000_000 },
  previousFlight: { types: { 'application/json': 'json' }, bytes: 2_000_000 },
  changes: { types: { 'text/plain': 'txt' }, bytes: 1_000_000 },
  added1: ADDED, added2: ADDED, added3: ADDED, added4: ADDED,
} as const satisfies Record<string, { types: Record<string, string>; bytes: number }>;
export type BugFile = keyof typeof BUG_FILES;
export const BUG_FILE_NAMES = Object.keys(BUG_FILES) as BugFile[];
/** For the pictures of the screen, in order. */
export const BUG_PICTURES = ['screenshot', 'screenshot2', 'screenshot3', 'screenshot4', 'screenshot5'] as const satisfies BugFile[];
/** For what the player adds, in order. */
export const BUG_ADDED = ['added1', 'added2', 'added3', 'added4'] as const satisfies BugFile[];
/** The whole request: under what all files at their largest would add up to, as the server holds it in memory. */
export const BUG_LIMITS = { bytes: 16_000_000, description: 4000, text: 200, info: 100_000, added: 6_000_000 };

export interface BugReport {
  v: typeof BUG_REPORT_VERSION;
  /** Made by the client (bugId), so one sent twice counts once. */
  id: string;
  kind: BugKind;
  /** ms since the epoch, by the player's clock. */
  at: number;
  description: string;
  appVersion: string;
  /** dev, preview, production, android... */
  stage: string;
  runtime?: Runtime;
  /** Coarse browser and system, never the full user agent. */
  browser: string;
  /** The telemetry install, where the player has telemetry on: its errors are the same player's. */
  installId?: string;
  /** Device, settings and the state of the game, to be read by people: no fixed shape. */
  info: Record<string, unknown>;
}

/** What the server says of a report it keeps. */
export interface KeptBug {
  report: BugReport;
  receivedAt: number;
  status: BugStatus;
  note: string;
  files: { name: BugFile; type: string; bytes: number }[];
  /** Only where the player ticked "Contact me" and still has the account: its address as it is now, null for one without (Steam). */
  contact?: { email: string | null };
}

const LETTERS = 'ABCDEFGHJKMNPQRSTVWXYZ23456789'; // none that look alike
const ID = new RegExp(`^\\d{4}-[${LETTERS}]{5}$`);
export const isBugId = (id: unknown): id is string => typeof id === 'string' && ID.test(id);

/** Month and day, and five letters: short enough to say, 1226-K7FQ2. random: five numbers from 0 to 255. */
export function bugId(now: Date, random: ArrayLike<number>): string {
  const day = `${now.getMonth() + 1}`.padStart(2, '0') + `${now.getDate()}`.padStart(2, '0');
  return `${day}-${Array.from({ length: 5 }, (_, i) => LETTERS[random[i] % LETTERS.length]).join('')}`;
}

export const bugFileType = (name: BugFile, type: string): string | undefined => {
  const plain = type.split(';')[0].trim();
  return Object.hasOwn(BUG_FILES[name].types, plain) ? plain : undefined;
};
/** The name it is kept under: screenshot.webp. */
export const bugFileName = (name: BugFile, type: string) => `${name}.${(BUG_FILES[name].types as Record<string, string>)[type]}`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (v: unknown, most: number = BUG_LIMITS.text): v is string => typeof v === 'string' && v.length <= most;

/**
 * The report with only the fields known here, or what is wrong with it. `contact` comes beside those fields in what is sent:
 * the player ticked "Contact me". Whose account that is only the session says, never the report.
 */
export function validateBugReport(value: unknown): { ok: true; value: BugReport; contact: boolean } | { ok: false; error: string } {
  const bad = (error: string) => ({ ok: false as const, error });
  if (!value || typeof value !== 'object') return bad('not an object');
  const r = value as Partial<Record<keyof BugReport | 'contact', unknown>>;
  if (r.v !== BUG_REPORT_VERSION) return bad('version');
  if (!isBugId(r.id)) return bad('id');
  if (!BUG_KINDS.includes(r.kind as BugKind)) return bad('kind');
  if (typeof r.at !== 'number' || !Number.isFinite(r.at)) return bad('at');
  if (!text(r.description, BUG_LIMITS.description)) return bad('description');
  if (!text(r.appVersion) || !text(r.stage) || !text(r.browser)) return bad('build');
  if (r.runtime !== undefined && !isRuntime(r.runtime)) return bad('runtime');
  if (r.installId !== undefined && !(typeof r.installId === 'string' && UUID.test(r.installId))) return bad('installId');
  if (r.contact !== undefined && typeof r.contact !== 'boolean') return bad('contact');
  if (!r.info || typeof r.info !== 'object' || Array.isArray(r.info) || JSON.stringify(r.info).length > BUG_LIMITS.info) return bad('info');
  return {
    ok: true,
    contact: r.contact === true,
    value: {
      v: BUG_REPORT_VERSION, id: r.id, kind: r.kind as BugKind, at: r.at, description: r.description, appVersion: r.appVersion, stage: r.stage,
      ...(r.runtime !== undefined && { runtime: r.runtime }), browser: r.browser,
      ...(r.installId !== undefined && { installId: r.installId.toLowerCase() }), info: r.info as Record<string, unknown>,
    },
  };
}
