// Bug reports from inside the game (docs/ARCHITECTURE.md, Bug reports): what goes into one, sending it, and what each page
// leaves on the device so that the next can report how it died. The button and the dialog are ui/BugReport.vue, an app of
// its own beside the game's (main.ts), so they are there when the game's fails. App.vue says how the game is doing (bugSources).
import { ref, shallowRef } from 'vue';
import {
  BUG_ADDED, BUG_FILE_NAMES, BUG_FILES, BUG_LIMITS, BUG_PICTURES, BUG_REPORT_VERSION, bugId, type BugFile, type BugKind,
} from '@f-light/core/bugReport';
import { joinPieces, type FlightPiece, type FlightRecording } from '@f-light/core/flightRecording';
import { fetchSession } from './account';
import { API } from './api';
import { apiSession } from './apiSession';
import { goesWithAccount } from './bugContact';
import { logLine, pageLog } from './bugLog';
import { withLines } from './bugPictures';
import { all, logOf, piecesOf, put, remove, removePieces, type Draft, type Moment, type PageRecord, type Unsent } from './bugStore';
import { deviceMemory } from './device';
import { crashedPage, livePages, pageId } from './errors';
import { runtime } from './runtime';
import { screenPicture } from './screenPicture';
import { browserSummary, onReported, telemetryInstallId } from './telemetry';

/** Wherever there is a server to send them to. */
export const BUG_REPORTS = !!API;

/** How the game is doing, asked when a report is made and every few seconds for the page's record. */
export interface BugSources {
  info(): Record<string, unknown>;
  /** The id of the player signed in: only to offer "Contact me", never in a report. */
  account(): string | undefined;
  /** The settings as they are, only for a report. */
  settings(): Record<string, unknown>;
  /** The flight log, where the build has it. */
  flight?: { meta(): FlightRecording['meta']; piece(last?: FlightPiece): FlightPiece };
}
let sources: BugSources | undefined;
export const bugSources = (from: BugSources) => { sources = from; };

/** The dialog is open: the game pauses. */
export const bugOpen = ref(false);
/** Something went wrong that the player may want to report: said beside the button. */
export const bugAlert = ref<Exclude<BugKind, 'bug'>>();
/** An error since the page opened, or since the last report: the button shows a dot. */
export const bugSeen = ref(false);
export const bugKind = ref<BugKind>('bug');
/** The picture taken as the dialog opened; undefined while it is made, null: none could be, 'none': not asked for. */
export const bugPicture = shallowRef<HTMLCanvasElement | null | 'none'>();

export function openBugReport(kind: BugKind = 'bug', pictured = true) {
  if (bugOpen.value || !BUG_REPORTS) return;
  bugKind.value = kind;
  bugPicture.value = pictured ? undefined : 'none';
  if (pictured) screenPicture().then((picture) => { bugPicture.value = picture; }, (err: unknown) => {
    logLine('warn', 'bug report: no picture', err);
    bugPicture.value = null;
  });
  bugAlert.value = undefined;
  bugOpen.value = true;
}

/** What the game says of itself, or why it says nothing: a broken game must not break its bug report. A plain copy: Vue's reactive objects cannot be stored. */
function told(what: (() => Record<string, unknown>) | undefined): Record<string, unknown> | string | undefined {
  return safely(() => what && JSON.parse(JSON.stringify(what())) as Record<string, unknown>);
}
function safely<T>(what: () => T): T | string {
  try { return what(); } catch (err) { return `could not be read: ${String(err)}`; }
}

