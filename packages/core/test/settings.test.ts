import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultProfile, migrateProfile } from '../src/profile.ts';
import {
  defaultGraphics, defaultOsd, emptyOsdLayout, frameRateVerdict, heldAt30, lowerPreset, normalizeGraphics, normalizeOsd, osdItemFor, osdLayoutOf, osdOpacity, osdScale, presetOf, showFrameRateByDefault, withPreset, FOV_RANGE, OSD_SCALE, GRAPHICS_PRESETS, PRESETS,
} from '../src/settings.ts';

test('profiles saved before graphics and OSD settings get the defaults', () => {
  const p = migrateProfile({ version: 2, updatedAt: 1, language: 'es', touch: 'on', controllers: {} });
  assert.deepEqual(p.graphics, defaultGraphics());
  assert.deepEqual(p.osd, defaultOsd());
  assert.equal(p.language, 'es');
});

test('valid settings are kept', () => {
  const graphics = {
    renderScale: 0.5, antialias: 'fxaa', fpsLimit: 30, fov: { ground: 0, cockpit: -5, onboard: 5, chase: 10 },
    radioVideo: 'high', scenery: 'low', shadows: 'all', steadyTrees: 'always', season: 'autumn', goggles: 'stereo', autoPreset: false,
  };
  const osd = {
    units: 'knots',
    opacity: 0.2,
    itemOpacity: { attitude: 0.6 },
    show: { flightData: false, attitude: true, performance: true, radioScreen: false, race: false, homeArrow: false, controls: true, droneOsd: false },
    flightData: { height: false, speed: true, distance: false, throttle: true, mode: false, battery: false, current: true, rpm: true, timer: true },
    layouts: {
      drone: { places: { landscape: { attitude: { x: 0.5, y: 0 } }, portrait: { performance: { x: 1, y: 0.2 } } }, itemScale: { radioScreen: 2 } },
    },
  };
  const p = migrateProfile({ ...defaultProfile(), graphics, osd });
  assert.deepEqual(p.graphics, graphics);
  assert.deepEqual(p.osd, osd);
});

test('invalid or partial settings fall back field by field', () => {
  const g = normalizeGraphics({ renderScale: 2, antialias: 'yes', fpsLimit: 45, fov: { cockpit: 99, chase: 'x' }, goggles: 'vr' });
  assert.deepEqual(g, { ...defaultGraphics(), fov: { ground: 0, cockpit: FOV_RANGE, onboard: 0, chase: 0 }, autoPreset: false });

  const o = normalizeOsd({
    units: 'furlongs', show: { attitude: true, radar: true },
    layouts: {
      airplane: { places: { landscape: { performance: { x: 2, y: -1 }, sticks: { x: 0, y: 0 }, radar: { x: 0, y: 0 }, attitude: { x: 0.5 } }, portrait: null } },
      drone: { places: { landscape: { radar: { x: 0, y: 0 } } } }, // nothing left: dropped
      boat: { places: { landscape: { attitude: { x: 0, y: 0 } } } }, // not a kind of aircraft
    },
  });
  assert.equal(o.units, 'metric');
  assert.equal(normalizeOsd({ opacity: 3 }).opacity, 1);
  assert.deepEqual(o.show, { ...defaultOsd().show, attitude: true });
  assert.deepEqual(o.layouts, { airplane: { places: { landscape: { performance: { x: 1, y: 0 } }, portrait: {} }, itemScale: {} } });
  assert.deepEqual(normalizeOsd(null), defaultOsd());
});

test('the race info is shown in settings saved before it was an OSD element', () => {
  const osd = normalizeOsd({ show: { flightData: true, attitude: false, performance: false, radioScreen: true, homeArrow: true } });
  assert.equal(osd.show.race, true);
  assert.equal(normalizeOsd({ show: { race: false } }).show.race, false);
});

