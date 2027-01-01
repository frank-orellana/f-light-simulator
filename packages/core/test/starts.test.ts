import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { AircraftState, FlightModel } from '../src/flightModel.ts';
import { NEUTRAL } from '../src/input.ts';
import type { FieldMap } from '../src/map.ts';
import { MARSHFIELD } from '../src/marshfield.ts';
import type { Vec3 } from '../src/math.ts';
import { fieldMapFromManifest, type PlaceManifest } from '../src/place.ts';
import { FlightSession, OUTSIDE_RESET } from '../src/session.ts';
import { chosenStart, LISTED_STARTS, onMap, readStart, startFits, startPoints, usualStart } from '../src/starts.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';

const place = (slug: string): FieldMap => fieldMapFromManifest(
  JSON.parse(readFileSync(new URL(`../../../apps/web/public/places/${slug}/place.json`, import.meta.url), 'utf8')) as PlaceManifest, '');
const near = (a: number, b: number, by = 0.5) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);

class Parked implements FlightModel {
  restHeight() { return 0; }
  state!: AircraftState;
  constructor() { this.reset([0, 0, 0]); }
  reset(at: Vec3) {
    this.state = { position: [...at], velocity: [0, 0, 0], orientation: [0, 0, 0, 1], rates: [0, 0, 0], onGround: true, crashed: false };
  }
  step() {}
}

test('every map has a place to start for every kind of aircraft', () => {
  for (const map of [MARSHFIELD, TOWN_AIRFIELD, ...['kbos', 'kowd', 'ktvl', 'marshfield', 'mslp'].map(place)]) {
    for (const kind of ['airplane', 'helicopter', 'rcAirplane', 'rcHelicopter', 'drone'] as const) {
      const points = startPoints(map, kind);
      assert.ok(points.length > 0, `${map.id} ${kind}`);
      assert.equal(new Set(points.map((p) => p.id)).size, points.length, `${map.id}: an id twice`);
      for (const p of points) {
        assert.ok(p.runway || LISTED_STARTS.includes(p.id));
        assert.ok(onMap(map, p.x, p.z), `${map.id} ${p.id}`);
      }
    }
  }
});

test("a runway's end: past its displaced threshold, facing down the runway it is named by", () => {
  const strip: FieldMap = { ...TOWN_AIRFIELD, id: 'x', structures: [{
    kind: 'runway', x: 10, z: 0, width: 30, length: 1000, heading: 0, top: 0, surface: 'asphalt',
    runway: { id: '36/18', ends: [{ id: '36', displacedThreshold_m: 100 }, { id: '18', displacedThreshold_m: 0 }] },
  }] };
  const [a, b] = startPoints(strip, 'airplane');
  assert.equal(a.runway, '36');
  near(a.x, 10); near(a.z, -370); near(Math.cos(a.heading), 1);
  assert.equal(b.runway, '18');
  near(b.x, 10); near(b.z, 470); near(Math.cos(b.heading), -1);
});

test('only RC aircraft start anywhere, and only on the map; the choice is for its own map', () => {
  const at = { map: 'marshfield', at: [900, 400] as [number, number], heading: 1 };
  assert.deepEqual(chosenStart(MARSHFIELD, 'drone', at)?.position, [900, 0, 400]);
  assert.ok(chosenStart(MARSHFIELD, 'rcAirplane', at)?.pilot);
  assert.equal(chosenStart(MARSHFIELD, 'airplane', at), undefined);
  assert.equal(chosenStart(MARSHFIELD, 'helicopter', at), undefined);
  assert.equal(chosenStart(TOWN_AIRFIELD, 'drone', at), undefined);
  assert.equal(chosenStart(MARSHFIELD, 'drone', { ...at, at: [30_000, 0] }), undefined);
  assert.equal(chosenStart(MARSHFIELD, 'airplane', { map: 'marshfield', id: 'runway-24' })?.pilot, undefined);
  assert.equal(chosenStart(MARSHFIELD, 'airplane', { map: 'marshfield', id: 'houses' }), undefined);
});

test('a stored choice is checked', () => {
  assert.deepEqual(readStart({ map: 'town', id: 'apron', more: 1 }), { map: 'town', id: 'apron' });
  assert.deepEqual(readStart({ map: 'town', at: [1, 2], heading: 0 }), { map: 'town', at: [1, 2], heading: 0 });
  for (const bad of [undefined, 'x', {}, { map: 'town' }, { map: 'town', at: [1] , heading: 0 }, { map: 'town', at: [1, NaN], heading: 0 }]) assert.equal(readStart(bad), undefined);
});