function gpu(): string | undefined {
  const gl = document.createElement('canvas').getContext('webgl2'), info = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = gl && String(gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return name ?? undefined;
}

function device(): Record<string, unknown> {
  const heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
  return {
    page: `${location.pathname}${location.search}`.slice(0, 500), openFor: `${Math.round(performance.now() / 1000)} s`, language: navigator.language,
    window: `${innerWidth} × ${innerHeight} at ${devicePixelRatio}`, screen: `${screen.width} × ${screen.height}`, touchPoints: navigator.maxTouchPoints,
    cores: navigator.hardwareConcurrency, memoryGb: deviceMemory(), heapMb: heap && Math.round(heap / 1e6), online: navigator.onLine, secure: isSecureContext, gpu: gpu(),
  };
}

/** Files that did not come, as far as the browser tells. */
const failedFiles = () => (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
  .filter((e) => e.responseStatus >= 400).slice(-50).map((e) => `${e.responseStatus} ${e.name.replace(location.origin, '').slice(0, 200)}`);

interface DevState { changes: string; [more: string]: unknown }
/** On a dev server: the copy of the repo, and its code not committed (devState.ts). */
async function devState(): Promise<DevState | undefined> {
  if (!import.meta.env.DEV) return undefined;
  try {
    return await (await fetch('/dev-state', { signal: AbortSignal.timeout(5000) })).json() as DevState;
  } catch { return undefined; }
}

const RECENT_MS = 15 * 60_000;
/** The page that died, or else the last one here before this: a reload is what people do first when a game goes wrong. */
async function pageBefore(): Promise<PageRecord | undefined> {
  const others = (await all('pages')).filter((p) => p.id !== pageId), live = livePages();
  return others.find((p) => p.id === crashedPage())
    ?? others.filter((p) => !live.includes(p.id) && Date.now() - p.at < RECENT_MS).sort((a, b) => b.at - a.at)[0];
}

const asText = (text: string) => new Blob([text], { type: 'text/plain' });
const asJson = (value: unknown) => new Blob([JSON.stringify(value)], { type: 'application/json' });

/** Who is signed in, if anybody. */
export const bugAccount = () => sources?.account();
/** Whether this build records flights: else there is none to send. */
export const recordsFlights = () => !!sources?.flight;

/** The game as it is now, for a report begun now: the log and the flight too, which the player may still leave out. */
export async function gatherMoment(): Promise<Moment> {
  const files: Moment['files'] = {}, at = Date.now();
  files.log = asText(pageLog.text());
  const flight = sources?.flight, now = safely(() => (flight ? joinPieces([flight.piece()], flight.meta()) : undefined));
  if (typeof now === 'object' && now.samples.length) files.flight = asJson(now);
  const state = { game: told(sources?.info), device: safely(device), failedFiles: safely(failedFiles) }, settings = told(sources?.settings);
  const [dev, before] = await Promise.all([devState(), pageBefore().catch(() => undefined)]);
  if (dev?.changes) files.changes = asText(dev.changes);
  if (before) {
    files.previous = asText(await logOf(before.id).catch(() => undefined) ?? '');
    const flown = before.flightMeta ? joinPieces(await piecesOf(before.id).catch(() => []), before.flightMeta) : undefined;
    if (flown?.samples.length) files.previousFlight = asJson(flown);
  }
  // The log's characters may take more bytes than counted.
  for (const name of BUG_FILE_NAMES) if ((files[name]?.size ?? 0) > BUG_FILES[name].bytes) delete files[name];
  return {
    files,
    report: {
      v: BUG_REPORT_VERSION, id: bugId(new Date(at), crypto.getRandomValues(new Uint8Array(5))), kind: bugKind.value, at, appVersion: __APP_VERSION__,
      stage: import.meta.env.MODE, runtime: runtime(), browser: browserSummary(), installId: telemetryInstallId() ?? undefined,
      info: {
        ...state, ...(dev && { repo: { ...dev, changes: undefined } }),
        ...(before && { pageBefore: { ...before.info, opened: new Date(before.opened).toISOString(), lastSeen: new Date(before.at).toISOString(), died: before.id === crashedPage() } }),
        settings,
      },
    },
  };
}

/** The draft as it is sent: only what the player leaves in. */
async function finished({ id, text, pictures, added, along, contactFor, moment }: Draft): Promise<Unsent> {
  const files: Unsent['files'] = { ...moment.files }, shown = pictures.filter((p) => p.send).slice(0, BUG_PICTURES.length);
  if (!along.log) { delete files.log; delete files.previous; }
  if (!along.flight) { delete files.flight; delete files.previousFlight; }
  await Promise.all(shown.map(async (picture, i) => { files[BUG_PICTURES[i]] = await withLines(picture); }));
  added.slice(0, BUG_ADDED.length).forEach(({ blob }, i) => { files[BUG_ADDED[i]] = blob; });
  const info: Record<string, unknown> = {
    ...moment.report.info,
    ...(shown.length && { pictures: Object.fromEntries(shown.map(({ at }, i) => [BUG_PICTURES[i], new Date(at).toISOString()])) }),
    ...(added.length && { added: Object.fromEntries(added.map(({ name }, i) => [BUG_ADDED[i], name.slice(0, 200)])) }),
    ...(!(along.flight && along.log) && { leftOut: [!along.flight && 'flight', !along.log && 'log'].filter(Boolean) }),
  };
  if (JSON.stringify(info).length > BUG_LIMITS.info) info.settings = 'left out: too large';
  // All together may be too many bytes: the least needed goes first.
  for (const name of ['previousFlight', 'changes', 'previous', 'flight'] as const) {
    if (Object.values(files).reduce((sum, blob) => sum + (blob?.size ?? 0), 0) > BUG_LIMITS.bytes - 200_000) delete files[name];
  }
  return { id, report: { ...moment.report, description: text.trim().slice(0, BUG_LIMITS.description), info }, files, contactFor };
}

/** refused: this report will never be taken; later: no answer, or the server cannot take it now. */
async function send({ report, files, contactFor }: Unsent): Promise<'sent' | 'later' | 'refused'> {
  const contact = await goesWithAccount(contactFor, fetchSession);
  if (contact === undefined) return 'later';
  const form = new FormData();
  form.set('report', JSON.stringify(contact ? { ...report, contact } : report));
  for (const [name, blob] of Object.entries(files) as [BugFile, Blob | undefined][]) if (blob) form.set(name, blob);
  try {
    const post: RequestInit = { method: 'POST', body: form, signal: AbortSignal.timeout(90_000) };
    // Without "Contact me" the server is not even told who is signed in.
    const { ok, status } = await (contact ? apiSession(`${API}/v1/bugs`, post) : fetch(`${API}/v1/bugs`, { ...post, credentials: 'omit' }));
    if (ok) return 'sent';
    logLine('warn', `bug report ${report.id}: the server says ${status}`);
    return status === 400 || status === 413 ? 'refused' : 'later'; // 404: a server from before bug reports
  } catch (err) {
    logLine('warn', `bug report ${report.id}: not sent`, err);
    return 'later';
  }
}

/** sending: kept here and on its way; kept: it goes later. */
export interface BugResult { id: string; how: 'sending' | 'sent' | 'kept' | 'failed' }

const UNSENT_MOST = 10;
/**
 * Keeps the report here, sends it, and forgets it once the server has it: a page closed or gone while it is on its way
 * loses nothing. The server takes one that comes twice for the same. `tell` hears 'sending' as soon as it is kept, so that
 * nobody waits for the network (a server that does not answer takes 20 s to give up on), and then how it went.
 * saved: it is among the drafts, and goes from there; one the server refuses comes back.
 */
export async function sendBugReport(draft: Draft, saved: boolean, tell: (result: BugResult) => void) {
  const made = await finished(draft), { id } = made;
  const kept = await put('outbox', made).then(() => true, (err: unknown) => {
    logLine('warn', `bug report ${id}: not kept`, err); // storage blocked or full
    return false;
  });
  if (kept) {
    if (saved) await remove('drafts', id).catch(ignore);
    tell({ id, how: 'sending' });
  }
  const how = await send(made);
  if (how === 'later') {
    if (kept) tryAgain();
    return tell({ id, how: kept ? 'kept' : 'failed' });
  }
  if (saved && kept && how === 'refused') await put('drafts', draft).catch(ignore);
  if (saved && !kept && how === 'sent') await remove('drafts', id).catch(ignore);
  if (kept) await remove('outbox', id).catch(ignore);
  if (how === 'sent') bugSeen.value = false;
  tell({ id, how: how === 'sent' ? 'sent' : 'failed' });
}

/** How many went, wait here to go by themselves, and are drafts still: refused, or no room for more that wait. */
export interface DraftsSent { sent: number; kept: number; stayed: number }
/** One after the other: once the server does not take one, the others wait with it. */
export async function sendDrafts(drafts: readonly Draft[]): Promise<DraftsSent> {
  const went = { sent: 0, kept: 0, stayed: 0 }, waiting = (await all('outbox').catch(() => [])).length;
  for (const draft of drafts) {
    const told: BugResult['how'][] = [];
    if (waiting + went.kept < UNSENT_MOST) {
      if (went.kept) told.push(await keepForLater(draft));
      else await sendBugReport(draft, true, ({ how }) => { told.push(how); }).catch((err: unknown) => { logLine('warn', `bug report ${draft.id}: not sent`, err); });
    }
    const how = told.at(-1);
    went[how === 'sent' || how === 'kept' ? how : 'stayed']++;
  }
  return went;
}
async function keepForLater(draft: Draft): Promise<'kept' | 'failed'> {
  try {
    await put('outbox', await finished(draft));
    await remove('drafts', draft.id);
    return 'kept';
  } catch { return 'failed'; }
}

const ignore = () => { /* no storage: nothing is kept */ };

/** Between tries while a report waits: twice as long each time. With none waiting, nothing runs. */
const RETRY_MS = 30_000, RETRY_MOST_MS = 10 * 60_000;
let retry: ReturnType<typeof setTimeout> | undefined, wait = RETRY_MS;
function tryAgain() {
  clearTimeout(retry);
  retry = setTimeout(() => { sendUnsent().catch(ignore); }, wait);
  wait = Math.min(RETRY_MOST_MS, wait * 2);
}

let sending = false;
async function sendUnsent() {
  if (sending || navigator.onLine === false) return; // 'online' asks again
  sending = true;
  try {
    const waiting = (await all('outbox')).sort((a, b) => a.report.at - b.report.at);
    for (const old of waiting.splice(0, Math.max(0, waiting.length - UNSENT_MOST))) await remove('outbox', old.id);
    for (const unsent of waiting) {
      if (await send(unsent) === 'later') return tryAgain();
      await remove('outbox', unsent.id);
    }
    wait = RETRY_MS;
  } finally { sending = false; }
}

const KEEP_MS = 5000, DAY = 86_400_000;
/** Pieces of the flight kept: over three minutes, which is what a recording holds. */
const PIECES = 40;

/** Every few seconds, what the next page would need to say how this one died. */
function keepRecord() {
  const opened = Date.now();
  let logged = -1, piece: FlightPiece | undefined, n = 0, busy = false, failed = 0;
  const keep = async () => { // never fails: it counts its failures and gives up
    if (busy || failed > 3) return;
    busy = true;
    try {
      const flight = sources?.flight, next = flight?.piece(piece), flown = !!next?.samples.length;
      const news = logged !== pageLog.count;
      if (news) {
        logged = pageLog.count;
        await put('logs', { id: pageId, log: pageLog.text() });
      }
      if (flown || news) {
        const info = told(sources?.info);
        await put('pages', { id: pageId, opened, at: Date.now(), info: typeof info === 'object' ? info : { game: info }, flightMeta: flight?.meta() });
      }
      if (flown) {
        piece = next;
        await put('flights', { ...next, page: pageId, n: ++n });
        if (n > PIECES) await removePieces(pageId, n - PIECES);
      }
    } catch (err) {
      if (!failed++) logLine('warn', 'bug report: this page keeps no record', err);
    } finally { busy = false; }
  };
  setInterval(() => { if (!document.hidden) keep().catch(ignore); }, KEEP_MS);
  addEventListener('pagehide', () => { keep().catch(ignore); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) keep().catch(ignore); });
}

async function forgetOldPages() {
  for (const page of await all('pages')) {
    if (page.id === pageId || Date.now() - page.at < DAY) continue;
    await removePieces(page.id);
    await remove('logs', page.id);
    await remove('pages', page.id);
  }
}

/** Before the game starts, so that its first errors count. */
export function startBugReports() {
  if (!BUG_REPORTS) return;
  onReported(({ level, code }) => {
    if (level === 'warning') return;
    bugSeen.value = true;
    if (level === 'fatal') bugAlert.value = code === 'crash' ? 'crash' : 'fatal';
  });
  keepRecord();
  forgetOldPages().catch(ignore);
  sendUnsent().catch(ignore);
  addEventListener('online', () => {
    wait = RETRY_MS;
    sendUnsent().catch(ignore);
  });
  // First on the window, so that typing a report never flies the aircraft or works a menu. A key let go still passes: it was pressed before.
  addEventListener('keydown', (e) => {
    if (e.code === 'F9' && !e.repeat) {
      e.preventDefault();
      openBugReport();
    }
    if (!bugOpen.value) return;
    e.stopImmediatePropagation();
    bugKeys.value?.(e);
  }, true);
}
/** The dialog's own keys. */
export const bugKeys = shallowRef<(e: KeyboardEvent) => void>();
