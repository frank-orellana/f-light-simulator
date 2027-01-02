// A city's model as meshes: its faces out, windows counted along each wall, each kind of face in its own mesh.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { Scene } from '@babylonjs/core/scene.js';
import { createBuildQueue } from '../src/render/buildQueue.ts';
import { emptyCover, type CityBuilding } from '@f-light/core/cityModels';

registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : /^\.\/(awayWalls|facades|haze|houses)$/.test(id) ? `${id}.ts` : id, context) });
const { cityMeshes } = await import('../src/render/cityModels.ts');
const { WALL_UNITS } = await import('../src/render/facades.ts');

/** A wall that faces south and the roof behind it; its detail and its stand-in are the wall again. */
const wall = { corners: [0, 1, 2, 0, 2, 3], start: 30, length: 50 };
const building: CityBuilding = {
  u: 0.1, v: 0.1, tall: 12, facade: 'brick', wall: [200, 100, 50], roof: [80, 81, 82],
  points: [-5, -1, -4, 5, -1, -4, 5, 12, -4, -5, 12, -4, 5, 12, 4, -5, 12, 4],
  faces: [wall, { corners: [3, 2, 4, 3, 4, 5], start: 0, length: 0 }, wall, wall], large: 2, own: 3,
};
const scene = new Scene(new NullEngine()), rect = { x0: 1000, z0: 2000, x1: 2800, z1: 3800 };
const builds = createBuildQueue(), built: Mesh[] = [];
const make = () => cityMeshes({ cover: emptyCover(), buildings: [building] }, rect, 't', scene, new StandardMaterial('m', scene), 1.5, () => 7, -6, builds, (m) => { if (m) built.push(m); });
const city = make(), reach = { reach: 5000, itself: 1000, detail: 300, long: 110 };
/** A run stops after its share of a frame: as many as there can be jobs. */
const runAll = () => { for (let i = 0; i < 9; i++) builds.run(); };
/** What shows from x once all that is asked for is built. */
const seen = (x: number) => { city.show(x, 2200, reach); runAll(); return built.filter((m) => m.isEnabled()).map((m) => m.name); };

test('a part of a tile stands where its buildings are, on the ground there', () => {
  assert.deepEqual(seen(4000), ['worldCityFar@t/0']);
  assert.deepEqual(seen(2000), ['worldCity@t/0']); // the tile's south-west part
  const mesh = built.find((m) => m.name === 'worldCity@t/0')!, at = mesh.getVerticesData('position')!, xs = [], ys = [], zs = [];
  for (let i = 0; i < at.length; i += 3) { xs.push(at[i] + mesh.position.x); ys.push(at[i + 1]); zs.push(at[i + 2] + mesh.position.z); }
  assert.deepEqual([Math.min(...xs), Math.max(...xs)].map(Math.round), [1175, 1185]);
  assert.deepEqual([Math.min(...ys), Math.max(...ys)], [5.5, 19]); // the foundation, under the ground at 7
  assert.deepEqual([Math.min(...zs), Math.max(...zs)].map(Math.round), [2176, 2184]);
  assert.equal(mesh.subMeshes[0].indexCount, 12);
  assert.equal(at.length / 3, 8); // corners shared inside a face
});

test('the wall looks south and its windows go on from where its face starts; the roof is marked and up', () => {
  const mesh = built.find((m) => m.name === 'worldCity@t/0')!, normals = mesh.getVerticesData('normal')!, colours = mesh.getVerticesData('color')!, walls = mesh.getVerticesData('wallAt')!;
  assert.ok(normals[2] < -0.99 && normals[4 * 3 + 1] > 0.99);
  assert.ok(colours[3] === 1 && colours[4 * 4 + 3] === 0);
  const along = [0, 1, 2, 3].map((i) => walls[4 * i] / WALL_UNITS); // 19 windows on 49 m, from half a metre on
  assert.ok(Math.abs(Math.min(...along) - 29.5 * 19 / 49) < 0.01 && Math.abs(Math.max(...along) - 39.5 * 19 / 49) < 0.01);
});

test('on a slope the floors are counted from the lowest ground, so that the low side has windows too', () => {
  const floors = (low: number) => {
    const made: Mesh[] = [], points = Array.from(building.points, (v, i) => (i % 3 === 1 && v < 0 ? low : v));
    const one = cityMeshes({ cover: emptyCover(), buildings: [{ ...building, points }] }, rect, `slope${low}`, scene, new StandardMaterial('m', scene), 1.5, () => 7, -6, builds, (m) => { if (m) made.push(m); });
    one.show(2000, 2200, reach);
    runAll();
    const walls = made.find((m) => m.name.startsWith('worldCity@'))!.getVerticesData('wallAt')!;
    return [0, 1, 2, 3].map((i) => walls[4 * i + 1] / WALL_UNITS);
  };
  // 12 m are 3 floors; with 8 m of a slope 20 m are 6, and only the foundation has none.
  assert.ok(Math.max(...floors(-1)) < 4.1 && Math.max(...floors(-9.5)) > 5.9);
  assert.ok(Math.min(...floors(-9.5)) > -0.6);
});