test('the flying area is round a start far from the middle of the map', () => {
  const session = new FlightSession(MARSHFIELD, new Parked());
  session.startAt = chosenStart(MARSHFIELD, 'drone', { map: 'marshfield', at: [8000, -7000], heading: 0 });
  session.standing = true;
  session.reset();
  for (let i = 0; i < OUTSIDE_RESET + 1; i++) session.update(1, NEUTRAL, true);
  assert.equal(session.status.outside, false);
  const { area } = session.status;
  assert.deepEqual([(area.x0 + area.x1) / 2, (area.z0 + area.z1) / 2], [8000, -7000]);
  // Following it, all of the map stays open, and there is room past the start.
  session.standing = false;
  session.update(1, NEUTRAL, true);
  assert.deepEqual(session.status.area, { x0: -10_000, x1: 13_000, z0: -12_000, z1: 10_000 });
});

test('water is no place to start', () => {
  const session = new FlightSession(MARSHFIELD, new Parked()), grid = MARSHFIELD.water!;
  const wet = (at: [number, number]) => {
    session.startAt = { position: [at[0], 0, at[1]], heading: 0 };
    return session.startWet();
  };
  const row = grid.rows.findIndex((r) => r.length > 0);
  assert.equal(wet([(grid.rows[row][0] + 0.5) * grid.cell - grid.reach, (row + 0.5) * grid.cell - grid.reach]), true);
  assert.equal(wet([MARSHFIELD.start[0], MARSHFIELD.start[2]]), false);
});

test('what floats starts on water only, and nothing else there', () => {
  const boston = place('kbos'), ids = (kind: Parameters<typeof startPoints>[1]) => startPoints(boston, kind).map((p) => p.id);
  assert.deepEqual(ids('seaplane'), ['harbour', 'charlesRiver']);
  for (const kind of ['airplane', 'helicopter', 'drone'] as const) assert.ok(!ids(kind).includes('harbour') && !startFits('kbos', kind, { map: 'kbos', id: 'harbour' }));
  assert.ok(startFits('kbos', 'seaplane', { map: 'kbos', id: 'harbour' }) && !startFits('kbos', 'seaplane', { map: 'kbos', id: 'runway-09' }));
});

/** A map with no runway, where the National Mall is. */
const MALL: FieldMap = { ...TOWN_AIRFIELD, id: 'national-mall', origin: { lat: 38.8895, lon: -77.0353, elevation: 5 }, structures: [], spots: undefined };

test('with no runway a full-size airplane starts flying, and nothing else does', () => {
  assert.deepEqual(startPoints(MALL, 'airplane').map((p) => p.id), ['overPotomac']);
  assert.ok(chosenStart(MALL, 'airplane', { map: 'national-mall', id: 'overPotomac' })?.spawn?.agl);
  assert.ok(usualStart(MALL, 'airplane')?.spawn?.speed);
  for (const kind of ['helicopter', 'rcAirplane', 'rcHelicopter', 'drone'] as const) {
    assert.ok(startPoints(MALL, kind).length > 1 && startPoints(MALL, kind).every((p) => !p.spawn), kind);
    assert.ok(!startFits('national-mall', kind, { map: 'national-mall', id: 'overPotomac' }));
  }
  assert.equal(usualStart(MALL, 'seaplane')?.spawn, undefined); // on the river
  const field: FieldMap = { ...MALL, id: 'field' };
  assert.deepEqual(usualStart(field, 'airplane')?.position, field.start);
  assert.ok(usualStart(field, 'airplane')?.spawn);
  assert.equal(usualStart(TOWN_AIRFIELD, 'airplane')?.spawn, undefined);
});

test('in the town a full-size airplane starts on the main runway, RC airplanes on their strip', () => {
  const at = usualStart(TOWN_AIRFIELD, 'airplane')!;
  assert.ok(startPoints(TOWN_AIRFIELD, 'airplane').some((p) => p.x === at.position[0] && p.z === at.position[2]), 'a place with room for it');
  assert.equal(at.spawn, undefined);
  assert.equal(usualStart(TOWN_AIRFIELD, 'rcAirplane'), undefined); // the map's own start
});

test('at Hoover Dam a full-size helicopter starts on the car park, not on the slope under the airplane', () => {
  const slope = { position: [1810, 0, 1725] as [number, number, number], heading: 226 * Math.PI / 180 };
  const dam: FieldMap = { ...MALL, id: 'hoover-dam', spots: { airplane: slope, helicopter: slope } };
  assert.deepEqual(usualStart(dam, 'helicopter')?.position, [380, 0, -50]);
  assert.ok(usualStart(dam, 'airplane')?.spawn?.agl);
});

