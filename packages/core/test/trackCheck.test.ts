import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { withBuildings, type BuildingRow } from '../src/buildings.ts';
import '../src/model/models.ts'; // every built-in model in the catalogue
import { withTerrain, type FieldMap, type Structure } from '../src/map.ts';
import { MAPS } from '../src/maps.ts';
import type { Vec3 } from '../src/math.ts';
import { checkTrack, type TrackCheck, type TrackProblem } from '../src/race/check.ts';
import { parseTrack, type RaceTrack } from '../src/race/track.ts';
import { TRACKS } from '../src/race/tracks.ts';
import { parseMapObjects } from '../src/props.ts';
import { decodeTerrain } from '../src/terrain.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';

const PUBLIC = new URL('../../../apps/web/public/', import.meta.url);
const TRACK_FILES = new URL('../src/data/tracks/', import.meta.url);

/** A map as the game has it once loaded: its terrain and buildings files, where it has them. */
function loaded(id: string): FieldMap {
  const found = MAPS.find((m) => m.id === id);
  assert.ok(found, `no map ${id}`);
  let map = found;
  if (map.terrainFile && existsSync(new URL(map.terrainFile, PUBLIC))) {
    const bytes = readFileSync(new URL(map.terrainFile, PUBLIC));
    map = withTerrain(map, decodeTerrain(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)));
  }
  if (map.buildingsFile && existsSync(new URL(map.buildingsFile, PUBLIC))) {
    map = withBuildings(map, JSON.parse(readFileSync(new URL(map.buildingsFile, PUBLIC), 'utf8')) as BuildingRow[]);
  }
  return map;
}

const describe = (track: RaceTrack, check: TrackCheck) =>
  `${track.id}:\n${check.problems.map((p) => `  ${p.level} ${JSON.stringify({ ...p, level: undefined })}`).join('\n')}`;
const codes = (check: TrackCheck, level?: TrackProblem['level']) =>
  check.problems.filter((p) => !level || p.level === level).map((p) => p.code);

test('every track file and built-in track can be flown in course order on its map', () => {
  const files = readdirSync(TRACK_FILES).filter((f) => f.endsWith('.json'));
  const tracks = new Map(TRACKS.map((t) => [t.id, t]));
  for (const f of files) {
    const t = parseTrack(JSON.parse(readFileSync(new URL(f, TRACK_FILES), 'utf8')));
    assert.equal(`${t.id}.json`, f, 'a track file is named by its id');
    tracks.set(t.id, t);
  }
  assert.ok(tracks.size > 0);
  const maps = new Map<string, FieldMap>();
  for (const t of tracks.values()) {
    if (!maps.has(t.map)) maps.set(t.map, loaded(t.map));
    const objects = new URL('../src/data/maps/' + t.map + '/objects.json', import.meta.url);
    const map = maps.get(t.map)!;
    const field = !map.objects && existsSync(objects)
      ? { ...map, objects: parseMapObjects(JSON.parse(readFileSync(objects, 'utf8'))) }
      : map;
    const check = checkTrack(t, field);
    assert.ok(check.ok, describe(t, check));
    assert.ok(check.fits.length > 0);
  }
});

// The town's ground with nothing on it, for made-up tracks.
const OPEN: FieldMap = { ...TOWN_AIRFIELD, trees: [], structures: [] };
const square = (id: string, position: Vec3, heading = 0, size = 3) =>
  ({ id, kind: 'square', position, heading, width: size, height: size });
const wall = (x: number, z: number, width: number, length: number, top = 10, heading = 0): Structure =>
  ({ kind: 'building', x, z, width, length, top, heading, surface: 'concrete' });