test('the on-screen sticks are shown unless turned off; they left the OSD', () => {
  assert.equal(migrateProfile({ version: 2, touch: 'auto' }).touch, 'on'); // before 0.3
  assert.equal(migrateProfile({ version: 2, touch: 'off' }).touch, 'off');
  assert.equal(migrateProfile({ version: 2 }).touch, 'on');
  const osd = normalizeOsd({ show: { sticks: true }, layouts: { landscape: { sticks: { x: 0, y: 0 } } } });
  assert.equal('sticks' in osd.show, false);
  assert.deepEqual(osd.layouts, {});
});

test('graphics presets are read from the values, and only an automatic one is lowered', () => {
  const g = defaultGraphics();
  assert.equal(presetOf(g), 'medium');
  assert.equal(g.autoPreset, true);
  assert.equal(presetOf({ ...g, antialias: 'off', radioVideo: 'low', scenery: 'low', shadows: 'off' }), 'low');
  assert.equal(presetOf({ ...g, season: 'autumn' }), 'medium'); // taste, not speed
  assert.equal(presetOf({ ...g, goggles: 'duplicate' }), 'medium'); // the player's hardware
  assert.equal(presetOf({ ...g, antialias: 'off' }), 'custom');
  assert.equal(presetOf({ ...g, renderScale: 0.5 }), 'custom');
  assert.equal(lowerPreset(withPreset(g, 'high', true)), 'medium');
  assert.equal(lowerPreset(withPreset(g, 'low', true)), null);
  assert.equal(lowerPreset({ ...g, renderScale: 0.5 }), null);
  // Ultra supersamples, which only it does: High is not mistaken for it, nor it for High.
  assert.equal(PRESETS.ultra.renderScale, 1.5);
  assert.equal(presetOf(withPreset(g, 'ultra', false)), 'ultra');
  assert.equal(normalizeGraphics(withPreset(g, 'ultra', false)).renderScale, 1.5);
  assert.equal(lowerPreset(withPreset(g, 'ultra', true)), 'high');
  // Not on a phone, where it is Ultra all the same, also with 150 % chosen by hand.
  const phone = withPreset(g, 'ultra', false, true);
  assert.equal(phone.renderScale, 1);
  assert.equal(presetOf(phone), 'ultra');
  assert.equal(presetOf({ ...phone, renderScale: 1.5 }), 'ultra');
  assert.equal(presetOf(withPreset(g, 'high', false, true)), 'high');
  // Edges are smoothed the way that is faster on each.
  for (const preset of ['medium', 'high'] as const) {
    assert.equal(withPreset(g, preset, false).antialias, 'fxaa');
    assert.equal(withPreset(g, preset, false, true).antialias, 'msaa');
    assert.equal(presetOf(withPreset(g, preset, false, true)), preset);
  }
  // The player's own settings from before presets are never changed automatically.
  assert.equal(normalizeGraphics({ renderScale: 1 }).autoPreset, false);
  assert.equal(normalizeGraphics(undefined).autoPreset, true);
});

test('settings saved before scenery and shadows existed keep their preset', () => {
  const { scenery: _, shadows: __, season: ___, ...high } = { ...defaultGraphics(), ...PRESETS.high, autoPreset: false };
  const p = migrateProfile({ ...defaultProfile(), graphics: high });
  assert.equal(presetOf(p.graphics), 'high');
  assert.equal(p.graphics.season, 'autumn');
  // Saved with scenery but before shadows: the preset still holds.
  const { shadows: ____, ...low } = { ...defaultGraphics(), ...PRESETS.low, autoPreset: false };
  assert.equal(presetOf(migrateProfile({ ...defaultProfile(), graphics: low }).graphics), 'low');
  // Saved when antialiasing was only on or off: the preset still holds, and off stays off.
  for (const phone of [false, true]) for (const preset of GRAPHICS_PRESETS) {
    const now = withPreset(defaultGraphics(), preset, true, phone);
    assert.equal(presetOf(normalizeGraphics({ ...now, antialias: preset !== 'low' })), preset);
    assert.equal(normalizeGraphics({ ...now, antialias: false }).antialias, 'off');
  }
  // Custom settings get the default shadows.
  assert.equal(normalizeGraphics({ renderScale: 0.5 }).shadows, defaultGraphics().shadows);
});

