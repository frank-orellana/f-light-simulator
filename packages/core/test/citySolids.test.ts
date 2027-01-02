import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyCover, setCover, type CityBuilding, type CityTile } from '../src/cityModels.ts';
import { CitySolids, restsOf, standsAt } from '../src/citySolids.ts';
import type { FieldMap, Structure } from '../src/map.ts';
import type { Vec3 } from '../src/math.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';
import { fieldWorld, touch } from '../src/world.ts';
import { WorldGround } from '../src/worldTiles.ts';

const rect = { x0: 0, z0: 0, x1: 1000, z1: 1000 };
/** A block round (u, v); its floor is left out where it stands on the ground, as in the files. */
function block(u: number, v: number, [w, y0, y1, d]: [number, number, number, number], sea = false): CityBuilding {
  const x = w / 2, z = d / 2;
  const points = [-x, y0, -z, x, y0, -z, x, y0, z, -x, y0, z, -x, y1, -z, x, y1, -z, x, y1, z, -x, y1, z];
  const face = (...c: number[]) => ({ corners: [c[0], c[2], c[1], c[3], c[5], c[4]], start: 0, length: 0 });
  const faces = [face(4, 7, 6, 4, 6, 5), face(0, 4, 5, 0, 5, 1), face(1, 5, 6, 1, 6, 2), face(2, 6, 7, 2, 7, 3), face(3, 7, 4, 3, 4, 0)];
  if (sea) faces.push(face(0, 1, 2, 0, 2, 3));
  return { u, v, tall: y1, facade: 'plain', wall: [1, 1, 1], roof: [1, 1, 1], sea, points, faces, large: faces.length, own: faces.length };
}
function world(tile: Partial<CityTile>, structures: Structure[] = []) {
  const origin = { lat: 42.36, lon: -71, elevation: 5 }, ground = new WorldGround(origin), city = ground.city = new CitySolids();
  city.add('t', { cover: emptyCover(), buildings: [], ...tile }, rect);
  const map: FieldMap = { ...TOWN_AIRFIELD, origin, structures, trees: [], bumps: undefined, hills: { from: 1e6, ramp: 1, height: 0 }, water: undefined, terrain: undefined, objects: undefined, world: ground };
  return { city, is: fieldWorld(map) };
}
const at = (is: ReturnType<typeof world>['is'], p: Vec3, from?: Vec3) => {
  const { depth, normal, surface } = is.touchAt(p, touch(), from);
  return { depth: Math.round(depth * 100) / 100, normal: normal.map((n) => Math.round(n) + 0), surface };
};

test('a city\'s building is left by the face it was come in by, and stood on', () => {
  const { is } = world({ buildings: [block(0.5, 0.5, [20, -1.2, 30, 40])] });
  assert.deepEqual(at(is, [490.5, 10, 500], [489.9, 10, 500]), { depth: 0.5, normal: [-1, 0, 0], surface: 'concrete' });
  assert.deepEqual(at(is, [500, 10, 519.7], [500, 10, 520.2]), { depth: 0.3, normal: [0, 0, 1], surface: 'concrete' });
  assert.deepEqual(at(is, [500, 29.6, 500], [500, 30.1, 500]), { depth: 0.4, normal: [0, 1, 0], surface: 'concrete' });
  assert.deepEqual(at(is, [490.02, 29.95, 500], [489.9, 29.95, 500]).normal, [0, 1, 0]); // a kerb is ridden up
  assert.deepEqual(at(is, [509, 10, 500]), { depth: 1, normal: [1, 0, 0], surface: 'concrete' }); // the nearest
  assert.equal(is.heightAt(500, 500), 30);
  const { is: edge } = world({ buildings: [block(0.50595, 0.5, [20, -1.2, 30, 40])] }); // its wall is 5 cm before a cell's edge
  assert.deepEqual(at(edge, [496.05, 10, 500], [495.8, 10, 500]), { depth: 0.1, normal: [-1, 0, 0], surface: 'concrete' });
  assert.equal(is.heightAt(489, 500), 0);
  assert.equal(at(is, [500, 31, 500]).surface, 'grass');
});