/** Gates a (z 10), b (z 40) and c (z 70) north along x 0, from a slot at z 0. */
function line(over: Record<string, unknown> = {}): RaceTrack {
  return parseTrack({
    version: 1, id: 'test-line', map: 'town', layout: 'oneWay', format: 'laps',
    gates: [square('a', [0, 0, 10]), square('b', [0, 0, 40]), square('c', [0, 0, 70])],
    sequence: [{ gate: 'a' }, { gate: 'b' }, { gate: 'c' }],
    slots: [{ id: 's1', position: [0, 0, 0], heading: 0 }],
    ...over,
  });
}

/** A circuit: north through the start/finish, round a loop of four gates, back south. */
function loop(over: Record<string, unknown> = {}): RaceTrack {
  return parseTrack({
    version: 1, id: 'test-loop', map: 'town', layout: 'circuit', format: 'laps', laps: 2,
    gates: [
      { ...square('sf', [0, 0, 0]), kind: 'startFinish' },
      square('g1', [20, 0, 40], Math.PI / 2),
      square('g2', [40, 0, 0], Math.PI),
      square('g3', [20, 0, -40], -Math.PI / 2),
    ],
    sequence: [{ gate: 'sf' }, { gate: 'g1' }, { gate: 'g2' }, { gate: 'g3' }],
    slots: [{ id: 's1', position: [-2, 0, -12], heading: 0 }, { id: 's2', position: [2, 0, -12], heading: 0 }],
    ...over,
  });
}

test('clean tracks pass with nothing to say, and the line passes every gate middle in order', () => {
  for (const track of [line(), loop(), loop({ start: 'flying' }), loop({ format: 'bestLap' })]) {
    const check = checkTrack(track, OPEN);
    assert.deepEqual(check.problems, [], describe(track, check));
    assert.equal(check.clearance, Infinity);
    assert.equal(check.opening, 3);
    assert.ok(check.fits.includes('racer'));
  }
  const check = checkTrack(loop(), OPEN);
  // The start, then sf, a lap of g1 g2 g3 sf, and a second: each gate's middle on the line.
  const middles = check.path.filter((p) => Math.abs(p[1] - 1.5) < 1e-9 && [0, 20, 40].includes(Math.round(p[0])));
  assert.ok(middles.length >= 9);
});

test('reversed and two-way steps are flown the way they count', () => {
  // A shuttle: north through a, then back south through the same gates flown against them.
  const shuttle = line({
    gates: [square('a', [0, 0, 10]), square('b', [0, 0, 40])],
    sequence: [{ gate: 'a' }, { gate: 'b' }, { gate: 'b', reverse: true }, { gate: 'a', twoWay: true }],
  });
  const check = checkTrack(shuttle, OPEN);
  assert.ok(check.ok, describe(shuttle, check));
});

test('gates under the ground, inside a structure or outside the flying area are errors', () => {
  const buried = checkTrack(line({ gates: [square('a', [0, -2, 10]), square('b', [0, 0, 40]), square('c', [0, 0, 70])] }), OPEN);
  assert.ok(!buried.ok);
  assert.deepEqual(buried.problems.find((p) => p.code === 'buried')?.gate, 'a');

  const walled = checkTrack(line(), { ...OPEN, structures: [wall(0, 40, 2, 2)] });
  const inside = walled.problems.find((p) => p.code === 'inSolid');
  assert.equal(inside?.gate, 'b');
  assert.equal(inside?.hit, 'building');

  const far = line({ gates: [square('a', [0, 0, 10]), square('b', [0, 0, 40]), square('c', [3000, 0, 70])] });
  assert.deepEqual(checkTrack(far, OPEN).problems.filter((p) => p.code === 'outsideArea').map((p) => p.gate), ['c']);
  // Beyond the ground view's 1.5 km but within the following views' 2.5 km: flyable, with a word.
  const wide = checkTrack(line({ gates: [square('a', [0, 0, 10]), square('b', [0, 0, 40]), square('c', [0, 0, 1800])] }), OPEN);
  assert.ok(wide.ok, describe(line(), wide));
  assert.deepEqual(codes(wide), ['outsideGroundView']);
});

