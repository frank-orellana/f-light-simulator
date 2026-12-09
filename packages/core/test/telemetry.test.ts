import { test } from 'node:test';
import assert from 'node:assert/strict';
import { controllerKey } from '../src/controllerInfo.ts';
import { layoutOf, validateBatch, LIMITS } from '../src/telemetry.ts';
import { defaultProfile, migrateProfile } from '../src/profile.ts';

const installId = '3f2c1a9e-8b7d-4c6e-9f10-112233445566';
const seen = {
  type: 'controller_seen', at: 1, key: 'e502:bbab', id: 'e502-bbab-Unknown Gamepad',
  vendorId: 'e502', productId: 'bbab', detectedType: 'radio',
};
const batch = (events: unknown[]) => ({ v: 1, installId, appVersion: '0.2.0', events });

test('controller keys use USB ids when present, else the id', () => {
  assert.equal(controllerKey('1209-4f54-Radiomaster Pocket Joystick'), '1209:4f54');
  assert.equal(controllerKey('X (STANDARD GAMEPAD Vendor: 045e Product: 028e)'), '045e:028e');
  assert.equal(controllerKey('  DualSense   Wireless Controller '), 'DualSense Wireless Controller');
});

test('layout keeps channel and sign only', () => {
  const b = { channel: 2, rest: 0.1, min: -1, max: 1, sign: -1 as const };
  const layout = layoutOf({ roll: b, pitch: b, yaw: b, throttle: { ...b, channel: 0, sign: 1 } });
  assert.deepEqual(layout.throttle, { channel: 0, sign: 1 });
  assert.deepEqual(layout.roll, { channel: 2, sign: -1 });
  assert.equal('flightMode' in layout, false);
  assert.deepEqual(layoutOf({ roll: b, pitch: b, yaw: b, throttle: b, flightMode: { ...b, channel: 5 } }).flightMode,
    { channel: 5, sign: -1 });
});

test('layouts may bind aux controls, but only known ones', () => {
  const saved = (layout: unknown) => batch([{ type: 'controller_saved', at: 2, key: 'k', controllerType: 'radio', layout }]);
  assert.ok(validateBatch(saved({ flightMode: { channel: 5, sign: 1 } })).ok);
  assert.equal(validateBatch(saved({ bogus: { channel: 5, sign: 1 } })).ok, false);
  assert.equal(validateBatch(saved({ toString: { channel: 5, sign: 1 } })).ok, false);
});

test('accepts a valid batch and strips unknown fields', () => {
  const saved = {
    type: 'controller_saved', at: 2, key: 'e502:bbab', controllerType: 'radio', name: 'My E8',
    layout: { roll: { channel: 0, sign: 1, rest: 0 } }, extra: 'x',
  };
  const start = { type: 'session_start', at: 3, aircraft: 'cadet', mode: 'freeflight', locale: 'es', touch: false };
  const r = validateBatch(batch([{ ...seen, ip: '1.2.3.4' }, saved, start]));
  assert.ok(r.ok);
  assert.equal('ip' in r.batch.events[0], false);
  assert.deepEqual(r.batch.events[1], {
    type: 'controller_saved', at: 2, key: 'e502:bbab', controllerType: 'radio', name: 'My E8',
    layout: { roll: { channel: 0, sign: 1 } },
  });
});

test('accepts error reports with a level', () => {
  const error = {
    type: 'error', at: 4, level: 'fatal', code: 'shader_compile', message: 'syntax error',
    source: 'default', browser: 'Firefox 146 Android', gpu: 'Adreno (TM) 740', stack: 'x',
  };
  const r = validateBatch(batch([error]));
  assert.ok(r.ok);
  assert.equal('stack' in r.batch.events[0], false);
  assert.equal(validateBatch(batch([{ type: 'error', at: 4, level: 'error', code: 'c', message: 'm' }])).ok, true);
});

test('rejects malformed batches', () => {
  const bad = (b: unknown) => assert.equal(validateBatch(b).ok, false);
  bad(null);
  bad({ ...batch([seen]), v: 2 });
  bad({ ...batch([seen]), installId: 'not-a-uuid' });
  bad(batch([]));
  bad(batch(Array(LIMITS.events + 1).fill(seen)));
  bad(batch([{ ...seen, type: 'other' }]));
  bad(batch([{ ...seen, detectedType: 'toaster' }]));
  bad(batch([{ type: 'controller_saved', at: 1, key: 'k', controllerType: 'radio', name: 'x'.repeat(41) }]));
  bad(batch([{ type: 'controller_saved', at: 1, key: 'k', controllerType: 'radio', layout: { roll: { channel: -1, sign: 1 } } }]));
  const error = { type: 'error', at: 1, level: 'error', code: 'c', message: 'm' };
  bad(batch([{ ...error, level: 'panic' }]));
  bad(batch([{ ...error, message: '' }]));
  bad(batch([{ ...error, message: 'x'.repeat(LIMITS.message + 1) }]));
});

test('telemetry is on by default and kept from saved profiles', () => {
  assert.equal(defaultProfile().telemetry, true);
  assert.equal(migrateProfile({ ...defaultProfile(), telemetry: false }).telemetry, false);
  assert.equal(migrateProfile({ version: 2, controllers: {} }).telemetry, true);
});

test('accepts frame-rate reports, keeping known fields only', () => {
  const perf = {
    type: 'performance', at: 5, seconds: 120, fps: { avg: 55.2, min: 31, max: 61, extra: 1 }, slow: 0.01,
    preset: 'medium', autoPreset: true, radioScreen: 0.5, width: 720, height: 1280,
    browser: 'Chrome 140 Android', gpu: 'Mali-G52', cores: 8, memory: 4, userAgent: 'not kept',
  };
  const r = validateBatch(batch([perf]));
  assert.ok(r.ok);
  const { userAgent: _, ...kept } = perf;
  assert.deepEqual(r.batch.events[0], { ...kept, fps: { avg: 55.2, min: 31, max: 61 } });
  assert.equal(validateBatch(batch([{ ...perf, slow: 2 }])).ok, false);
  assert.equal(validateBatch(batch([{ ...perf, preset: 'ultra' }])).ok, false);
  assert.equal(validateBatch(batch([{ ...perf, fps: { avg: Infinity, min: 0, max: 0 } }])).ok, false);
});

test('frame-rate reports may break the cost down by view', () => {
  const ground = { seconds: 30, fps: 41.5, cpu: 12.1, draws: 591, triangles: 1329, gpu: 20.4, extra: 1 };
  const perf = {
    type: 'performance', at: 5, seconds: 60, fps: { avg: 50, min: 40, max: 60 }, slow: 0, preset: 'high',
    autoPreset: false, radioScreen: 0.5, width: 1280, height: 800, aircraft: 'tourer', shadows: 'all',
    scenery: 'high', views: { ground, cockpit: { seconds: 30, fps: 60, cpu: 9, draws: 400, triangles: 900 } },
  };
  const r = validateBatch(batch([perf]));
  assert.ok(r.ok);
  const { extra: _, ...kept } = ground;
  assert.deepEqual((r.batch.events[0] as { views: object }).views, { ground: kept, cockpit: perf.views.cockpit });
  assert.equal(validateBatch(batch([{ ...perf, shadows: 'ultra' }])).ok, false);
  assert.equal(validateBatch(batch([{ ...perf, views: { 'Not a view': ground } }])).ok, false);
  assert.equal(validateBatch(batch([{ ...perf, views: { ground: { ...ground, cpu: -1 } } }])).ok, false);
});
