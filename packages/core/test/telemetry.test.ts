import { test } from 'node:test';
import assert from 'node:assert/strict';
import { controllerKey } from '../src/controllerInfo.ts';
import { browserSummaryOf, crashReportsToBatch, invalidField, layoutOf, validateBatch, BROWSER_REPORT_INSTALL, LIMITS } from '../src/telemetry.ts';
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

test('layout keeps channel, sign and a rounded rest, not the range', () => {
  const b = { channel: 2, rest: 0.13, min: -1, max: 1, sign: -1 as const };
  const layout = layoutOf({ roll: b, pitch: b, yaw: b, throttle: { ...b, channel: 0, sign: 1 } });
  assert.deepEqual(layout.throttle, { channel: 0, sign: 1, rest: 0.1 });
  assert.deepEqual(layout.roll, { channel: 2, sign: -1, rest: 0.1 });
  assert.equal('flightMode' in layout, false);
  assert.deepEqual(layoutOf({ roll: b, pitch: b, yaw: b, throttle: b, flightMode: { ...b, channel: 5, step: true } }).flightMode,
    { channel: 5, sign: -1, rest: 0.1, step: true });
});

test('layout tells d-pads, split controls and stepping buttons apart', () => {
  const hat = { channel: 9, rest: 9 / 7, min: -1, max: 1, sign: 1 as const, hat: 'x' as const };
  const right = { channel: 4, rest: 0, min: 0, max: 1, sign: 1 as const };
  const pair = { ...right, opposite: { ...right, channel: 5 } };
  const layout = layoutOf({ roll: pair, pitch: hat, yaw: hat, throttle: right });
  assert.deepEqual(layout.yaw, { channel: 9, sign: 1, rest: 1.3, hat: 'x' });
  assert.deepEqual(layout.roll, { channel: 4, sign: 1, rest: 0, opposite: { channel: 5, sign: 1, rest: 0 } });
  const r = validateBatch(batch([{
    type: 'controller_saved', at: 2, key: '046d:c262', controllerType: 'gamepad', layout,
    id: 'G920 Driving Force Racing Wheel (Vendor: 046d Product: c262)', browser: 'Chrome 140 Windows',
    standard: false, axes: 10, buttons: 17,
  }]));
  assert.ok(r.ok);
  assert.deepEqual((r.batch.events[0] as { layout: unknown }).layout, layout);
  assert.equal((r.batch.events[0] as { browser: string }).browser, 'Chrome 140 Windows');
  assert.equal(validateBatch(batch([{ type: 'controller_saved', at: 2, key: 'k', controllerType: 'gamepad',
    layout: { yaw: { ...layout.yaw, hat: 'z' } } }])).ok, false);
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
    layout: { roll: { channel: 0, sign: 1, rest: 0 } },
  });
});

test('skips events of unknown types, counting them; a bad known one fails the batch', () => {
  const r = validateBatch(batch([{ type: 'newer_thing', at: 1 }, seen, { type: 'newer_thing', at: 2 },
    { type: 'Not A Type!', at: 3 }, { type: 'constructor', at: 4 }, 'junk']));
  assert.ok(r.ok);
  assert.deepEqual(r.batch.events.map((e) => e.type), ['controller_seen']);
  assert.deepEqual(r.skipped, { newer_thing: 2, '(other)': 2, constructor: 1 });
  const none = validateBatch(batch([{ type: 'newer_thing', at: 1 }]));
  assert.ok(none.ok);
  assert.equal(none.batch.events.length, 0);
  const bad = validateBatch(batch([{ type: 'newer_thing', at: 1 }, { ...seen, vendorId: 'nope' }]));
  assert.deepEqual(bad, { ok: false, error: 'event 1' });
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
  assert.equal(validateBatch(batch([{ ...perf, preset: 'best' }])).ok, false);
  assert.equal(validateBatch(batch([{ ...perf, fps: { avg: Infinity, min: 0, max: 0 } }])).ok, false);
  const hot = validateBatch(batch([{ ...perf, heat: { battery: 41.5, near: 1.05, chip: 90 } }]));
  assert.ok(hot.ok);
  assert.deepEqual((hot.batch.events[0] as { heat?: object }).heat, { battery: 41.5, near: 1.05 });
  assert.equal(validateBatch(batch([{ ...perf, heat: { battery: 'hot' } }])).ok, false);
  const vr = validateBatch(batch([{ ...perf, xr: true }]));
  assert.ok(vr.ok);
  assert.equal((vr.batch.events[0] as { xr?: boolean }).xr, true);
  assert.equal(validateBatch(batch([{ ...perf, xr: 'yes' }])).ok, false);
});

