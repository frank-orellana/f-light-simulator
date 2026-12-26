// Telemetry kept while the device is offline, to send once it is back: plain lists in and out,
// so the web client only stores and sends them. Errors come first when there is no room, since
// they are what a beta needs most; the oldest of a kind go first.
import { LIMITS, validEvent, type TelemetryBatch, type TelemetryEvent } from './telemetry.ts';
import { isRuntime } from './runtime.ts';

/**
 * events: at most this many kept, under the server's 300 per install per 10 minutes, so a full
 * outbox goes out in one go. maxAgeMs: older events are dropped (a phone offline for weeks).
 */
export const OUTBOX = { events: 200, maxAgeMs: 7 * 24 * 60 * 60 * 1000 };

/** A batch waiting to be sent, without its install ID: the ID is added when it goes. */
export type HeldBatch = Omit<TelemetryBatch, 'v' | 'installId'>;

const count = (held: HeldBatch[]) => held.reduce((n, b) => n + b.events.length, 0);

/** The outbox with these events added, too old ones dropped and the rest within OUTBOX.events. */
export function holdEvents(
  held: HeldBatch[], events: TelemetryEvent[], meta: Omit<HeldBatch, 'events'>, now: number,
): HeldBatch[] {
  const fresh = (e: TelemetryEvent) => now - e.at <= OUTBOX.maxAgeMs;
  let out = [...held, { ...meta, events }]
    .map((b) => ({ ...b, events: b.events.filter(fresh) }));
  let extra = count(out) - OUTBOX.events;
  // Drop the oldest events that are not errors first, then the oldest errors.
  for (const keepErrors of [true, false]) {
    if (extra <= 0) break;
    out = out.map((b) => ({
      ...b,
      events: b.events.filter((e) => {
        if (extra <= 0 || (keepErrors && e.type === 'error')) return true;
        extra--;
        return false;
      }),
    }));
  }
  return out.filter((b) => b.events.length > 0);
}

/** The held events as batches the server takes (LIMITS.events each), still-fresh ones only. */
export function batchesToSend(held: HeldBatch[], now: number): HeldBatch[] {
  const batches: HeldBatch[] = [];
  for (const b of holdEvents(held, [], { appVersion: '' }, now)) {
    for (let i = 0; i < b.events.length; i += LIMITS.events) {
      batches.push({ ...b, events: b.events.slice(i, i + LIMITS.events) });
    }
  }
  return batches;
}

/** A stored outbox read back: anything that is not a list of held batches counts as empty. */
export function parseOutbox(value: unknown): HeldBatch[] {
  if (!Array.isArray(value)) return [];
  const batches: HeldBatch[] = [];
  for (const b of value) {
    if (!b || typeof b.appVersion !== 'string' || !b.appVersion || b.appVersion.length > LIMITS.version || !Array.isArray(b.events)) continue;
    // Never let stored fields override the current install ID or wire version.
    batches.push({
      appVersion: b.appVersion, events: b.events.filter(validEvent),
      ...(isRuntime(b.runtime) ? { runtime: b.runtime } : {}),
    });
  }
  return batches;
}