test('a gate whose way through is blocked is an error; a wall between gates is a detour', () => {
  const blocked = checkTrack(line(), { ...OPEN, structures: [wall(0, 42, 10, 1)] });
  assert.equal(blocked.problems.find((p) => p.code === 'blockedGate')?.gate, 'b');

  const between = checkTrack(line(), { ...OPEN, structures: [wall(0, 25, 10, 1, 4)] });
  assert.ok(between.ok, describe(line(), between));
  assert.deepEqual(between.problems.map((p) => [p.code, p.gate, p.other, p.hit]), [['detour', 'b', 'a', 'building']]);
  // The line goes over or round the wall, never through it.
  assert.ok(between.path.some((p) => p[1] > 4 || Math.abs(p[0]) > 5));
});

test('a gate in a closed room cannot be reached', () => {
  // Four walls and a roof round gate b, with room inside to fly through it.
  const room = [wall(0, 30, 20, 1), wall(0, 50, 20, 1), wall(-10, 40, 1, 20), wall(10, 40, 1, 20),
    { ...wall(0, 40, 20, 20, 12), bottom: 10 }];
  const check = checkTrack(line(), { ...OPEN, structures: room });
  assert.ok(!check.ok);
  assert.ok(check.problems.some((p) => p.code === 'unreachable' && p.gate === 'b' && p.other === 'a'), describe(line(), check));
});

test('a gate stacked behind another, so flying it also flies the one after next, breaks the order', () => {
  // a at z 10 and c 1 m behind it: flying a crosses c while b is still to do.
  const stacked = line({
    gates: [square('a', [0, 0, 10]), square('b', [0, 0, 40]), square('c', [0, 0, 11])],
  });
  const check = checkTrack(stacked, OPEN);
  assert.ok(!check.ok);
  assert.equal(check.problems.find((p) => p.code === 'order')?.gate, 'b', describe(stacked, check));
});

test('the room under a deck counts like a gate opening', () => {
  // A footbridge across the line between a and b, its underside 1.8 m up: less than the 3 m gates.
  const bridge: Structure = { ...wall(0, 25, 10, 3, 2.2), bottom: 1.8 };
  const check = checkTrack(line(), OPEN, { structures: [bridge] });
  assert.ok(check.ok, describe(line(), check));
  assert.equal(check.clearance, 1.8);
  assert.equal(check.opening, 1.8);
  assert.deepEqual(check.problems.map((p) => [p.code, p.hit, p.value]), [['lowClearance', 'building', 1.8]]);
  // An aircraft too wide for 1.8 m (span x 1.25) no longer fits; one that fit the 3 m gates did.
  const before = checkTrack(line(), OPEN).fits;
  assert.ok(check.fits.length < before.length);
  assert.ok(check.fits.every((id) => before.includes(id)));

  // The same track goes under the low side of a banked deck.
  const banked: Structure = { ...bridge, x: -2, top: 3, bottom: 2.6, roll: 0.3 };
  const bankedCheck = checkTrack(line(), OPEN, { structures: [banked] });
  const expected = 2.8 - 2 * Math.tan(0.3) - 0.2 / Math.cos(0.3);
  assert.ok(Math.abs(bankedCheck.clearance - expected) < 1e-6, describe(line(), bankedCheck));

  // A gate under it taller than the room: its top is in the deck.
  const tall = line({ gates: [square('a', [0, 0, 10]), square('b', [0, 0, 25]), square('c', [0, 0, 70])] });
  const inDeck = checkTrack(tall, OPEN, { structures: [bridge] }).problems.find((p) => p.code === 'inSolid');
  assert.deepEqual([inDeck?.gate, inDeck?.hit], ['b', 'building']);

  // A gate too small for anything.
  const tiny = line({ gates: [square('a', [0, 0, 10], 0, 0.05), square('b', [0, 0, 40]), square('c', [0, 0, 70])] });
  assert.ok(codes(checkTrack(tiny, OPEN)).includes('noAircraft'));
});