test('a wall whose triangles are out of one plane does not throw what touches it over the roof', () => {
  const flat = block(0.5, 0.5, [20, -1.2, 30, 40]);
  // A corner of the roof stands out: under it, the wall leans in.
  const bent = { ...flat, points: Array.from(flat.points, (v, i) => (i === 3 * 4 ? v - 0.06 : v)) };
  const { is } = world({ buildings: [bent] });
  assert.ok(at(is, [489.985, 3, 500], [489.9, 3, 500]).depth <= 0); // under the roof, and in front of the wall
  assert.deepEqual(at(is, [490.2, 3, 500], [489.9, 3, 500]).normal, [-1, 0, 0]);
});

test('a bridge stands over the sea: flown under, not through', () => {
  const { is } = world({ buildings: [block(0.5, 0.5, [400, 20, 22, 10], true)] }); // the sea is at -5
  assert.ok(at(is, [400, 10, 500]).depth < 0);
  assert.deepEqual(at(is, [400, 15.2, 500], [400, 14.9, 500]), { depth: 0.2, normal: [0, -1, 0], surface: 'concrete' });
  assert.equal(is.heightAt(400, 500), 17);
});

test('the bridges of a rectangle are asked for with their places, until their tile goes', () => {
  const { city } = world({ buildings: [block(0.5, 0.5, [400, 20, 22, 10], true), block(0.1, 0.1, [10, 0, 9, 10])] });
  const before = city.changes, here = { x0: 690, z0: 490, x1: 800, z1: 600 };
  assert.deepEqual(city.bridgesIn(here).map(({ x, z, x0, x1 }) => [x, z, x0, x1]), [[500, 500, 300, 700]]);
  assert.deepEqual(city.bridgesIn({ ...here, x0: 701 }), []);
  city.remove('t');
  assert.deepEqual([city.bridgesIn(here), city.changes], [[], before + 1]);
});

test('a bridge cut into parts, its deck\'s top in one and its underside in the next: still flown under', () => {
  const whole = block(0.5, 0.5, [400, 20, 22, 10], true);
  const under = whole.faces.length - 1; // the underside, last
  const top: CityBuilding = { ...whole, faces: whole.faces.slice(0, under), large: under, own: under };
  const bottom: CityBuilding = { ...whole, tall: 20, faces: whole.faces.slice(under), large: 1, own: 1 };
  const { is } = world({ buildings: [top, bottom] }); // the sea is at -5
  assert.ok(at(is, [400, 10, 500]).depth < 0);
  assert.deepEqual(at(is, [400, 15.2, 500], [400, 14.9, 500]), { depth: 0.2, normal: [0, -1, 0], surface: 'concrete' });
  assert.equal(at(is, [400, 16, 500]).surface, 'concrete'); // inside the deck
  assert.equal(is.heightAt(400, 500), 17);
  assert.equal(is.heightAt(400, 500, 10), 0); // what is under it
});

test('a deck that is one sheet with two sides is flown under, whichever side comes first', () => {
  const whole = block(0.5, 0.5, [400, 22, 22, 10], true), top = whole.faces[0], under = whole.faces.at(-1)!;
  for (const faces of [[top, under], [under, top]]) {
    const { is } = world({ buildings: [{ ...whole, faces, large: 2, own: 2 }] }); // the sea is at -5
    assert.ok(at(is, [400, 10, 500]).depth < 0);
    assert.equal(is.heightAt(400, 500), 17);
  }
});

test('a bridge\'s bar whose side leans out by a hair is flown under, not into a wall below it', () => {
  const bar = block(0.5, 0.5, [400, 20, 22, 10], true), points = Array.from(bar.points);
  for (const i of [6, 7]) points[3 * i + 2] += 0.01; // the top is 1 cm wider than the underside
  const { is } = world({ buildings: [{ ...bar, points }] }); // the sea is at -5
  assert.ok(at(is, [500, 10, 505.005]).depth < 0);
  assert.ok(at(is, [500, 16, 505.001]).depth >= 0); // in the bar
});