test('the welcome message shows till it is turned off, also for profiles saved before it', () => {
  assert.equal(migrateProfile({ version: 2 }).showWelcome, true);
  assert.equal(migrateProfile({ version: 2, showWelcome: false }).showWelcome, false);
  assert.equal(defaultProfile().showWelcome, true);
});

test('the look mode: glides back by default, a saved stays-turned switch becomes stay', () => {
  assert.equal(defaultProfile().lookMode, 'back');
  assert.equal(migrateProfile({ version: 2, lookStays: true }).lookMode, 'stay');
  assert.equal('lookStays' in migrateProfile({ version: 2, lookStays: true }), false, 'the old field dropped');
  assert.equal(migrateProfile({ version: 2, lookMode: 'quick' }).lookMode, 'quick');
  assert.equal(migrateProfile({ version: 2, lookMode: 'sideways' }).lookMode, 'back');
});

test('OSD opacity per element: its own, else the one for all; unknown and invalid dropped', () => {
  const osd = normalizeOsd({ opacity: 0.3, itemOpacity: { attitude: 0.8, radioScreen: 4, sticks: 0.1, performance: 'x' } });
  assert.deepEqual(osd.itemOpacity, { attitude: 0.8, radioScreen: 1 });
  assert.equal(osdOpacity(osd, 'attitude'), 0.8);
  assert.equal(osdOpacity(osd, 'flightData'), 0.3);
  assert.deepEqual(normalizeOsd({}).itemOpacity, {});
});

test('OSD size per element: within its range, else its usual size; unknown and invalid dropped', () => {
  const osd = normalizeOsd({ layouts: { drone: { itemScale: { radioScreen: 2.5, attitude: 9, performance: 0.1, sticks: 2, flightData: 'x' } } } });
  assert.deepEqual(osd.layouts.drone!.itemScale, { radioScreen: 2.5, attitude: OSD_SCALE.max, performance: OSD_SCALE.min });
  assert.equal(osdScale(osd, 'drone', 'radioScreen'), 2.5);
  assert.equal(osdScale(osd, 'drone', 'flightData'), 1);
  assert.equal(osdScale(osd, 'airplane', 'radioScreen'), 1); // another kind: its own sizes
  assert.deepEqual(normalizeOsd({}).layouts, {});
});

test('the radio screen keeps a size with its place, within the range; the other elements none', () => {
  const at = (scale: unknown) => ({ x: 0.2, y: 0.4, scale });
  const { places } = normalizeOsd({ layouts: { drone: { places: { landscape: { radioScreen: at(1.5), attitude: at(2) }, portrait: { radioScreen: at(9) } } } } }).layouts.drone!;
  assert.deepEqual(places, { landscape: { radioScreen: at(1.5), attitude: { x: 0.2, y: 0.4 } }, portrait: { radioScreen: at(OSD_SCALE.max) } });
});

test('OSD layouts are per kind of aircraft; one saved before that becomes each kind\'s own', () => {
  const old = { layouts: { landscape: { attitude: { x: 0.2, y: 0.1 } }, portrait: {} }, itemScale: { race: 1.5 } };
  const osd = normalizeOsd(old);
  const layout = { places: { landscape: { attitude: { x: 0.2, y: 0.1 } }, portrait: {} }, itemScale: { race: 1.5 } };
  assert.deepEqual(osd.layouts, { airplane: layout, helicopter: layout, drone: layout });
  assert.notEqual(osd.layouts.airplane, osd.layouts.drone); // changing one leaves the others
  assert.deepEqual(osdLayoutOf(normalizeOsd({}), 'drone'), emptyOsdLayout());
  // An empty old layout gives no kind a layout of its own.
  assert.deepEqual(normalizeOsd({ layouts: { landscape: {}, portrait: {} }, itemScale: {} }).layouts, {});
  assert.deepEqual(migrateProfile({ ...defaultProfile(), osd: old }).osd.layouts.helicopter, layout);
});

