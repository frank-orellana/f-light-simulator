import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SPOT_KINDS } from '../src/aircraft.ts';
import type { Vec3 } from '../src/math.ts';
import {
  distanceToRaceLine, inPolygon, inRaceArea, OUTSIDE_COUNTDOWN, outsideCountdown, polygonCrossesItself,
  raceArea, RACE_RADIUS_MAX, RACE_RADIUS_MIN, segmentsCross,
} from '../src/race/area.ts';
import { parseTrack, TrackError } from '../src/race/track.ts';
import { TRACKS } from '../src/race/tracks.ts';
import { trackToJson } from '../src/editor/trackJson.ts';

const LINE: Vec3[] = [[0, 2, 0], [100, 5, 0], [100, 30, 100]];

test('the race area: within the radius of the race line, measured flat, at any height', () => {
  const area = raceArea(LINE, 50);
  assert.equal(distanceToRaceLine(area, 50, 30), 30);
  assert.equal(distanceToRaceLine(area, -30, 40), 50); // past the first end: to the end
  assert.ok(inRaceArea(area, 50, 49.9));
  assert.ok(inRaceArea(area, 150, 50)); // the second leg
  assert.ok(inRaceArea(area, -30, -40)); // the edge itself is in
  assert.ok(!inRaceArea(area, 40, 51));
  assert.ok(!inRaceArea(area, 50, -60));
  assert.ok(!inRaceArea(area, 200, 200));
  assert.deepEqual([area.minX, area.maxX, area.minZ, area.maxZ], [-50, 150, -50, 150]);
  // A line of one point is a circle.
  const dot = raceArea([[10, 0, 10]], 25);
  assert.ok(inRaceArea(dot, 10, 35) && !inRaceArea(dot, 10, 35.1));
});

test('the race area refuses an empty line and a radius out of range', () => {
  assert.throws(() => raceArea([], 50));
  assert.throws(() => raceArea(LINE, RACE_RADIUS_MIN - 1));
  assert.throws(() => raceArea(LINE, RACE_RADIUS_MAX + 1));
  assert.throws(() => raceArea(LINE, Number.NaN));
});

test('the countdown outside: a default per kind of aircraft, a track may override it', () => {
  assert.deepEqual(OUTSIDE_COUNTDOWN, { drone: 5, rcHelicopter: 10, rcAirplane: 15, helicopter: 30, airplane: 45 });
  for (const kind of SPOT_KINDS) assert.equal(outsideCountdown({}, kind), OUTSIDE_COUNTDOWN[kind]);
  assert.equal(outsideCountdown({ outsideCountdown: 8 }, 'airplane'), 8);
});

test('polygons: inside and out, crossing edges', () => {
  const square: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.ok(inPolygon(square, 5, 5));
  assert.ok(inPolygon(square, 10, 5)); // on the edge
  assert.ok(!inPolygon(square, 11, 5));
  const notch: [number, number][] = [[0, 0], [10, 0], [10, 10], [5, 2], [0, 10]];
  assert.ok(!inPolygon(notch, 5, 8));
  assert.ok(inPolygon(notch, 2, 2));
  assert.ok(!polygonCrossesItself(square));
  assert.ok(!polygonCrossesItself(notch));
  assert.ok(polygonCrossesItself([[0, 0], [10, 10], [10, 0], [0, 10]])); // a bow tie
  assert.ok(segmentsCross([0, 0], [10, 0], [5, -1], [5, 1]));
  assert.ok(!segmentsCross([0, 0], [10, 0], [5, 1], [5, 2]));
});

const base = () => JSON.parse(trackToJson(TRACKS[0])) as Record<string, unknown>;

test('a track file: race radius, fly area and countdown are checked and kept', () => {
  const t = parseTrack({ ...base(), raceRadius: 120, flyArea: [[-50, -60], [50, -60], [50, 60], [-50, 60]], outsideCountdown: 7 });
  assert.equal(t.raceRadius, 120);
  assert.deepEqual(t.flyArea, [[-50, -60], [50, -60], [50, 60], [-50, 60]]);
  assert.equal(t.outsideCountdown, 7);
  assert.deepEqual(parseTrack(JSON.parse(trackToJson(t))), t);
  const problems = (extra: Record<string, unknown>) => {
    try { parseTrack({ ...base(), ...extra }); return []; } catch (e) { return (e as TrackError).problems; }
  };
  assert.match(problems({ raceRadius: 20 })[0], /raceRadius/);
  assert.match(problems({ raceRadius: 501 })[0], /raceRadius/);
  assert.match(problems({ outsideCountdown: 0 })[0], /outsideCountdown/);
  assert.match(problems({ outsideCountdown: 121 })[0], /outsideCountdown/);
  assert.match(problems({ raceRadius: 100, flyArea: [[0, 0], [1, 1]] })[0], /flyArea/);
  assert.match(problems({ raceRadius: 100, flyArea: [[0, 0], [10, 10], [10, 0], [0, 10]] })[0], /cross/);
  assert.match(problems({ raceRadius: undefined, flyArea: [[0, 0], [10, 0], [10, 10]] })[0], /raceRadius/);
});

test('the built-in tracks have their race radius (Frank, 2026-12-23)', () => {
  const radius = Object.fromEntries(TRACKS.map((t) => [t.id, t.raceRadius]));
  assert.deepEqual(radius, { 'town-strip-loop': 150, 'marshfield-tree-pylons': 300, 'town-karting': 50 });
});