test('start slots must be apart and clear of gates; a slot under a deck starts on top of it', () => {
  const close = loop({ slots: [{ id: 's1', position: [0, 0, -12], heading: 0 }, { id: 's2', position: [1, 0, -12], heading: 0 }] });
  const tooClose = checkTrack(close, OPEN).problems.find((p) => p.code === 'slotsTooClose');
  assert.deepEqual([tooClose?.slot, tooClose?.other, tooClose?.value], ['s1', 's2', 1]);

  // A slot right on the start/finish gate's post (it stands 1.5 m right of the middle, beam 0.18 m).
  const onPost = loop({ slots: [{ id: 's1', position: [1.59, 0, 0], heading: 0 }] });
  assert.equal(checkTrack(onPost, OPEN).problems.find((p) => p.code === 'slotInGate')?.other, 'sf');

  const deck: Structure = { ...wall(0, -12, 10, 4, 3.4), bottom: 3 };
  const underDeck = checkTrack(loop(), OPEN, { structures: [deck] });
  assert.deepEqual(underDeck.problems.filter((p) => p.code === 'slotOnDeck').map((p) => p.slot), ['s1', 's2']);
});

test('a circuit whose first gate is not a start/finish gets a word', () => {
  const plain = loop({
    gates: [square('sf', [0, 0, 0]), square('g1', [20, 0, 40], Math.PI / 2), square('g2', [40, 0, 0], Math.PI), square('g3', [20, 0, -40], -Math.PI / 2)],
  });
  assert.deepEqual(codes(checkTrack(plain, OPEN)), ['noStartFinish']);
});

test('the race area: the line, gates and slots inside the fly area; its edge kept off a gate\'s run-up', () => {
  // Along x 0 from z 0 to 70: a fly area round it is clean.
  const around: [number, number][] = [[-15, -10], [15, -10], [15, 85], [-15, 85]];
  assert.deepEqual(checkTrack(line({ raceRadius: 50, flyArea: around }), OPEN).problems, []);
  assert.deepEqual(checkTrack(line({ raceRadius: 50 }), OPEN).problems, []);
  // Ending at z 55: gate c and the line past it are out.
  const short: [number, number][] = [[-15, -10], [15, -10], [15, 55], [-15, 55]];
  const out = checkTrack(line({ raceRadius: 50, flyArea: short }), OPEN).problems.filter((p) => p.code === 'outsideRaceArea');
  assert.deepEqual(out.map((p) => p.gate ?? 'line'), ['c', 'line']);
  assert.ok(out.every((p) => p.level === 'error'));
  // A start slot far to the side, past the haze of a 25 m radius: out without a fly area too.
  const wide = line({ raceRadius: 25, slots: [{ id: 's1', position: [0, 0, 0], heading: 0 }, { id: 's2', position: [40, 0, 0], heading: 0 }] });
  assert.deepEqual(checkTrack(wide, OPEN).problems.filter((p) => p.code === 'outsideRaceArea').map((p) => p.slot), ['s2']);
  // A fly area wider than the haze does not excuse it.
  const loose: [number, number][] = [[-50, -10], [50, -10], [50, 85], [-50, 85]];
  assert.deepEqual(checkTrack({ ...wide, flyArea: loose }, OPEN).problems.filter((p) => p.code === 'outsideRaceArea').map((p) => p.slot), ['s2']);
  // An edge across gate b's run-up (z 37 to 43): a warning, the race still works.
  const notched: [number, number][] = [[-15, -10], [15, -10], [15, 85], [-15, 85], [-15, 41], [0.5, 41], [0.5, 39], [-15, 39]];
  const check = checkTrack(line({ raceRadius: 50, flyArea: notched }), OPEN);
  const cut = check.problems.filter((p) => p.code === 'flyAreaCutsRunUp');
  assert.deepEqual(cut.map((p) => [p.gate, p.level]), [['b', 'warning']]);
});
