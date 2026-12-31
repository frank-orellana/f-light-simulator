import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flyingArea, geoToLocal, heightAt, insideField, waterAt } from '../src/map.ts';
import { findMap, isSelfContained, MAPS } from '../src/maps.ts';
import { withBuildings } from '../src/buildings.ts';
import { MARSHFIELD_BUILDINGS } from './marshfieldBuildings.ts';
import { MARSHFIELD, RUNWAY_HEADING, RUNWAY_LENGTH } from '../src/marshfield.ts';
import { TOWN_AIRFIELD as map } from '../src/town.ts';
import { ComponentAirplane } from '../src/airplane.ts';
import { cadetSpec } from '../src/aircraft.ts';
import { FlightSession } from '../src/session.ts';
import { fieldWorld, touch } from '../src/world.ts';

const CADET = cadetSpec();

test('the field is flat inside, with hills only beyond the perimeter', () => {
  const { following, ground } = map.perimeter;
  for (const [x, z] of [[0, 0], [following, following], [-following - 140, 0]]) assert.equal(heightAt(map, x, z), 0);
  const far = [[4500, 0], [0, -4500], [3500, 3500]].map(([x, z]) => heightAt(map, x, z));
  assert.ok(far.every((h) => h > 0 && h <= map.hills.height));
  assert.ok(insideField(map, following - 1, 1 - following));
  assert.equal(insideField(map, following + 1, 0), false);
  assert.ok(insideField(map, ground - 1, 0, true));
  assert.equal(insideField(map, ground + 1, 0, true), false);
});

test('aircraft start on the map start', () => {
  const s = new FlightSession(map, new ComponentAirplane(CADET)).aircraft.state;
  assert.deepEqual([s.position[0], s.position[2]], [map.start[0], map.start[2]]);
});

test('trees are the same every time and keep clear of the runway', () => {
  assert.ok(map.trees.length > 150);
  assert.ok(map.trees.every((t) => !(Math.abs(t.x) < 30 && Math.abs(t.z) < 160)));
  assert.ok(map.trees.some((t) => insideField(map, t.x, t.z)));
  const world = fieldWorld(map);
  assert.ok(map.trees.every((t) => world.heightAt(t.x, t.z) === heightAt(map, t.x, t.z)), 'a tree on a structure');
});

test('the airfield: aircraft start on the small strip, structures sit inside the field', () => {
  const s = new FlightSession(map, new ComponentAirplane(CADET)).aircraft.state;
  const strip = fieldWorld(map).touchAt([map.start[0], 0.01, map.start[2]], touch());
  assert.equal(strip.surface, 'asphalt');
  assert.ok(s.position[1] > 0.03 && s.position[1] < 0.03 + CADET.gearHeight);
  assert.ok(map.structures.every((b) => insideField(map, b.x, b.z)));
  assert.ok(map.structures.some((b) => b.kind === 'building' && b.top > 5 && b.length >= 30), 'a roof to land on');
});

test('maps: Marshfield first, then the town airfield; unknown ids give the first', () => {
  assert.deepEqual(MAPS.map((m) => m.id), ['marshfield', 'town']);
  assert.equal(findMap('town'), map);
  assert.equal(findMap('atlantis'), MARSHFIELD);
});