test('accepts downloads, alone and in a flight\'s report, keeping known fields only', () => {
  const downloads = {
    seconds: 3.1, kinds: { code: { files: 12, bytes: 2_100_000 }, photo: { files: 3, bytes: 900_000 } },
    firstByte: 40, cached: { files: 2, bytes: 5000 }, app: 1, unsized: 1, missing: 2, failed: 1, retried: 1,
  };
  const load = { type: 'download', at: 5, until: 'map', first: true, seconds: 4.2, map: 'kbos', downloads, browser: 'Chrome 140 Windows' };
  const sent = { ...load, url: 'x', downloads: { ...downloads, urls: ['x'], cached: { ...downloads.cached, url: 'x' }, kinds: { ...downloads.kinds, photo: { files: 3, bytes: 900_000, url: 'x' } } } };
  const flight = {
    type: 'performance', at: 5, seconds: 60, fps: { avg: 50, min: 40, max: 60 }, slow: 0, preset: 'high',
    autoPreset: false, radioScreen: 0.5, width: 1280, height: 800, downloads,
  };
  const r = validateBatch(batch([sent, flight]));
  assert.ok(r.ok);
  assert.deepEqual(r.batch.events, [load, flight]);
  for (const bad of [{ until: 'lunch' }, { seconds: -1 }, { downloads: undefined }, { downloads: { ...downloads, kinds: { 'a file': { files: 1, bytes: 1 } } } },
    { downloads: { ...downloads, kinds: { code: { files: 1 } } } }, { downloads: { ...downloads, failed: 'one' } }]) {
    assert.equal(validateBatch(batch([{ ...load, ...bad }])).ok, false, JSON.stringify(bad));
  }
  assert.equal(validateBatch(batch([{ ...flight, downloads: { seconds: 1 } }])).ok, false);
});

test('says which field of an event is wrong, and of its value only a number', () => {
  const downloads = { seconds: 1, kinds: { code: { files: 1, bytes: 5 } } }, load = { type: 'download', at: 5, until: 'map', first: true, seconds: 4, map: 'kbos', downloads };
  for (const [wrong, field] of [
    [{ downloads: { ...downloads, seconds: -1.3 } }, 'downloads.seconds (-1.3)'],
    [{ downloads: { ...downloads, firstByte: NaN } }, 'downloads.firstByte (NaN)'],
    [{ downloads: { ...downloads, kinds: { code: { files: 1, bytes: -2 } } } }, 'downloads.kinds.code.bytes (-2)'],
    [{ downloads: undefined }, 'downloads (undefined)'], [{ map: 'x'.repeat(5000) }, 'map (string)'], [{ at: 'now' }, 'at (string)'],
  ] as const) assert.equal(invalidField({ ...load, ...wrong }), field);
});