test('at the Grand Canyon a full-size airplane starts flying over the rim, all else on the ground', () => {
  const canyon: FieldMap = { ...MALL, id: 'grand-canyon', origin: { lat: 36.088, lon: -112.1, elevation: 2400 } };
  assert.deepEqual(startPoints(canyon, 'airplane').map((p) => p.id), ['overRim']);
  assert.ok(usualStart(canyon, 'airplane')?.spawn?.agl);
  for (const kind of ['helicopter', 'rcAirplane', 'rcHelicopter', 'drone'] as const) {
    assert.deepEqual(startPoints(canyon, kind).map((p) => p.id), ['shoshoneTrail', 'boatBeach', 'plateauPoint'], kind);
  }
  assert.deepEqual(startPoints(canyon, 'seaplane'), []); // rapids, not water to take off from
});

test('at Monument Valley a full-size airplane starts flying, all else on the ground', () => {
  const valley: FieldMap = { ...MALL, id: 'monument-valley', origin: { lat: 37, lon: -110.095, elevation: 1700 } };
  assert.deepEqual(startPoints(valley, 'airplane').map((p) => p.id), ['overValley']);
  assert.ok(usualStart(valley, 'airplane')?.spawn?.agl);
  for (const kind of ['helicopter', 'rcAirplane', 'rcHelicopter', 'drone'] as const) {
    assert.deepEqual(startPoints(valley, kind).map((p) => p.id), ['visitorCentre', 'johnFordPoint'], kind);
  }
  assert.deepEqual(startPoints(valley, 'seaplane'), []); // no water at all
});

test('at the Hoover Dam a full-size airplane starts flying, a seaplane floats, and all else has the car park and the powerhouse', () => {
  const dam: FieldMap = { ...MALL, id: 'hoover-dam', origin: { lat: 36.0153, lon: -114.7384, elevation: 330 } };
  const ids = (kind: Parameters<typeof startPoints>[1]) => startPoints(dam, kind).map((p) => p.id);
  assert.deepEqual([ids('airplane'), ids('seaplane'), ids('helicopter')], [['overLakeMead'], ['lakeMead'], ['damCarPark', 'powerhouseRoof']]);
  assert.ok(usualStart(dam, 'airplane')?.spawn?.agl);
  for (const kind of ['rcAirplane', 'rcHelicopter', 'drone'] as const) assert.deepEqual(ids(kind), ['damCarPark', 'powerhouseRoof'], kind);
});

test('at San Francisco the bridge and Alcatraz have room for what hovers, and an airplane may start facing the bridge', () => {
  const bay: FieldMap = { ...MALL, id: 'ksfo', origin: { lat: 37.61880555, lon: -122.37541666, elevation: 4 } };
  const ids = (kind: Parameters<typeof startPoints>[1]) => startPoints(bay, kind).map((p) => p.id);
  for (const kind of ['helicopter', 'rcHelicopter', 'drone'] as const) for (const id of ['goldenGateBridge', 'alcatraz']) assert.ok(ids(kind).includes(id), `${kind} ${id}`);
  assert.deepEqual(ids('airplane'), ['overGoldenGate']);
});

test('after a crash an airplane that started flying starts flying again', () => {
  const spawns: unknown[] = [], model = new (class extends Parked {
    override reset(at: Vec3, _heading?: number, spawn?: unknown) { super.reset(at); spawns?.push(spawn); }
  })();
  const session = new FlightSession(MALL, model);
  session.startAt = usualStart(MALL, 'airplane');
  spawns.length = 0;
  model.state.crashed = true;
  for (let i = 0; i < 40 && !spawns.length; i++) session.update(0.5, NEUTRAL, true);
  assert.deepEqual(spawns, [session.startAt!.spawn]);
  assert.deepEqual([model.state.position[0], model.state.position[2]], [session.startAt!.position[0], session.startAt!.position[2]]);
});

test('at San Francisco drones and RC start by the Golden Gate, an airplane at the airport', () => {
  const spot = { position: [5, 0, 5] as Vec3, heading: 0 };
  const sf: FieldMap = { ...TOWN_AIRFIELD, id: 'ksfo', origin: { lat: 37.6188, lon: -122.3754, elevation: 4 }, spots: { airplane: spot, drone: spot, rcAirplane: spot, rcHelicopter: spot } };
  const field = startPoints(sf, 'drone').find((p) => p.id === 'crissyField')!;
  for (const kind of ['drone', 'rcAirplane', 'rcHelicopter'] as const) {
    const start = usualStart(sf, kind);
    near(start!.position[0], field.x); near(start!.position[2], field.z);
    assert.ok(start?.pilot, `${kind}: someone holds the transmitter`);
  }
  assert.deepEqual(usualStart(sf, 'airplane')?.position, spot.position);
});