test('Marshfield is on real coordinates: runway 6/24 is 1,189 m long, about 46° true', () => {
  assert.ok(Math.abs(RUNWAY_LENGTH - 1189) < 3, `length ${RUNWAY_LENGTH}`);
  assert.ok(Math.abs(RUNWAY_HEADING * 180 / Math.PI - 46) < 1);
  // One minute of latitude is about 1,852 m (a nautical mile).
  const [, north] = geoToLocal(MARSHFIELD.origin!, MARSHFIELD.origin!.lat + 1 / 60, MARSHFIELD.origin!.lon);
  assert.ok(Math.abs(north - 1852) < 5);
  // Aircraft start on the runway, facing along it, in sight of the pilot.
  const s = new FlightSession(MARSHFIELD, new ComponentAirplane(CADET)).aircraft.state;
  assert.equal(fieldWorld(MARSHFIELD).touchAt([s.position[0], 0.01, s.position[2]], touch()).surface, 'asphalt');
  const ahead = [2 * (s.orientation[1] * s.orientation[3]), 0, 1 - 2 * s.orientation[1] ** 2];
  assert.ok(Math.abs(Math.atan2(ahead[0], ahead[2]) - RUNWAY_HEADING) < 1e-6);
  const [px, , pz] = MARSHFIELD.pilot;
  assert.ok(Math.hypot(s.position[0] - px, s.position[2] - pz) < 60);
  // The pilot stands on the runway, beside the aircraft; the taxiway is paved; the airport has its hangars.
  const world = fieldWorld(withBuildings(MARSHFIELD, MARSHFIELD_BUILDINGS));
  assert.equal(world.touchAt([px, 0.01, pz], touch()).surface, 'asphalt');
  const h = RUNWAY_HEADING, along = -100, across = -72;
  const taxiway = [along * Math.sin(h) + across * Math.cos(h), 0.01, along * Math.cos(h) - across * Math.sin(h)] as const;
  assert.equal(world.touchAt([...taxiway], touch()).surface, 'asphalt');
  const { structures } = withBuildings(MARSHFIELD, MARSHFIELD_BUILDINGS);
  assert.ok(structures.filter((s) => s.kind === 'hangar').length >= 5);
  assert.ok(structures.filter((s) => s.kind === 'house').length > 1000);
  assert.ok(structures.some((s) => s.kind === 'runway'), 'and its paving');
});

test('Marshfield has water: the sea north-east, none at the start, the runway or the pilot', () => {
  const water = MARSHFIELD.water!;
  assert.ok(waterAt(water, 2400, 2400)); // the bay, beyond the beach
  assert.ok(!waterAt(water, MARSHFIELD.start[0], MARSHFIELD.start[2]));
  assert.ok(!waterAt(water, 0, 0)); // the airport reference point, on the runway
  assert.ok(!waterAt(water, MARSHFIELD.pilot[0], MARSHFIELD.pilot[2]));
  assert.ok(!waterAt(water, 9999, 0)); // beyond the grid: dry
  const t = touch();
  assert.equal(fieldWorld(MARSHFIELD).touchAt([2400, -0.1, 2400], t).surface, 'water');
});

test('following views fly as far as the world terrain is baked; the RC pilot keeps the aircraft in sight', () => {
  assert.equal(flyingArea(map).x1, map.perimeter.following, 'no world terrain');
  assert.equal(flyingArea(MARSHFIELD).x1, MARSHFIELD.worldReach);
  assert.ok(insideField(MARSHFIELD, 9000, -9000));
  assert.ok(!insideField(MARSHFIELD, 9000, 0, true, 2));
  assert.ok(flyingArea(MARSHFIELD, true, 30).x1 <= MARSHFIELD.perimeter.following);
});

test("the town airfield's windsock stands on open ground inside the field", async () => {
  const { TOWN_AIRFIELD } = await import('../src/town.ts');
  const sock = TOWN_AIRFIELD.airportMeta!.windsock!;
  for (const s of TOWN_AIRFIELD.structures ?? []) {
    const inside = Math.abs(sock.x - s.x) < (s.width ?? 0) / 2 + 8 && Math.abs(sock.z - s.z) < (s.length ?? 0) / 2 + 8;
    assert.ok(!inside, `windsock on ${s.kind} at ${s.x}, ${s.z}`);
  }
});

test('only a made-up map is whole without the places server', () => {
  assert.equal(isSelfContained('town'), true);
  assert.equal(isSelfContained('marshfield'), false, 'a real place has scenery around it to stream');
  assert.equal(isSelfContained('kbos'), false, 'not in the game itself');
});