test('OSD elements for some aircraft only', () => {
  assert.equal(osdItemFor('controls', 'airplane'), true);
  assert.equal(osdItemFor('controls', 'drone'), false);
  assert.equal(osdItemFor('flightData', 'drone'), true);
  // A drone has its Betaflight-style OSD in place of the attitude indicator.
  assert.equal(osdItemFor('droneOsd', 'drone'), true);
  assert.equal(osdItemFor('attitude', 'drone'), false);
  assert.equal(osdItemFor('droneOsd', 'helicopter'), true); // an RC one's FPV camera
  assert.equal(osdItemFor('droneOsd', 'airplane'), true); // an RC one's onboard camera
});

test('a device holding the frame rate at 30 is told from a slow one', () => {
  assert.ok(heldAt30(30.1, 29.8));
  assert.ok(!heldAt30(30, 44), 'lowering helped');
  assert.ok(!heldAt30(24, 30), 'it was slower than the limit');
});

test('a preset far too slow steps down in seconds, a hitch on a fast device never', () => {
  const seconds = (n: number, fps: number) => Array<number>(n).fill(fps);
  // A budget phone on Medium, 4 to 18 fps: after 5 s, not 10 or 20.
  assert.equal(frameRateVerdict([8, 12, 4, 18, 9].slice(0, 4), 40), undefined);
  assert.deepEqual(frameRateVerdict([8, 12, 4, 18, 9], 40), { average: 10.2, slow: true });
  // One slow second (the scenery being built) among fast ones: nothing yet, then not slow.
  const hitch = [...seconds(4, 60), 3];
  assert.equal(frameRateVerdict(hitch, 40), undefined);
  assert.deepEqual(frameRateVerdict([...hitch, ...seconds(15, 60)], 40), { average: 57.15, slow: false });
  // Too slow to fly, but not far too slow: the 10 s check, under 20 on average.
  assert.equal(frameRateVerdict(seconds(9, 18), 40), undefined);
  assert.deepEqual(frameRateVerdict(seconds(10, 18), 40), { average: 18, slow: true });
  // Far too slow but for one fast second in the last 5: also the 10 s check.
  assert.equal(frameRateVerdict([10, 10, 10, 10, 10, 10, 30, 10, 10], 40), undefined);
  // Playable but under what is wanted: judged on the whole 20 s.
  assert.equal(frameRateVerdict(seconds(19, 30), 40), undefined);
  assert.deepEqual(frameRateVerdict(seconds(20, 30), 40), { average: 30, slow: true });
  assert.deepEqual(frameRateVerdict(seconds(25, 30), 28), { average: 30, slow: false });
});

test('the frame rate starts on in dev builds only, and the player can turn it off', () => {
  try {
    showFrameRateByDefault(false);
    assert.equal(defaultOsd().show.performance, false);
    assert.equal(migrateProfile({ version: 2, updatedAt: 1 }).osd.show.performance, false);
    showFrameRateByDefault(true);
    assert.equal(defaultOsd().show.performance, true);
    assert.equal(defaultProfile().osd.show.performance, true);
    assert.equal(normalizeOsd({}).show.performance, true);
    // The player's choice wins, either way.
    assert.equal(normalizeOsd({ show: { performance: false } }).show.performance, false);
    showFrameRateByDefault(false);
    assert.equal(normalizeOsd({ show: { performance: true } }).show.performance, true);
  } finally {
    showFrameRateByDefault(false);
  }
});
