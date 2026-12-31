import {
  browserSummaryOf, invalidField, LIMITS, TELEMETRY_VERSION, validEvent, type ErrorLevel, type TelemetryBatch, type TelemetryEvent,
} from '@f-light/core/telemetry';
import { batchesToSend, holdEvents, parseOutbox, sortReports, type HeldBatch, type KeptReports } from '@f-light/core/telemetryOutbox';
import { API } from './api';
import { logLine } from './bugLog';
import { debug, debugLog, errorLog } from './debug';
import { runtime } from './runtime';

// Anonymous usage telemetry. A no-op without VITE_API_URL, when the player opts out, or while they must be asked first
// (app/useUsageReports.ts decides). Nothing is kept on the device either until it is on.
// Events are queued and sent every 30 s and when the page is hidden (errors at once),
// as text/plain, so the browser sends no CORS preflight.

type NewEvent = TelemetryEvent extends infer E ? (E extends TelemetryEvent ? Omit<E, 'at'> : never) : never;

const INSTALL_KEY = 'f-light.install';
const SEEN_KEY = 'f-light.seen'; // controller key -> last controller_seen time
const OUTBOX_KEY = 'f-light.telemetry-outbox';
const FLIGHTS_KEY = 'f-light.telemetry-flights';
const DAY = 24 * 60 * 60 * 1000;

let enabled = false;
// Until it is known whether reports may go, events wait in the queue, in memory only (e.g. an
// error while loading the profile), and are dropped if telemetry turns out to be off.
let decided = false;
let queue: TelemetryEvent[] = [];
let timer: ReturnType<typeof setInterval> | undefined;

function storage<T>(key: string, fallback: T): { get(): T; set(v: T): void } {
  return {
    get() {
      try { return (JSON.parse(localStorage.getItem(key) ?? 'null') as T | null) ?? fallback; } catch { return fallback; }
    },
    set(v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage blocked */ } },
  };
}

/** Random v4 UUID. getRandomValues works over plain http too (phone on the LAN). */
function uuid() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const installStore = storage<string | null>(INSTALL_KEY, null);
let installId = installStore.get();
/** This browser had not sent anything when the page opened: a first visit. */
export const newInstall = !installId;
function getInstallId() {
  if (!installId) { installId = uuid(); installStore.set(installId); }
  return installId;
}

/** Returns the browser's telemetry install ID when telemetry is on (null when opted out). */
export function telemetryInstallId(): string | null {
  return enabled ? getInstallId() : null;
}

// Events that could not go (offline, or the browser refused the beacon) wait here, across
// reloads, and go first the next time the device is online (core telemetryOutbox.ts).
const outbox = storage<unknown>(OUTBOX_KEY, []);

// The report of the flight under way, one copy per page: were the page to die, the next sends it.
const flights = storage<unknown>(FLIGHTS_KEY, {});
const page = Math.random().toString(36).slice(2);
let flightKept = false;

const meta = () => ({ appVersion: __APP_VERSION__, runtime: runtime() });

/** Writes this page's report over its last one, or takes it away once its flight is reported with track(). */
export function keepReport(event: NewEvent | null) {
  if (!enabled || (!event && !flightKept)) return;
  const at = Date.now(), { [page]: _last, ...others } = (flights.get() ?? {}) as KeptReports;
  flightKept = !!event;
  flights.set(event ? { ...others, [page]: { ...meta(), events: [{ ...event, at }], savedAt: at } } : others);
}

/** Says that this page still flies, and moves what dead pages left to the outbox. */
function checkFlights() {
  if (!enabled) return;
  const now = Date.now(), { flying, left } = sortReports(flights.get(), page, now);
  if (!flightKept && !left.length) return;
  if (flying[page]) flying[page].savedAt = now;
  flights.set(flying);
  if (left.length) outbox.set(left.reduce((held, { events, ...of }) => holdEvents(held, events, of, now), parseOutbox(outbox.get())));
}

/**
 * Sends one batch; false when it surely did not go. While the page stays, one that finds no server is held again; as it
 * goes, only sendBeacon still sends, which does not say. It throws on the desktop app's own address (app:), whose page stays when hidden.
 */
function send(held: HeldBatch, id: string) {
  const batch: TelemetryBatch = { v: TELEMETRY_VERSION, installId: id, ...held };
  const url = `${API}/v1/events`;
  const body = new Blob([JSON.stringify(batch)], { type: 'text/plain' });
  let accepted = navigator.onLine !== false;
  if (accepted && document.hidden && /^https?:/.test(new URL(url, location.href).protocol)) accepted = navigator.sendBeacon?.(url, body) ?? false;
  // no-cors: the answer is not read, only whether there was one.
  else if (accepted) fetch(url, { method: 'POST', body, mode: 'no-cors', keepalive: true }).catch(() => {
    debugLog('telemetry: no answer, held', { url });
    if (enabled) outbox.set(holdEvents(parseOutbox(outbox.get()), held.events, held, Date.now()));
  });
  debugLog(`telemetry: ${accepted ? 'sent' : 'held'} ${batch.events.length} event(s) → ${url}`, { accepted, batch });
  return accepted;
}

function flush() {
  if (!enabled || !API) return;
  const held = parseOutbox(outbox.get());
  if (queue.length === 0 && held.length === 0) return;
  const id = getInstallId();
  const now = Date.now();
  let left: HeldBatch[] = [];
  const waiting = [...batchesToSend(held, now), ...batchesToSend([{ ...meta(), events: queue.splice(0) }], now)];
  for (const batch of waiting) {
    // Once one fails, the rest wait too: the device is most likely offline.
    const { events, ...batchMeta } = batch;
    if (left.length || !send(batch, id)) left = holdEvents(left, events, batchMeta, now);
  }
  if (held.length || left.length) outbox.set(left);
}