test('the small parts only close by; what was built is kept; nothing once hidden', () => {
  assert.deepEqual(seen(1200), ['worldCity@t/0', 'worldCityDetail@t/0']);
  city.show(4000, 2200, reach);
  assert.deepEqual(built.filter((m) => m.isEnabled()).map((m) => m.name), ['worldCityFar@t/0']);
  assert.equal(built.length, 3);
  assert.deepEqual(city.casters().map((m) => m.name), ['worldCity@t/0']);
  city.hide();
  assert.ok(built.every((m) => !m.isEnabled()));
});

test('a part with very many triangles goes over to what stands for it nearer than the rest', () => {
  const columns = { ...building, faces: [{ ...wall, corners: Array.from({ length: 5501 }, () => wall.corners).flat() }, ...building.faces.slice(1)] }, from = built.length;
  const other = cityMeshes({ cover: emptyCover(), buildings: [columns, { ...building, u: 0.2 }] }, rect, 'dense', scene, new StandardMaterial('m', scene), 1.5, () => 7, -6, builds, (m) => { if (m) built.push(m); });
  const names = (x: number, dense?: number) => { other.show(x, 2200, { ...reach, dense }); runAll(); return built.slice(from).filter((m) => m.isEnabled()).map((m) => m.name).sort(); };
  assert.deepEqual(names(1900), ['worldCity@dense/0', 'worldCity@dense/1']);
  assert.deepEqual(names(1900, 600), ['worldCity@dense/1', 'worldCityFar@dense/0']);
  assert.deepEqual(names(1650, 600), ['worldCity@dense/0', 'worldCity@dense/1']);
  other.dispose();
});

test('what it has stays until the right one is built', () => {
  const other = make(), from = built.length;
  other.show(4000, 2200, reach);
  runAll();
  other.show(1200, 2200, reach);
  assert.ok(built[from].isEnabled());
  runAll();
  assert.deepEqual(built.slice(from).map((m) => m.isEnabled()), [false, true, true]);
  other.dispose();
});

test('beyond its reach only what is large, all of a tile in one', () => {
  const tall = { ...building, tall: 61 }, from = built.length;
  const other = cityMeshes({ cover: emptyCover(), buildings: [building, tall] }, rect, 'sky', scene, new StandardMaterial('m', scene), 1.5, () => 7, -6, builds, (m) => { if (m) built.push(m); });
  other.show(9000, 2200, reach);
  runAll();
  assert.deepEqual(built.slice(from).map((m) => [m.name, m.subMeshes[0].indexCount]), [['worldCitySky@sky', 6]]);
  other.show(4000, 2200, reach);
  runAll();
  assert.deepEqual(built.slice(from).filter((m) => m.isEnabled()).map((m) => m.name), ['worldCityFar@sky/0']);
  // Another graphics preset asks for others: built again, those of before gone.
  other.show(9000, 2200, { ...reach, long: 5 });
  runAll();
  assert.deepEqual(built.slice(from).filter((m) => !m.isDisposed() && m.isEnabled()).map((m) => [m.name, m.subMeshes[0].indexCount]), [['worldCitySky@sky', 12]]);
  other.dispose();
});

test('beyond its reach a bridge keeps its short and low pieces', () => {
  const from = built.length, piece = { ...building, tall: 3, sea: true };
  const other = cityMeshes({ cover: emptyCover(), buildings: [building, piece] }, rect, 'short', scene, new StandardMaterial('m', scene), 1.5, () => 7, -6, builds, (m) => { if (m) built.push(m); });
  other.show(9000, 2200, reach);
  runAll();
  assert.deepEqual(built.slice(from).map((m) => [m.name, m.subMeshes[0].indexCount]), [['worldCitySky@short', 6]]);
  other.dispose();
});

test("from afar a bridge's deck is deep enough for a pixel, a cable less so", () => {
  // A plate `wide` m by 40 m, 1.6 m thick: its top and, half a metre aside as simplifying leaves it, its underside.
  const plate = (wide: number): CityBuilding => ({
    ...building, sea: true, tall: 12,
    points: [0, 12, 0, 40, 12, 0, 40, 12, wide, 0, 12, wide, 0.5, 10.4, 0, 40.5, 10.4, 0, 40.5, 10.4, wide, 0.5, 10.4, wide],
    faces: [{ corners: [0, 1, 2, 0, 2, 3], start: 0, length: 0 }, { corners: [4, 6, 5, 4, 7, 6], start: 0, length: 0 }], large: 0, own: 0,
  });
  for (const [wide, x, under] of [[10, 4000, 8], [10, 9000, 8], [2, 4000, 9.5]]) {
    const from = built.length, bridge = cityMeshes({ cover: emptyCover(), buildings: [plate(wide)] }, rect, 'deck', scene, new StandardMaterial('m', scene), 1.5, () => 7, -6, builds, (m) => { if (m) built.push(m); });
    bridge.show(x, 2200, reach);
    runAll();
    const ys = built.slice(from).flatMap((m) => Array.from(m.getVerticesData('position')!)).filter((_, i) => i % 3 === 1);
    assert.deepEqual([...new Set(ys)].sort((a, b) => b - a).map((y) => y + 6), [12, under]);
    bridge.dispose();
  }
});