test('a deck stays solid under a post that stands in it and leans out by a hair', () => {
  const deck = block(0.5, 0.5, [400, 20, 22, 10], true), post = block(0.5, 0.5, [2, 20.8, 23, 2], true), points = Array.from(post.points);
  for (const i of [6, 7]) points[3 * i + 2] += 0.08;
  const { is } = world({ buildings: [deck, { ...post, points }] }); // the sea is at -5
  assert.equal(at(is, [500, 15.05, 501.03]).surface, 'concrete');
  assert.ok(at(is, [500, 14, 501.03]).depth < 0);
});

test('a gap of 2 cm between the undersides of a deck is no wall below it; a thin plate is solid', () => {
  const whole = block(0.5, 0.5, [400, 20, 22, 10], true), points = Array.from(whole.points), n = points.length / 3;
  points.push(-0.01, 20, -5, -0.01, 20, 5, 0.01, 20, -5, 0.01, 20, 5);
  const under = (a: number, b: number, c: number, d: number) => ({ corners: [a, c, b, a, d, c], start: 0, length: 0 });
  // As block() has its underside (0, 1, 2, 3), but in two halves that do not meet.
  const faces = [...whole.faces.slice(0, 5), under(0, n, n + 1, 3), under(n + 2, 1, 2, n + 3)];
  const { is } = world({ buildings: [{ ...whole, points, faces, large: faces.length, own: faces.length }] });
  for (const x of [499.995, 500, 500.005]) assert.ok(at(is, [x, 10, 500]).depth < 0, `${x}`);
  assert.equal(at(is, [500, 16, 500]).surface, 'concrete'); // in the deck
  const { is: plate } = world({ buildings: [block(0.5, 0.5, [0.06, 0, 22, 10], true)] });
  assert.equal(at(plate, [500, 5, 500]).surface, 'concrete');
});

test('a pier that ends in another part\'s deck stays solid; beside it, under the deck, is open', () => {
  const deck = block(0.5, 0.5, [400, 20, 22, 10], true), pier = block(0.5, 0.5, [4, 0, 21, 4], true); // its top is over the deck's underside
  const { is } = world({ buildings: [deck, pier] }); // the sea is at -5
  assert.deepEqual(at(is, [500.5, 5, 498.4]), { depth: 0.4, normal: [0, 0, -1], surface: 'concrete' });
  assert.ok(at(is, [500.5, 5, 496]).depth < 0);
});

test('two buildings wall to wall: no way out leads into the other', () => {
  const { is } = world({ buildings: [block(0.5, 0.5, [20, -1.2, 30, 20]), block(0.52, 0.5, [20, -1.2, 30, 20])] });
  assert.deepEqual(at(is, [509, 10, 493]).normal, [0, 0, -1]);
});

test('where the city\'s model stands the map\'s own box is not solid; it is again without the tile', () => {
  const box: Structure = { kind: 'building', x: 300, z: 300, width: 40, length: 40, top: 12, surface: 'concrete' }, other = { ...box, x: 700 };
  const cover = emptyCover();
  for (let u = 0.27; u < 0.33; u += 0.001) for (let v = 0.27; v < 0.33; v += 0.001) setCover(cover, u, v);
  const { is, city } = world({ cover, buildings: [block(0.3, 0.3, [30, -1.2, 8, 30])] }, [box, other]);
  assert.deepEqual([is.heightAt(300, 300), is.heightAt(318, 300), is.heightAt(700, 300)], [8, 0, 12]);
  assert.ok(at(is, [318, 5, 300]).depth < 0);
  city.remove('t');
  assert.ok(city.empty);
  assert.deepEqual([is.heightAt(300, 300), at(is, [318, 5, 300]).surface], [12, 'concrete']);
});

test('a slab that runs in under the ground: what rolls there is on the ground, not down on the slab', () => {
  const { is } = world({ buildings: [block(0.5, 0.5, [400, 2, 4.9, 10], true)] }); // its top is 0.1 m under the ground
  assert.deepEqual(at(is, [400, -0.15, 500], [400, -0.05, 500]), { depth: 0.15, normal: [0, 1, 0], surface: 'grass' });
  assert.equal(is.heightAt(400, 500), 0);
});

