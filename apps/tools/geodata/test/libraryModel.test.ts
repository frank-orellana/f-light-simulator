import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CitySolids } from '@f-light/core/citySolids';
import { decodeCityTile, emptyCover } from '@f-light/core/cityModels';
import { MeshoptSimplifier } from 'meshoptimizer';
import { bakeCityTile, type CityPart } from '../src/place/cityTiles.ts';
import { modelParts } from '../src/place/libraryModel.ts';
import { parseModel, tileOf } from '../src/place/simCore.ts';
import { facesOf } from '../src/place/solid.ts';

// Far from any scanned building.
const place = { lat: 45, lon: -100, elevation: 0 };
type Box = [x0: number, x1: number, y0: number, y1: number, z0: number, z1: number];
const model = (boxes: readonly Box[], low: readonly Box[] = []) => parseModel({
  version: 1, id: 'test', category: 'buildings', source: { origin: 'own', licence: 'own' }, placing: { surface: 'concrete' }, materials: { stone: { colour: '#ffffff', rough: 0.9 } },
  parts: ([['high', boxes], ['low', low]] as const).filter(([, list]) => list.length).map(([detail, list]) => ({
    id: detail, shape: 'group', detail,
    parts: list.map(([x0, x1, y0, y1, z0, z1], i) => ({ id: `${detail}Box${i + 1}`, shape: 'box', at: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], size: [x1 - x0, y1 - y0, z1 - z0], material: 'stone', solid: true })),
  })),
});
const count = (parts: readonly CityPart[]) => parts.reduce((n, p) => n + p.solid.triangles.length, 0);

/** Whether the game has a place as solid. */
async function solids(parts: readonly CityPart[]) {
  await MeshoptSimplifier.ready;
  const city = new CitySolids(), out = { depth: 0, normal: [0, 0, 0] as [number, number, number] };
  city.add('t', { cover: emptyCover(), buildings: parts.map((p) => {
    const { points, ...rest } = facesOf(p.solid, p);
    return { u: 0.5, v: 0.5, tall: Math.max(...points.map((q) => q[1])), facade: 'plain' as const, wall: [0, 0, 0] as const, roof: [0, 0, 0] as const, points: points.flat(), ...rest };
  }) }, { x0: -100, x1: 100, z0: -100, z1: 100 });
  return (x: number, y: number, z: number) => !!city.wayOut([x, y, z], out, () => 0, 0);
}

test('faces that nobody sees are left out: of a block inside another, and between two that touch', () => {
  const alone = count(modelParts(model([[-5, 5, 0, 10, -5, 5]]), { place, lot: 1 }));
  assert.equal(alone, 12);
  assert.equal(count(modelParts(model([[-5, 5, 0, 10, -5, 5], [-2, 2, 2, 8, -2, 2]]), { place, lot: 1 })), alone + 2, 'only its top stays, as the game asks each part alone');
  assert.equal(count(modelParts(model([[-5, 5, 0, 10, -5, 5], [5, 15, 0, 10, -5, 5]]), { place, lot: 1 })), 20);
});

test('walls that go up into a beam, or carry one, are solid, and so is the beam; the porch between them is open', async () => {
  for (const top of [8, 8.5]) {
    const solid = await solids(modelParts(model([[-6, -5, 0, top, -2, 2], [5, 6, 0, top, -2, 2], [-6, 6, 8, 10, -2, 2]]), { place, lot: 1 }));
    for (const x of [-5.5, 5.5]) for (const y of [2, 7.9, 8.2, 9]) assert.ok(solid(x, y, 0.3), `the wall at ${x}, ${y} m up, to ${top} m`);
    assert.ok(solid(0, 9, 0.3) && !solid(0, 4, 0.3) && !solid(0, 11, 0.3), 'the beam, and the air under and over it');
  }
});

test('it stands where it is put, turned clockwise from north, and only the first part has a shape for far away', () => {
  const parts = modelParts(model([[-1, 1, 0, 3, 0, 20], [-1, 1, 2, 5, 0, 20]], [[-1, 1, 0, 5, 0, 20]]), { place, at: [100, 50], heading: Math.PI / 2, lot: 7, clears: [[0, 20]] });
  const east = parts.flatMap((p) => p.solid.points.map((q) => q[0])), north = parts.flatMap((p) => p.solid.points.map((q) => q[2]));
  assert.deepEqual([Math.min(...east), Math.max(...east), Math.min(...north), Math.max(...north)].map((v) => Math.round(v)), [100, 120, 49, 51]);
  assert.deepEqual(parts.map((p) => [p.lot, p.far?.triangles.length]), [[7, 12], [8, 0]]);
  assert.deepEqual(parts[0].clears?.map((c) => c.map(Math.round)), [[120, 50]]);
});

test('a tile keeps all its parts, also one as large as another beside it, and one low over the ground', async () => {
  // Two blocks on each other of the same plan and height above their ground: the city's own records drop such a twin.
  const parts = modelParts(model([[-5, 5, 0, 10, -5, 5], [-5, 5, 9.5, 10.2, -5, 5]]), { place, lot: 1 });
  const low = modelParts(model([[-9, 9, 0, 1, -9, 9]]), { place, lot: 5 });
  const tile = decodeCityTile(await bakeCityTile({ z: 14, ...tileOf(place.lat, place.lon, 14) }, async function* () { yield* [...parts, ...low]; } as never));
  assert.equal(parts.length, 2);
  assert.equal(tile.buildings.length, 3);
});

test('only what stands on the ground goes down into it: a pool just over it stays', () => {
  const heights = (y0: number, tall: number) => modelParts(model([[-5, 5, y0, y0 + tall, -5, 5]]), { place, lot: 1 }).flatMap((p) => facesOf(p.solid, p).points.map(([, y]) => y));
  assert.ok(Math.min(...heights(0.19, 0.06)) > 0.18, 'the pool');
  assert.ok(Math.min(...heights(0, 3)) < -1, 'what stands on the ground');
});

test('a bridge is cut in lengths, none of its pieces in two, with its heights from the sea', async () => {
  const deck: Box[] = [-800, -500, -200, 100, 400].map((z) => [-5, 5, 60, 62, z, z + 300]);
  const parts = modelParts(model([...deck, [-6, -5, 0, 90, -10, 10]], [[-5, 5, 60, 62, -800, 700]]), { place, bridge: true, heading: Math.PI / 2, lot: 3 });
  assert.ok(parts.every((p) => p.bridge && p.solid.points.every(([x, , z]) => Math.max(Math.abs(x), Math.abs(z)) < 320)));
  const reach = parts.filter((p) => p.solid.points.length).map((p) => { const { lon } = p.centre, east = (lon - place.lon) * 111_320 * Math.cos(Math.PI / 4), xs = p.solid.points.map(([x]) => x + east); return [Math.min(...xs), Math.max(...xs)]; });
  assert.ok(Math.abs(Math.min(...reach.map((r) => r[0])) + 800) < 3 && Math.abs(Math.max(...reach.map((r) => r[1])) - 700) < 3, 'all of it, along the heading');
  assert.equal(count(parts), 6 * 12 - 2 * 2 * 4, 'all but the ends that touch');
  const tile = decodeCityTile(await bakeCityTile({ z: 14, ...tileOf(place.lat, place.lon, 14) }, async function* () { yield* parts; } as never));
  assert.ok(tile.buildings.length && tile.buildings.every((b) => b.sea));
});