test('accepts model load times, keeping known fields only', () => {
  const load = {
    type: 'model_load', at: 5, model: 'cadet', where: 'flight', first: false, download: 3, parse: 120,
    compile: 640, total: 763, bytes: 141020, placeholder: 'low', browser: 'Firefox 162 Android',
    gpu: 'Adreno (TM) 650', url: 'not kept',
  };
  const r = validateBatch(batch([load]));
  assert.ok(r.ok);
  const { url: _, ...kept } = load;
  assert.deepEqual(r.batch.events[0], kept);
  assert.equal(validateBatch(batch([{ ...load, where: 'menu' }])).ok, false);
  assert.equal(validateBatch(batch([{ ...load, placeholder: 'boxes' }])).ok, false);
  assert.equal(validateBatch(batch([{ ...load, compile: -1 }])).ok, false);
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

test('accepts race starts and finishes, keeping known fields only', () => {
  const start = { type: 'race_start', at: 1, track: 'town-strip-loop', aircraft: 'racer', assist: 'acro', format: 'laps', extra: 1 };
  const finish = {
    type: 'race_finish', at: 2, track: 'town-strip-loop', aircraft: 'racer', assist: 'acro', format: 'laps',
    finished: true, laps: 3, seconds: 71.2, bestLap: 22.9, missed: 1, crashes: 2,
  };
  const left = { ...finish, finished: false, laps: 1, seconds: undefined, bestLap: undefined };
  const r = validateBatch(batch([start, finish, left]));
  assert.ok(r.ok);
  assert.equal('extra' in r.batch.events[0], false);
  assert.deepEqual(r.batch.events[1], finish);
  assert.equal(validateBatch(batch([{ ...start, format: 'drag' }])).ok, false);
  assert.equal(validateBatch(batch([{ ...finish, crashes: -1 }])).ok, false);
  assert.equal(validateBatch(batch([{ ...finish, finished: 'yes' }])).ok, false);
});

test('accepts lesson starts and finishes, keeping known fields only', () => {
  const start = {
    type: 'tutorial_start', at: 1, tutorial: 'rc-plane-takeoff', track: 'rcPlane', aircraft: 'trainer',
    map: 'town', assist: 'trainer', xr: false, extra: 1,
  };
  const finish = {
    type: 'tutorial_finish', at: 2, tutorial: 'rc-plane-takeoff', aircraft: 'trainer', completed: true,
    stepReached: 3, attempts: 2, seconds: 84.5, xr: false,
  };
  const left = { ...finish, completed: false, stepReached: 1, attempts: 1, seconds: 12 };
  const r = validateBatch(batch([start, finish, left]));
  assert.ok(r.ok);
  assert.equal('extra' in r.batch.events[0], false);
  assert.deepEqual(r.batch.events[1], finish);
  assert.equal(validateBatch(batch([{ ...start, assist: 'expert' }])).ok, false);
  assert.equal(validateBatch(batch([{ ...start, xr: undefined }])).ok, false);
  assert.equal(validateBatch(batch([{ ...finish, stepReached: 0 }])).ok, false);
  assert.equal(validateBatch(batch([{ ...finish, attempts: 0 }])).ok, false);
  assert.equal(validateBatch(batch([{ ...finish, completed: 'yes' }])).ok, false);
});

test('browser crash reports become fatal errors that pass validation, with their breadcrumbs', () => {
  const ua = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36';
  const out = crashReportsToBatch([
    { type: 'csp-violation', url: 'https://f-light.example/', body: {} },
    {
      type: 'crash', age: 500, url: 'https://f-light.example/play/?map=x', user_agent: ua,
      body: { reason: 'oom', page_visibility: 'visible', is_top_level: true, crash_report_api: { version: '0.4.0+abc', screen: 'race' } },
    },
  ], 10_000)!;
  assert.equal(out.installId, BROWSER_REPORT_INSTALL);
  assert.equal(out.appVersion, '0.4.0+abc');
  assert.deepEqual(out.events.map((e) => e.type === 'error' && [e.at, e.code, e.message, e.source, e.browser]), [
    [9_500, 'crash_oom', 'oom (visible)\nscreen: race', '/play/', 'Chrome 159 Android'],
  ]);
  assert.equal(validateBatch(JSON.parse(JSON.stringify(out))).ok, true);
  assert.equal(crashReportsToBatch({}, 0), undefined);
  assert.equal(browserSummaryOf('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/150.0 Safari/537.36 Edg/150.0'), 'Edge 150 Windows');
});

test('invalid crash report ages fall back to the receipt time', () => {
  const reports = [Infinity, NaN, -1].map((age) => ({ type: 'crash', age, body: {} }));
  const batch = crashReportsToBatch(reports, 500)!;
  assert.deepEqual(batch.events.map((e) => e.at), [500, 500, 500]);
});