/** Even numbers in 0..1, the same each run (mulberry32). */
function dice(seed: number) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ seed >>> 15, seed | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
test('what is solid among hundreds of leaning bars and slabs is as it was when every face was asked', () => {
  // Bars of a bridge in three parts and of a building, turned and leaning any way, from hair-thin to 9 m: with upright sides, tiny
  // faces and sides that lean by a hair. The numbers are of citySolids.ts on 2027-01-01, before its faces had lists by place.
  const R = dice(4), bars = (n: number, sea: boolean, u: number): CityBuilding => {
    const points: number[] = [], faces: CityBuilding['faces'] = [];
    for (let i = 0; i < n; i++) {
      const at = points.length / 3, c = [R() * 30 - 15, R() * 14, R() * 30 - 15], half = [0, 1, 2].map(() => 10 ** (R() * 2.6 - 1.8) * (R() < 0.1 ? 1e-3 : 1)), lean = [0, 1e-9, 1e-4, 0.03, 0.4][Math.floor(R() * 5)] * (R() - 0.5), turn = R() < 0.3 ? 0 : R() * 2 - 1, t = Math.sqrt(1 - turn * turn);
      for (const [x, y, z] of [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1], [-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]]) {
        const a = x * half[0] + lean * y * half[1], b = y * half[1] - lean * x * half[0], d = z * half[2];
        points.push(c[0] + a * t + d * turn, c[1] + b, c[2] - a * turn + d * t);
      }
      for (const [p, q, r, s] of [[4, 7, 6, 5], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0], [0, 1, 2, 3]]) faces.push({ corners: [at + p, at + r, at + q, at + p, at + s, at + r], start: 0, length: 0 });
    }
    return { ...block(u, 0.5, [1, 0, 30, 1], sea), points, faces, large: faces.length, own: faces.length };
  };
  const { city } = world({ buildings: [bars(90, true, 0.5), bars(40, true, 0.502), bars(2, true, 0.498), bars(60, false, 0.54)] });
  let solid = 0, deep = 0, up = 0, roofs = 0;
  const out = { depth: 0, normal: [0, 0, 0] as Vec3 };
  for (let i = 0; i < 30_000; i++) {
    const p: Vec3 = [480 + R() * 80, R() * 18 - 2, 480 + R() * 40], from: Vec3 = [p[0] + R() - 0.5, p[1] + R() - 0.5, p[2] + R() - 0.5];
    if (city.wayOut(p, out, () => 0, 0, i % 2 ? from : undefined)) { solid++; deep += out.depth; up += out.normal[1]; }
    roofs += Math.max(-10, city.topAt(p[0], p[2], () => 0, 0, i % 3 ? p[1] : Infinity));
  }
  assert.deepEqual([solid, deep.toFixed(6), up.toFixed(6), roofs.toFixed(4)], [655, '394.897366', '15.302103', '-232480.3754']);
});

test('of a map\'s building that the city\'s model has in part, what it leaves bare stays', () => {
  const cover = emptyCover(), b = { u: 0.5, v: 0.5, width: 50, length: 150, heading: 0.5, eave: 20, ridge: 30 }, sin = Math.sin(0.5), cos = Math.cos(0.5);
  const build = (to: number) => { for (let x = -25; x <= 25; x++) for (let z = -75; z <= to; z++) setCover(cover, 0.5 + (x * cos + z * sin) / 1000, 0.5 + (z * cos - x * sin) / 1000); };
  build(20);
  assert.ok(standsAt(cover, b.u, b.v, b.width, b.length, b.heading, 1000, 1000));
  const rests = restsOf(cover, b, 1000, 1000);
  assert.equal(rests.length, 1);
  const [{ u, v, width, length, eave, ridge }] = rests, x = (u - 0.5) * 1000, z = (v - 0.5) * 1000;
  assert.ok(Math.abs(width - 50) < 5 && Math.abs(length - 55) < 5, `${width} ${length}`);
  assert.ok(Math.abs(x * sin + z * cos - 47.5) < 3 && Math.abs(x * cos - z * sin) < 3);
  assert.deepEqual([eave, ridge], [25, 25]);
  build(70); // only a strip is left
  assert.deepEqual(restsOf(cover, b, 1000, 1000), []);
});
