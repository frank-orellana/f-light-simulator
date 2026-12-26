import { test } from 'node:test';
import assert from 'node:assert/strict';
import { batchesToSend, holdEvents, OUTBOX, parseOutbox, REPORT_LEFT_MS, sortReports } from '../src/telemetryOutbox.ts';
import { LIMITS, type TelemetryEvent } from '../src/telemetry.ts';

const DAY = 24 * 60 * 60 * 1000;
const now = 100 * DAY;
const start = (at: number) => ({ type: 'session_start', at, aircraft: 'cadet', mode: 'freeflight', locale: 'en', touch: false }) as TelemetryEvent;
const error = (at: number) => ({ type: 'error', at, level: 'error', code: 'x', message: 'y' }) as TelemetryEvent;
const meta = { appVersion: '0.2.0' };
const total = (b: { events: unknown[] }[]) => b.reduce((n, x) => n + x.events.length, 0);

test('events held offline keep their app version, and go out in batches the server takes', () => {
  const held = holdEvents([], Array.from({ length: 120 }, (_, i) => start(now - i)), meta, now);
  assert.deepEqual(held.map((b) => b.appVersion), ['0.2.0']);
  const batches = batchesToSend(holdEvents(held, [error(now)], { appVersion: '0.3.0' }, now), now);
  assert.deepEqual(batches.map((b) => b.events.length), [LIMITS.events, LIMITS.events, 20, 1]);
  assert.equal(batches.at(-1)!.appVersion, '0.3.0');
  assert.ok(batches.every((b) => b.events.length <= LIMITS.events));
});

test('the outbox drops events older than a week', () => {
  const held = holdEvents([], [start(now - 8 * DAY), start(now - DAY)], meta, now);
  assert.equal(total(held), 1);
  assert.deepEqual(batchesToSend(held, now + 7 * DAY), []);
});

test('a full outbox drops the oldest events first, and errors last', () => {
  const errors = Array.from({ length: 10 }, (_, i) => error(now - 1000 + i));
  const starts = Array.from({ length: OUTBOX.events }, (_, i) => start(now - 500 + i));
  const held = holdEvents([], [...errors, ...starts], meta, now);
  assert.equal(total(held), OUTBOX.events);
  const kept = held.flatMap((b) => b.events);
  assert.equal(kept.filter((e) => e.type === 'error').length, 10);
  assert.equal(kept.at(-1)!.at, now - 500 + OUTBOX.events - 1); // the newest stays
  const allErrors = holdEvents([], Array.from({ length: OUTBOX.events + 5 }, (_, i) => error(now - 300 + i)), meta, now);
  assert.equal(allErrors[0].events[0].at, now - 300 + 5);
});

test('corrupt entries cannot block valid reports or override the sending identity', () => {
  const held = parseOutbox([{ ...meta, runtime: 'electron', installId: 'old', v: 99,
    events: [null, { type: 'error', at: now }, start(now)] }]);
  assert.deepEqual(batchesToSend(held, now), [{ ...meta, runtime: 'electron', events: [start(now)] }]);
});

test('a stored outbox that is not one reads as empty', () => {
  assert.deepEqual(parseOutbox(null), []);
  assert.deepEqual(parseOutbox({ events: [] }), []);
  assert.deepEqual(parseOutbox([{ appVersion: 1, events: [] }, { appVersion: '0.2.0', events: [] }]), [{ appVersion: '0.2.0', events: [] }]);
});

test('a flight report is sent for a page that died, never for one still flying', () => {
  const kept = (savedAt: number) => ({ ...meta, events: [start(savedAt)], savedAt });
  const { flying, left } = sortReports({
    own: kept(now - DAY), other: kept(now - 30_000), dead: kept(now - REPORT_LEFT_MS), ahead: kept(now + DAY),
    broken: { savedAt: now }, none: null,
  }, 'own', now);
  assert.deepEqual(Object.keys(flying), ['own', 'other']);
  assert.deepEqual(left.map((b) => b.events[0].at), [now - REPORT_LEFT_MS, now + DAY]);
  assert.ok(left.every((b) => !('savedAt' in b))); // batches as the server takes them
  for (const bad of [null, 'x', [], 3]) assert.deepEqual(sortReports(bad, 'own', now), { flying: {}, left: [] });
});
