import type { App } from 'vue';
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
}
