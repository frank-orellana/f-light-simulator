import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planAreas, starterAreas, validAreas, type SharpArea } from '../src/place/sharpAreas.ts';
import { ancestorTile, tileName, tileRect, WORLD_TILES } from '../src/place/simCore.ts';
import { isValidDynamicTile } from '../src/place/onDemandTiles.ts';

const origin = { lat: 42.097499, lon: -70.67302, elevation: 2.7 };
const paint: SharpArea = { shape: 'paint', points: [[0, 0], [0, 0]], zoom: 19, bundled: true };
const circle: SharpArea = { shape: 'circle', points: [[0, 0], [120, 0]], zoom: 18, bundled: true };
const polygon: SharpArea = { shape: 'polygon', points: [[-100, -100], [-100, 100], [100, 100], [100, -100]], zoom: 16, bundled: true };

test('painted tile includes every ancestor once, terrain only through z15', () => {
  const p = planAreas(origin, [paint, paint], 'hero', 20, 0, true);
  const selected = planAreas(origin, [paint, paint], 'hero', 20);
  assert.deepEqual(selected.photos, p.painted);
  assert.deepEqual(selected.terrain, p.terrain);
  assert.equal(p.painted.length, 1);
  assert.equal(p.photos.length, 19 - WORLD_TILES.minZoom + 1);
  assert.equal(p.terrain.length, 15 - WORLD_TILES.minZoom + 1);
  for (const t of p.photos) assert.deepEqual(t, ancestorTile(p.painted[0], t.z));
  assert.equal(planAreas(origin, [paint], 'high', 20).painted[0].z, 18);
  assert.equal(planAreas(origin, [paint], 'hero', 16).painted[0].z, 16);
  assert.equal(isValidDynamicTile('terrain', p.painted[0]), false);
  assert.equal(isValidDynamicTile('imagery', p.painted[0]), true);
  assert.equal(isValidDynamicTile('imagery', { ...p.painted[0], z: 20 }), false);
});

test('overlapping shapes share selected levels and streamed areas add no files', () => {
  const p = planAreas(origin, [polygon, circle, circle], 'high', 20);
  const keys = new Set(p.photos.map(tileName));
  assert.equal(keys.size, p.photos.length);
  for (const a of [polygon, circle]) for (const t of planAreas(origin, [a], 'high', 20).photos) assert.ok(keys.has(tileName(t)));
  assert.equal(p.zones[0].radius_m, 120);
  assert.equal(p.polygons[0].maxZoom, 16);
  assert.equal(planAreas(origin, [circle, paint, polygon]).photos.length, 0);
  assert.equal(planAreas(origin, [{ ...circle, bundled: false }], 'high', 20).terrain.length, 0);
});

test('suggestions cover distinct starts, runway shoulders, approaches and the streamed surroundings', () => {
  const spots = { rc: { start: [0, 0, 0], pilot: [0, 1.7, 20] }, drone: { start: [0, 0, 0] } };
  const axes = [{ id: '18/36', centre: [0, 0] as [number, number], heading: 0, length: 1000, axes: () => ({ along: 0, across: 0 }) }];
  const areas = starterAreas('airport', 'hero', axes, spots);
  assert.equal(areas.length, 5);
  assert.equal(areas[0].zoom, 19);
  assert.deepEqual(areas[2].points[0], [-75, -800]);
  assert.equal(areas[3].zoom, 17);
  assert.equal(areas[4].bundled, false);
  assert.equal(starterAreas('airport', 'high', axes, spots, true).length, 2);
  assert.equal(starterAreas('field', 'high', [], spots)[0].zoom, 17);
  assert.equal(starterAreas('city', 'medium', [], spots).length, 4);
  assert.equal(starterAreas('nature', 'hero', [], spots)[2].shape, 'polygon');
});

test('local terrain replaces only fully covered tiles, including for partially overlapping areas', () => {
  const reach = 7168;
  const areas: SharpArea[] = [circle, { ...paint, points: [[reach + 100, 0]] }];
  const full = planAreas(origin, areas, 'high', 20);
  const local = planAreas(origin, areas, 'high', 20, reach);
  assert.deepEqual(local.photos, full.photos);
  assert.ok(local.terrain.length < full.terrain.length);
  assert.deepEqual(local.terrain, full.terrain.filter(t => {
    const r = tileRect(origin, t);
    return Math.max(-r.x0, r.x1, -r.z0, r.z1) > reach;
  }));
  assert.ok(local.terrain.some(t => t.z === 15));
  assert.ok(planAreas(origin, [circle], 'high', 20, reach).terrain.every(t => t.z < 15));
});

test('only fully covered parents are removed, even across skipped levels', () => {
  const parent = planAreas(origin, [{ ...paint, zoom: 16 }], 'high', 20).photos[0];
  const points: [number, number][] = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const r = tileRect(origin, { z: 18, x: parent.x * 4 + i, y: parent.y * 4 + j });
    points.push([(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2]);
  }
  const areas = [{ ...paint, zoom: 16 }, { ...paint, zoom: 18, points }];
  const plan = planAreas(origin, areas, 'high', 20);
  assert.equal(plan.photos.length, 16);
  assert.ok(plan.photos.every(t => t.z === 18));
  const all = planAreas(origin, areas, 'high', 20, 0, true);
  assert.ok(all.photos.some(t => t.z === 16));
  assert.deepEqual(all.terrain, plan.terrain);
  points.pop();
  assert.ok(planAreas(origin, areas.reverse(), 'high', 20).photos.some(t => t.z === 16));
});

test('suggested High tiles match pilot resolution and a manual overlap keeps full quality', () => {
  const [spot] = starterAreas('airport', 'high', [], { rc: { start: [0, 0, 0] } });
  const plan = planAreas(origin, [spot], 'high', 19);
  const t = planAreas(origin, [paint], 'high', 19).photos[0];
  assert.equal(plan.photoPixels.get(tileName(t)), 388);
  for (const areas of [[spot, paint], [paint, spot]]) {
    const combined = planAreas(origin, areas, 'high', 19);
    assert.equal(combined.photoPixels.get(tileName(t)), 512);
    assert.equal(combined.photos.length, plan.photos.length);
  }
  const near = { ...polygon, metresPerPixel: 2000 / 2048 };
  const nearOnly = planAreas(origin, [near], 'high', 19);
  for (const areas of [[spot, near], [near, spot]]) {
    const all = planAreas(origin, areas, 'high', 19, 7168, true);
    for (const [key, pixels] of nearOnly.photoPixels) assert.equal(all.photoPixels.get(key), pixels);
  }
  const limited = planAreas(origin, [spot], 'high', 18);
  assert.equal(limited.photoPixels.get(tileName(t)), 256);
});

test('bad geometry and excessive downloads are rejected before fetching', () => {
  assert.equal(validAreas([{ ...circle, points: [[0, 0], [0, 0]] }]), false);
  assert.equal(validAreas([{ ...polygon, points: [[0, 0], [1, 0]] }]), false);
  assert.equal(validAreas([{ ...paint, zoom: 20 }]), false);
  assert.equal(validAreas([{ ...polygon, points: [[0, 0], [1, 1], [2, 2]] }]), false);
  assert.throws(() => planAreas(origin, [{ ...circle, points: [[0, 0], [20000, 0]] }], 'high', 20), /4096/);
});
