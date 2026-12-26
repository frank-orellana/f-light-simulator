import type { App } from 'vue';
import { CRASH_KEYS } from '@f-light/core/telemetry';
import { logLine } from './bugLog';
import { reportError } from './telemetry';

const MAX_JSON = 4096; // characters of a thrown non-Error object worth keeping

/**
 * JSON of a thrown non-Error object, at most MAX_JSON characters. Written piece by piece
 * and stopped at the limit, so a huge object is never walked in full. If a value cannot be
 * serialised (a cycle, a throwing getter), what was written so far is kept.
 */
function boundedJson(value: object): string {
  let s = '';
  const open = new Set<object>(); // objects being written, to detect cycles
  const full = () => s.length >= MAX_JSON;
  const skipped = (v: unknown) => v === undefined || typeof v === 'function' || typeof v === 'symbol';

  const writeArray = (items: unknown[]) => {
    s += '[';
    for (let i = 0; i < items.length && !full(); i++) {
      if (i) s += ',';
      write(items[i]);
    }
    s += ']';
  };
  const writeObject = (obj: Record<string, unknown>) => {
    s += '{';
    let first = true;
    for (const key in obj) {
      if (full()) break;
      const item = Object.hasOwn(obj, key) ? obj[key] : undefined;
      if (skipped(item)) continue;
      s += `${first ? '' : ','}${JSON.stringify(key)}:`;
      first = false;
      write(item);
    }
    s += '}';
  };
  function write(v: unknown): void {
    if (full()) return;
    if (typeof v === 'string') { s += JSON.stringify(v.slice(0, MAX_JSON - s.length)); return; }
    if (typeof v === 'bigint') { s += String(v); return; }
    if (v === null || typeof v !== 'object') { s += skipped(v) ? 'null' : JSON.stringify(v); return; }
    if (open.has(v)) throw new Error('cycle');
    const toJSON = (v as { toJSON?: () => unknown }).toJSON;
    if (typeof toJSON === 'function') { write(toJSON.call(v)); return; } // e.g. Date
    open.add(v);
    if (Array.isArray(v)) writeArray(v);
    else writeObject(v as Record<string, unknown>);
    open.delete(v);
  }

  try {
    write(value);
  } catch {
    return `${s.slice(0, MAX_JSON)}… unserializable value`;
  }
  return s.length > MAX_JSON ? `${s.slice(0, MAX_JSON)}…` : s;
}

/** "Name: message" plus the top stack frames, with this site's origin removed to save space. */
export function describeError(err: unknown): string {
  if (!(err instanceof Error)) {
    // Promises can reject with anything; avoid "[object Object]".
    if (typeof err !== 'object' || err === null) return String(err as string);
    return boundedJson(err);
  }
  const head = `${err.name}: ${err.message}`;
  const frames = (err.stack ?? '').split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith(head)) // Chrome starts the stack with the message
    .slice(0, 4)
    .map((line) => line.replaceAll(location.origin, ''));
  return [head, ...frames].join('\n');
}

const fileName = (url: string) => url.split('?')[0].split('/').pop() || 'inline';

/** Reports errors nothing else caught: in Vue components, scripts and promises. */
export function installErrorReporting(app: App) {
  // Vue catches errors in components and handlers itself, so they never reach window.
  app.config.errorHandler = (err, _instance, info) => {
    reportError({ level: 'error', code: 'vue', message: describeError(err), source: info });
  };
  addEventListener('error', (e) => {
    // "Script error." with no details comes from other origins (e.g. extensions): nothing to debug.
    if (!e.error && !e.filename) return;
    reportError({
      level: 'error', code: 'uncaught', message: describeError(e.error ?? e.message),
      source: `${fileName(e.filename)}:${e.lineno}:${e.colno}`,
    });
  });
  addEventListener('unhandledrejection', (e) => {
    reportError({ level: 'error', code: 'unhandled_rejection', message: describeError(e.reason) });
  });
  watchForCrashes();
  crashCrumb(CRASH_KEYS.version, __APP_VERSION__);
}

/** window.crashReport (Chrome and Edge): kept by the browser and sent with a crash report. */
interface CrashReportContext {
  initialize(bytes: number): Promise<void> | void;
  set(key: string, value: string): void;
  delete(key: string): void;
}
const CRUMB_BYTES = 256; // the most one value may hold
let crumbs: Promise<CrashReportContext | undefined> | undefined;

/**
 * Leaves a breadcrumb (what the player was doing) that the browser sends with a crash report
 * if the page crashes: the screen, the aircraft, the map. Undefined removes it. A no-op in
 * browsers without the API, but for the page's own log (bugLog.ts).
 */