const onVisibility = () => { if (document.hidden) flush(); };

/** Failures go at once: what broke may take the page with it before the next send. */
const urgent = (e: TelemetryEvent) => e.type === 'error' && e.level !== 'warning';

/** keepHeld: off only until the next start, so what an earlier one could not send stays, unsent. */
export function setTelemetryEnabled(on: boolean, keepHeld = false) {
  enabled = on && !!API;
  const waited = !decided;
  decided = true;
  let state = 'on';
  if (!API) state = 'off (no VITE_API_URL)';
  else if (!on) state = keepHeld ? 'off until the next start (country unknown)' : 'off (opted out, or not asked yet)';
  // installId may still be null: it is only created when something is sent.
  debugLog(`telemetry: ${state}`, { endpoint: API ?? null, installId });
  if (!enabled) {
    queue = [];
    if (!keepHeld) {
      outbox.set([]);
      flights.set({});
    }
    flightKept = false;
    if (timer) {
      clearInterval(timer);
      timer = undefined;
      removeEventListener('pagehide', flush);
      removeEventListener('online', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    }
    return;
  }
  if (waited) queue = queue.filter((e) => !seenToday(e));
  if (!timer) {
    checkFlights();
    timer = setInterval(() => { checkFlights(); flush(); }, debug || import.meta.env.DEV ? 5_000 : 30_000);
    addEventListener('pagehide', flush);
    addEventListener('online', flush);
    document.addEventListener('visibilitychange', onVisibility);
  }
  if (queue.some(urgent)) flush(); // they waited for the player's choice
}

/** Once per controller per day per install is enough to count users. */
function seenToday(e: TelemetryEvent) {
  if (e.type !== 'controller_seen') return false;
  const seen = storage<Record<string, number>>(SEEN_KEY, {});
  const all = seen.get();
  if (Date.now() - (all[e.key] ?? 0) < DAY) {
    debugLog(`telemetry: ${e.type} (skipped: already sent today)`, e);
    return true;
  }
  seen.set({ ...all, [e.key]: Date.now() });
  return false;
}

const clip = (s: string | undefined, max: number) => s?.slice(0, max);

export function track(event: NewEvent) {
  if (event.type !== 'error') logLine('event', event); // errors are in the console
  if (decided && !enabled && !debug) return;
  const e = { ...event, at: Date.now() };
  if (e.type === 'controller_saved') e.name = clip(e.name, LIMITS.name);
  if (e.type === 'controller_seen') e.id = clip(e.id, LIMITS.id)!;
  if (e.type === 'model_load') e.gpu = clip(e.gpu, LIMITS.id);
  if (e.type === 'error') {
    e.code = clip(e.code, LIMITS.text)!;
    e.message = clip(e.message.trim(), LIMITS.message) || '(no message)';
    e.source = clip(e.source, LIMITS.text);
    e.gpu = clip(e.gpu, LIMITS.id);
  }
  const { type } = e;
  if (!validEvent(e)) {
    // The server would refuse everything sent with it, errors too: only this one is dropped.
    errorLog(`telemetry: not a valid event: ${type}, ${invalidField(e)}`, e);
    if (type !== 'error') reportError({ level: 'warning', code: 'telemetry_event', message: 'an event the server would refuse', source: type });
    return;
  }
  if (decided && !enabled) {
    debugLog(`telemetry: ${e.type} (not sent: telemetry off)`, e);
    return;
  }
  if (decided && seenToday(e)) return;
  queue.push(e);
  debugLog(`telemetry: ${e.type} (queued)`, e);
  if (urgent(e)) flush();
}

/** Coarse browser and OS, e.g. "Firefox 146 Android". The full user agent is never sent. */
export const browserSummary = () => browserSummaryOf(navigator.userAgent, navigator.maxTouchPoints);

type Reported = Parameters<typeof reportError>[0];
let hear: ((error: Reported) => void) | undefined;
/** Tells of each error reported, telemetry on or off (platform/bugReport.ts). */
export const onReported = (listener: (error: Reported) => void) => { hear = listener; };

const reported = new Set<string>();
const MAX_REPORTS = 20; // per page load, in case many different errors pile up

/**
 * Logs an error to the console and, with telemetry on, reports it once per page load
 * (per level, code and source), so a failure repeated every frame sends one report.
 */
export function reportError(error: {
  level: ErrorLevel; code: string; message: string; source?: string; gpu?: string;
}) {
  errorLog(`${error.level}: ${error.code}`, error);
  const once = `${error.level}|${error.code}|${error.source ?? ''}`;
  if (reported.has(once) || reported.size >= MAX_REPORTS) return;
  reported.add(once);
  hear?.(error);
  track({ type: 'error', ...error, browser: browserSummary() });
}


/** A new player on a shared device must not reuse the last account's linked install. */
export function resetTelemetryInstall() {
  queue = [];
  outbox.set([]);
  flights.set({});
  flightKept = false;
  installId = null;
  installStore.set(null);
}

/** Takes away what an earlier version kept for a player who was never asked: none of it is sent, whatever they answer. */
export function forgetTelemetry() {
  resetTelemetryInstall();
  try { for (const key of [INSTALL_KEY, SEEN_KEY, OUTBOX_KEY, FLIGHTS_KEY]) localStorage.removeItem(key); } catch { /* storage blocked */ }
}
