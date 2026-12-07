import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultProfile, migrateProfile } from '../src/profile.ts';
import { defaultGraphics, defaultOsd, normalizeGraphics, normalizeOsd, FOV_RANGE } from '../src/settings.ts';

test('profiles saved before graphics and OSD settings get the defaults', () => {
  const p = migrateProfile({ version: 2, updatedAt: 1, language: 'es', touch: 'on', controllers: {} });
  assert.deepEqual(p.graphics, defaultGraphics());
  assert.deepEqual(p.osd, defaultOsd());
  assert.equal(p.language, 'es');
});

test('valid settings are kept', () => {
  const graphics = { renderScale: 0.5, antialias: false, fpsLimit: 30, fov: { cockpit: -5, onboard: 10, chase: 0 } };
  const osd = {
    units: 'knots',
    opacity: 0.2,
    show: { flightData: false, attitude: true, sticks: true, performance: true },
    flightData: { height: false, speed: true, throttle: true },
    layouts: { landscape: { attitude: { x: 0.5, y: 0 } }, portrait: { sticks: { x: 1, y: 0.2 } } },
  };
  const p = migrateProfile({ ...defaultProfile(), graphics, osd });
  assert.deepEqual(p.graphics, graphics);
  assert.deepEqual(p.osd, osd);
});

test('invalid or partial settings fall back field by field', () => {
  const g = normalizeGraphics({ renderScale: 2, antialias: 'yes', fpsLimit: 45, fov: { cockpit: 99, onboard: 'x' } });
  assert.deepEqual(g, { ...defaultGraphics(), fov: { cockpit: FOV_RANGE, onboard: 0, chase: 0 } });

  const o = normalizeOsd({
    units: 'furlongs', show: { attitude: true, radar: true },
    layouts: { landscape: { sticks: { x: 2, y: -1 }, radar: { x: 0, y: 0 }, attitude: { x: 0.5 } }, portrait: null },
  });
  assert.equal(o.units, 'metric');
  assert.equal(normalizeOsd({ opacity: 3 }).opacity, 1);
  assert.deepEqual(o.show, { ...defaultOsd().show, attitude: true });
  assert.deepEqual(o.layouts, { landscape: { sticks: { x: 1, y: 0 } }, portrait: {} });
  assert.deepEqual(normalizeOsd(null), defaultOsd());
});