test('a bridge stands above the sea, whatever the ground; nothing of it is a foundation', () => {
  const from = built.length, bridge = cityMeshes({ cover: emptyCover(), buildings: [{ ...building, sea: true }] }, rect, 'b', scene, new StandardMaterial('m', scene), 1.5, () => 7, -6, builds, (m) => { if (m) built.push(m); });
  bridge.show(2000, 2200, reach);
  runAll();
  const ys = built[from].getVerticesData('position')!.filter((_, i) => i % 3 === 1);
  assert.deepEqual([Math.min(...ys), Math.max(...ys)], [-7, 6]);
  bridge.dispose();
});

test("a bridge's road has whole lanes across, as many on each side of its yellow lines, and whole dashes along, whichever way it runs", () => {
  // 73 m long and 19 m wide, turned by 30 degrees; its sides are plain.
  const turned = ([x, y, z]: number[]) => [x * Math.cos(0.52) + z * Math.sin(0.52), y, z * Math.cos(0.52) - x * Math.sin(0.52)];
  const points = [[-9.5, 5, -36.5], [9.5, 5, -36.5], [9.5, 5.5, 36.5], [-9.5, 5.5, 36.5]].flatMap(turned), from = built.length;
  const top = { corners: [0, 1, 2, 0, 2, 3], start: 0, length: 0 }, road: CityBuilding = { ...building, sea: true, facade: 'lanes', points, faces: [top, top, top], large: 1, own: 2 };
  const bridge = cityMeshes({ cover: emptyCover(), buildings: [road] }, rect, 'l', scene, new StandardMaterial('m', scene), 1.5, () => 7, -6, builds, (m) => { if (m) built.push(m); });
  bridge.show(2000, 2200, reach);
  runAll();
  const walls = built[from].getVerticesData('wallAt')!, at = [0, 1, 2, 3].map((i) => [walls[4 * i], walls[4 * i + 1]].map((v) => Math.abs(v / WALL_UNITS)).join());
  assert.deepEqual(at.sort(), ['0,0', '0,6', '5,0', '5,6']);
  assert.ok([0, 1, 2, 3].every((i) => walls[4 * i + 3] === 6 * 8 && walls[4 * i + 2] < -2500));
  bridge.dispose();
});

test("a place's own skyline stands until all of the streamed tile is built, then only that", (t) => {
  const tall = { ...building, tall: 61 }, alone = { ...tall, faces: [wall], large: 1, own: 1 }; // as in a skyline: the one shape for any distance
  const of = (name: string, buildings: CityBuilding[], before?: ReturnType<typeof make>) => {
    const mine: Mesh[] = [], changes: (Mesh | undefined)[] = [];
    const meshes = cityMeshes({ cover: emptyCover(), buildings }, rect, name, scene, new StandardMaterial('m', scene), 1.5, () => 7, -6, builds, (m) => { changes.push(m); if (m) mine.push(m); }, undefined, before);
    return { meshes, changes, shown: () => mine.filter((m) => !m.isDisposed() && m.isEnabled()).map((m) => m.name) };
  };
  const own = of('own', [alone]);
  own.meshes.show(4000, 2200, reach);
  runAll();
  assert.deepEqual(own.shown(), ['worldCityFar@own/0']);
  own.meshes.show(2000, 2200, reach);
  runAll();
  assert.deepEqual(own.shown(), ['worldCity@own/0']);

  const streamed = of('streamed', [tall, { ...building, u: 0.9, v: 0.9 }], own.meshes);
  streamed.meshes.show(2000, 2200, reach);
  // A step of the work in each frame: until the last, only the skyline's.
  let now = 0, frames = 0;
  t.mock.method(performance, 'now', () => now += 100);
  for (; own.shown().length && frames < 50; frames++) {
    assert.deepEqual([streamed.shown(), own.shown()], [[], ['worldCity@own/0']]);
    assert.deepEqual(streamed.meshes.casters(), own.meshes.casters());
    builds.run();
  }
  t.mock.restoreAll();
  assert.ok(frames > 2);
  assert.deepEqual(own.shown(), []);
  assert.deepEqual(streamed.shown().sort(), ['worldCity@streamed/0', 'worldCityFar@streamed/63']);
  assert.equal(streamed.changes.at(-1), undefined); // told that what stood there is gone
  streamed.meshes.dispose();

  // A tile left before it is built takes both away.
  const other = of('other', [alone]), late = of('late', [tall], other.meshes);
  other.meshes.show(2000, 2200, reach);
  runAll();
  late.meshes.show(2000, 2200, reach);
  late.meshes.dispose();
  runAll();
  assert.deepEqual([other.shown(), late.shown()], [[], []]);
});