export function crashCrumb(key: string, value: string | undefined) {
  logLine('game', key, value ?? 'none');
  crumbs ??= (async () => {
    const api = (window as { crashReport?: CrashReportContext }).crashReport;
    if (!api) return undefined;
    await api.initialize(CRUMB_BYTES);
    return api;
  })().catch(() => undefined);
  crumbs.then((api) => {
    try {
      if (value === undefined) api?.delete(key);
      else api?.set(key, value.slice(0, CRUMB_BYTES));
    } catch { /* not initialized, or over the size */ }
  }).catch(() => { /* Crash breadcrumbs are best effort. */ });
}

/** This page, among those of the game that are or were open here. */
export const pageId = Math.random().toString(36).slice(2);
let crashed: string | undefined;
/** The page found to have died on screen, if one was. */
export const crashedPage = () => crashed;

const ALIVE_KEY = 'f-light.alive'; // page id -> last heartbeat, of pages open and on screen
const BEAT_MS = 5_000;
const STALE_MS = 30_000;
const OWN_KEY = 'f-light.page'; // this tab's page, for the one it is reloaded into
const UPDATE_KEY = 'f-light.update'; // the page and version that asked Android to update this app

const read = (): Record<string, number> => {
  try { return JSON.parse(localStorage.getItem(ALIVE_KEY) ?? '{}') as Record<string, number>; } catch { return {}; }
};
/** The pages of the game on screen now. */
export const livePages = () => Object.keys(read());

/** The app is to be updated: Android then ends this page on screen, which is no crash. */
export function expectUpdate() {
  try { localStorage.setItem(UPDATE_KEY, JSON.stringify({ page: pageId, version: __APP_VERSION__ })); } catch { /* storage blocked */ }
}

/**
 * A page that crashes (out of memory, a GPU driver fault) runs no more code, so it cannot say so.
 * Each page on screen writes a heartbeat instead and removes it when hidden or closed (a phone may
 * kill a hidden page; that is no crash). The next page to start finds a stale heartbeat: that page
 * died on screen, and is reported then. Other open pages keep theirs fresh, so they never count. A page
 * opened again right after finds one not stale yet: it looks again once it would be, and a tab that
 * is reloaded knows its own last page is gone.
 */
function watchForCrashes() {
  const id = pageId;
  const write = (all: Record<string, number>) => {
    try { localStorage.setItem(ALIVE_KEY, JSON.stringify(all)); } catch { /* storage blocked */ }
  };
  let own: string | null = null;
  try {
    const update = JSON.parse(localStorage.getItem(UPDATE_KEY) ?? 'null') as { page: string; version: string } | null;
    localStorage.removeItem(UPDATE_KEY);
    if (update && update.version !== __APP_VERSION__) { // the same: the player said no, so a page that died did crash
      const all = read();
      delete all[update.page];
      write(all);
    }
  } catch { /* storage blocked */ }
  try {
    // A tab opened as a copy of another has its page's id too, but is not a reload.
    if ((performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type === 'reload') own = sessionStorage.getItem(OWN_KEY);
    sessionStorage.setItem(OWN_KEY, id);
  } catch { /* storage blocked */ }
  const look = () => {
    const now = Date.now(), all = read();
    const dead = Object.entries(all).filter(([page, at]) => page !== id && (now - at > STALE_MS || page === own)).sort((a, b) => b[1] - a[1]);
    if (!dead.length) return;
    for (const [page] of dead) delete all[page];
    write(all);
    [[crashed]] = dead;
    reportError({ level: 'fatal', code: 'crash', message: `the last page stopped on screen without closing, about ${Math.round((now - dead[0][1]) / 60_000)} min ago` });
  };
  look();
  own = null;
  if (Object.keys(read()).length) setTimeout(look, STALE_MS + BEAT_MS);
  const beat = () => write({ ...read(), [id]: Date.now() });
  const gone = () => { const rest = read(); delete rest[id]; write(rest); };
  let timer: ReturnType<typeof setInterval> | undefined;
  const shown = () => {
    clearInterval(timer);
    if (document.hidden) { timer = undefined; gone(); return; }
    beat();
    timer = setInterval(beat, BEAT_MS);
  };
  document.addEventListener('visibilitychange', shown);
  addEventListener('pagehide', () => { clearInterval(timer); gone(); });
  addEventListener('pageshow', shown); // back from the back-forward cache
  shown();
}

/** A file the game goes on without (a model, trees, buildings): what is missing, and why. */
export function reportMissing(what: string, error: unknown): void {
  reportError({ level: 'warning', code: 'asset_load', message: describeError(error), source: what });
}

/** Record failures from background work whose caller cannot await it. */
export function reportAsyncError(error: unknown): void {
  reportError({
    level: 'error', code: 'async_operation', message: describeError(error),
    source: error instanceof Error ? error.stack?.split('\n')[1]?.trim() : undefined,
  });
}
