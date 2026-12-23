import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findAircraft } from '../src/aircraft.ts';
import type { Vec3 } from '../src/math.ts';
import { COUNTDOWN, RaceRunner, type RaceEvent } from '../src/race/runner.ts';
import { TRACKS, canRace, findTrack, raceAircraft, tracksOn } from '../src/race/tracks.ts';
import { TrackError, fitsTrack, lapsToFly, parseTrack, trackOpening, type RaceTrack } from '../src/race/track.ts';
import { findMap } from '../src/maps.ts';

const near = (a: number | null | undefined, b: number, eps = 1e-6) =>
  assert.ok(a !== null && a !== undefined && Math.abs(a - b) < eps, `${a} != ${b}`);

/** Moves along the polyline at speed (m/s), updating the runner every dt; returns the end time. */
function fly(runner: RaceRunner, id: string, path: Vec3[], t0: number, speed = 10, dt = 0.1): number {
  let t = t0;
  runner.update(t, id, path[0]);
  for (let k = 1; k < path.length; k++) {
    const a = path[k - 1], b = path[k];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const steps = Math.max(1, Math.round(len / (speed * dt)));
    for (let s = 1; s <= steps; s++) {
      const f = s / steps;
      t += len / speed / steps;
      runner.update(t, id, [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]);
    }
  }
  return t;
}

const square = (id: string, position: Vec3, heading = 0) =>
  ({ id, kind: 'square' as const, position, heading, width: 2, height: 2 });

/** Three gates north along x 0, a standing start behind them. */
const ONE_WAY = parseTrack({
  version: 1, id: 'test-line', map: 'town', layout: 'oneWay', format: 'laps',
  gates: [square('a', [0, 0, 10]), square('b', [0, 0, 20]), square('c', [0, 0, 30])],
  sequence: [{ gate: 'a' }, { gate: 'b' }, { gate: 'c' }],
  slots: [{ id: 's1', position: [0, 0, 0], heading: 0 }],
});

/**
 * A shuttle circuit: north through the start/finish at z 0, back south through g1 at z 20
 * (it faces south), round again. A lap of the shuttle path is 80 m.
 */
const circuit = (overrides: Partial<Record<string, unknown>> = {}): RaceTrack => parseTrack({
  version: 1, id: 'test-shuttle', map: 'town', layout: 'circuit', format: 'laps', laps: 2, start: 'flying',
  gates: [{ ...square('sf', [0, 0, 0]), kind: 'startFinish' }, square('g1', [0, 0, 20], Math.PI)],
  sequence: [{ gate: 'sf' }, { gate: 'g1' }],
  slots: [{ id: 's1', position: [0, 0, -5], heading: 0, agl: 1, speed: 10 }],
  penaltySeconds: 2,
  ...overrides,
});
const north: Vec3 = [0, 1, 30], south: Vec3 = [0, 1, -10];
const lapPath = (x = 0): Vec3[] => [[x, 1, 30], [x, 1, -10], [0, 1, 30]];

function record(runner: RaceRunner) {
  const events: RaceEvent[] = [];
  runner.on((e) => events.push(e));
  return events;
}

test('the built-in tracks parse, are on their maps, and fit their suggested aircraft', () => {
  assert.ok(TRACKS.length >= 1);
  const loop = findTrack('town-strip-loop')!;
  assert.equal(findMap(loop.map).id, 'town');
  assert.deepEqual(tracksOn('town').map((t) => t.id), ['town-strip-loop', 'town-karting']);
  for (const id of loop.suggested ?? []) assert.ok(fitsTrack(findAircraft(id)!.span, loop), id);
});

test('any aircraft that fits through the smallest gate may fly a track; bigger ones may not', () => {
  const loop = findTrack('town-strip-loop')!;
  assert.equal(trackOpening(loop), 2.5);
  const fits = (id: string) => fitsTrack(findAircraft(id)!.span, loop);
  for (const id of ['whoop', 'racer', 'heliTrainer', 'cadet', 'kestrel']) assert.ok(fits(id), id);
  for (const id of ['tourer', 'heliPiston']) assert.ok(!fits(id), id);
  // Poles and bars do not limit the span.
  const open = parseTrack({ ...circuit(), gates: circuit().gates.map((g) => ({ ...g, kind: 'pole', side: 'left' })) });
  assert.equal(trackOpening(open), Infinity);
});

test('parseTrack fills defaults and lists every problem', () => {
  assert.equal(ONE_WAY.laps, 1);
  assert.equal(ONE_WAY.start, 'standing');
  assert.equal(ONE_WAY.missedGate, 'mustPass');
  assert.equal(ONE_WAY.crash, 'lastGate');
  assert.equal(ONE_WAY.solidGates, true);
  assert.equal(ONE_WAY.guide, 'ahead');
  assert.equal(lapsToFly(ONE_WAY), 1);
  assert.equal(lapsToFly(circuit({ format: 'bestLap' })), 0);
  assert.throws(() => parseTrack({
    version: 1, id: 'x', map: 'town', layout: 'oneWay', format: 'bestLap',
    gates: [{ ...square('a', [0, 0, 0]), kind: 'hoop' }, square('a', [0, 0, 5]), { ...square('p', [0, 0, 9]), kind: 'pole', side: 'above' }],
    sequence: [{ gate: 'a' }, { gate: 'zz' }],
    slots: [],
  }), (e: unknown) => {
    assert.ok(e instanceof TrackError);
    for (const p of ['a.kind', 'id a used twice', 'p.side', 'no gate zz', 'slots', 'endless formats need a circuit']) {
      assert.ok(e.problems.some((q) => q.includes(p)), `${p} in ${e.problems.join('; ')}`);
    }
    return true;
  });
  assert.throws(() => parseTrack({ ...circuit(), version: 2 }), TrackError);
});

test('a standing start holds the pilot through the countdown, then times the run from go', () => {
  const runner = new RaceRunner(ONE_WAY);
  const events = record(runner);
  runner.addPilot('me');
  runner.start(0);
  assert.equal(runner.snapshot('me', 0.5).phase, 'countdown');
  assert.equal(runner.snapshot('me', 0.5).countdown, 3);
  assert.equal(runner.snapshot('me', 0.5).holdControls, true);
  // Gates flown before go do not count.
  fly(runner, 'me', [[0, 1, 5], [0, 1, 15]], 0.5);
  assert.equal(events.filter((e) => e.type === 'gate').length, 0);
  runner.place('me', [0, 1, 0], 2.9);
  // From go, off the frame grid: a = 1.05 s, b = 2.05 s, c = 3.05 s after go.
  const end = fly(runner, 'me', [[0, 1, -0.5], [0, 1, 35]], COUNTDOWN);
  assert.ok(end > COUNTDOWN + 3);
  assert.deepEqual(events.map((e) => e.type), ['go', 'gate', 'gate', 'gate', 'lap', 'finish']);
  near(events[1].time, COUNTDOWN + 1.05);
  near(runner.result('me'), 3.05);
  const s = runner.snapshot('me', end);
  assert.equal(s.phase, 'finished');
  near(s.time, 3.05);
  assert.equal(s.nextGate, null);
  near(runner.laps('me')[0].splits[0], 1.05);
});

test('a flying start times laps from the first start/finish crossing, and ends after the laps', () => {
  const runner = new RaceRunner(circuit());
  const events = record(runner);
  runner.addPilot('me');
  runner.start(0);
  let t = fly(runner, 'me', [[0, 1, -5], north, south, north, south, [0, 1, 1]], 0);
  assert.deepEqual(events.filter((e) => e.type !== 'gate').map((e) => e.type), ['go', 'lap', 'lap', 'finish']);
  const laps = runner.laps('me');
  near(laps[0].time, 8);
  near(laps[1].time, 8);
  near(runner.result('me'), 16);
  assert.equal(runner.snapshot('me', t).phase, 'finished');
  // Finished: more flying changes nothing.
  t = fly(runner, 'me', [[0, 1, 1], north, south, north], t);
  assert.equal(runner.laps('me').length, 2);
});

test('lapClock runs from each lap\'s start without penalties (a ghost\'s clock), -1 when no lap runs', () => {
  const runner = new RaceRunner(circuit({ missedGate: 'penalty' }));
  runner.addPilot('me');
  runner.start(0);
  assert.equal(runner.snapshot('me', 0).lapClock, -1, 'flying start: before the line');
  // Through the line at z 0 (0.5 s), miss g1 to its side (+2 s), back through the line at 8.5 s.
  let t = fly(runner, 'me', [[0, 1, -5], [0, 1, 30], [5, 1, 30], [5, 1, -10], [0, 1, -10], [0, 1, 1]], 0);
  const s = runner.snapshot('me', t);
  assert.equal(runner.laps('me').length, 1);
  assert.ok(runner.laps('me')[0].penalty > 0);
  near(s.lapClock, t - (runner.laps('me')[0].time - runner.laps('me')[0].penalty) - 0.5, 1e-6);
  near(s.lapTime, s.lapClock);
  t = fly(runner, 'me', [[0, 1, 1], north, south, [0, 1, 1]], t);
  assert.equal(runner.snapshot('me', t).lapClock, -1, 'finished');
});

test('laps record splits, the best lap, and the delta against it', () => {
  const runner = new RaceRunner(circuit({ format: 'bestLap' }));
  const events = record(runner);
  runner.addPilot('me');
  runner.start(0);
  // Lap 1 at 10 m/s, lap 2 faster (it goes less far north), lap 3 slower.
  let t = fly(runner, 'me', [[0, 1, -5], north, south, [0, 1, 25], south, north, [0, 1, -20], [0, 1, 1]], 0);
  const laps = runner.laps('me');
  assert.equal(laps.length, 3);
  near(laps[0].time, 8);
  near(laps[1].time, 7);
  near(laps[2].time, 10);
  near(runner.bestLap('me')!.time, 7);
  assert.deepEqual(events.filter((e) => e.type === 'lap').map((e) => e.best), [true, true, false]);
  const s = runner.snapshot('me', t);
  near(s.delta, 3);
  near(s.bestLap, 7);
  near(s.lastLap, 10);
  assert.equal(s.laps, 0);
  assert.equal(s.lap, 4);
  // Lap 1: g1 (z 20) is 40 m after the line going round the turn at z 30, so 4 s.
  near(laps[0].splits[1], 4);
  near(laps[0].splits[0], 8);
  t = fly(runner, 'me', [[0, 1, 1], north], t);
  assert.equal(runner.snapshot('me', t).phase, 'racing');
});

test('mustPass: a missed gate must be flown before the course goes on', () => {
  const runner = new RaceRunner(circuit());
  const events = record(runner);
  runner.addPilot('me');
  runner.start(0);
  // Through the start, then back south beside g1 (3 m off: near enough to be a miss).
  let t = fly(runner, 'me', [[0, 1, -5], [3, 1, 30], [3, 1, -10], [0, 1, 1]], 0);
  assert.equal(events.filter((e) => e.type === 'missed').length, 1);
  assert.equal(events.filter((e) => e.type === 'lap').length, 0);
  let s = runner.snapshot('me', t);
  assert.equal(s.missed, true);
  assert.equal(s.nextGate, 'g1');
  assert.equal(s.nextStep, 1);
  assert.equal(s.afterStep, 0); // a circuit wraps round to the start/finish
  // Back for it, then home.
  t = fly(runner, 'me', [[0, 1, 1], north, south, [0, 1, 1]], t);
  s = runner.snapshot('me', t);
  assert.equal(s.missed, false);
  assert.equal(runner.laps('me').length, 1);
});

test('penalty: a missed gate adds its seconds and the lap counts', () => {
  const runner = new RaceRunner(circuit({ missedGate: 'penalty', laps: 1 }));
  runner.addPilot('me');
  runner.start(0);
  fly(runner, 'me', [[0, 1, -5], [3, 1, 30], [3, 1, -10], [0, 1, 1]], 0);
  const lap = runner.laps('me')[0];
  assert.equal(lap.penalty, 2);
  assert.equal(lap.void, false);
  assert.ok(Number.isNaN(lap.splits[1]));
  near(runner.result('me'), runner.laps('me')[0].time);
  assert.ok(lap.time > 2);
});

test('voidLap: a lap with a missed gate does not count, so another lap is needed', () => {
  const runner = new RaceRunner(circuit({ missedGate: 'voidLap', laps: 1 }));
  runner.addPilot('me');
  runner.start(0);
  let t = fly(runner, 'me', [[0, 1, -5], [3, 1, 30], [3, 1, -10], [0, 1, 1]], 0);
  assert.equal(runner.laps('me')[0].void, true);
  assert.equal(runner.snapshot('me', t).phase, 'racing');
  assert.equal(runner.bestLap('me'), undefined);
  t = fly(runner, 'me', lapPath().slice(0, 2).concat([[0, 1, 1]]), t);
  assert.equal(runner.snapshot('me', t).phase, 'finished');
  assert.equal(runner.laps('me').length, 2);
});

test('flying the gate after the next one counts as missing it', () => {
  const far = parseTrack({ ...ONE_WAY, gates: [square('a', [0, 0, 10]), square('b', [30, 0, 20]), square('c', [0, 0, 30])], missedGate: 'penalty' });
  const runner = new RaceRunner(far);
  const events = record(runner);
  runner.addPilot('me');
  runner.start(0);
  fly(runner, 'me', [[0, 1, 0], [0, 1, 35]], COUNTDOWN);
  assert.deepEqual(events.map((e) => e.type), ['go', 'gate', 'missed', 'gate', 'lap', 'finish']);
  assert.equal(runner.laps('me')[0].penalty, 2);

  const strict = new RaceRunner({ ...far, missedGate: 'mustPass' });
  strict.addPilot('me');
  strict.start(0);
  const t = fly(strict, 'me', [[0, 1, 0], [0, 1, 35]], COUNTDOWN);
  const s = strict.snapshot('me', t);
  assert.equal(s.phase, 'racing');
  assert.equal(s.nextGate, 'b');
  assert.equal(s.missed, true);
});

test('a teleport across a gate does not count it', () => {
  const runner = new RaceRunner(ONE_WAY);
  const events = record(runner);
  runner.addPilot('me');
  runner.start(0);
  runner.update(COUNTDOWN + 0.1, 'me', [0, 1, 5]);
  runner.place('me', [0, 1, 15], COUNTDOWN + 0.2);
  runner.update(COUNTDOWN + 0.3, 'me', [0, 1, 16]);
  assert.equal(events.filter((e) => e.type === 'gate').length, 0);
});

test('after a crash the aircraft goes back past the last gate passed, facing on; before any, to its slot', () => {
  const runner = new RaceRunner(circuit());
  runner.addPilot('me');
  const ground = () => 0;
  assert.deepEqual(runner.respawnPose('me', ground), { at: [0, 0, -5], heading: 0, spawn: { agl: 1, speed: 10 } });
  runner.start(0);
  fly(runner, 'me', [[0, 1, -5], north, [0, 1, 15]], 0);
  const pose = runner.respawnPose('me', ground);
  near(pose.heading, Math.PI);
  near(pose.at[0], 0);
  near(pose.at[2], 17); // 3 m south of g1
  near(pose.spawn!.agl!, 1);
});

test('restart drops the lap in progress but keeps the best lap', () => {
  const runner = new RaceRunner(circuit({ format: 'bestLap' }));
  runner.addPilot('me');
  runner.start(0);
  let t = fly(runner, 'me', [[0, 1, -5], north, south, [0, 1, 1]], 0);
  near(runner.bestLap('me')!.time, 8);
  t = fly(runner, 'me', [[0, 1, 1], north], t);
  runner.restart('me', t);
  assert.equal(runner.laps('me').length, 0);
  near(runner.bestLap('me')!.time, 8);
  const s = runner.snapshot('me', t);
  assert.equal(s.phase, 'racing'); // a flying start goes again at once
  assert.equal(s.nextGate, 'sf');
});

test('pilots are placed by finish, then by progress', () => {
  const runner = new RaceRunner(circuit({ laps: 1 }));
  runner.addPilot('a');
  runner.addPilot('b');
  runner.addPilot('c');
  runner.start(0);
  fly(runner, 'a', [[0, 1, -5], north, south, [0, 1, 1]], 0, 10);
  fly(runner, 'b', [[0, 1, -5], north, south, [0, 1, 1]], 0, 8);
  fly(runner, 'c', [[0, 1, -5], north], 0);
  assert.deepEqual(runner.standings(), ['a', 'b', 'c']);
  assert.equal(runner.snapshot('a', 20).phase, 'finished');
  assert.equal(runner.snapshot('a', 20).nextStep, -1);
  assert.equal(runner.snapshot('a', 20).gate, 1);
  assert.equal(runner.snapshot('b', 20).position, 2);
  assert.equal(runner.snapshot('b', 20).pilots, 3);
});

test('each pilot gets a free start slot at random; once all are taken, any', () => {
  const four = { ...ONE_WAY, slots: [0, 1, 2, 3].map((i) => ({ id: `s${i}`, position: [i * 3, 0, 0] as Vec3, heading: 0 })) };
  const picks = [0.9, 0.9, 0, 0.5, 0.99];
  const runner = new RaceRunner(four, () => picks.shift()!);
  for (const id of ['a', 'b', 'c', 'd', 'e']) runner.addPilot(id);
  // a: 0.9 of [0..3] is 3. b: 0.9 of [0,1,2] is 2. c: 0 of [0,1] is 0. d: the last, 1.
  assert.deepEqual(['a', 'b', 'c', 'd'].map((id) => runner.slotOf(id).id), ['s3', 's2', 's0', 's1']);
  assert.equal(runner.slotOf('e').id, 's3'); // all taken: 0.99 of all four
  // A restart keeps the pilot's slot.
  runner.start(0);
  runner.restart('c', 1);
  assert.equal(runner.slotOf('c').id, 's0');
  assert.deepEqual(runner.respawnPose('c', () => 0).at, [0, 0, 0]);
  // One slot: every pilot starts there.
  const solo = new RaceRunner(ONE_WAY, () => 0.7);
  solo.addPilot('me');
  assert.equal(solo.slotOf('me').id, 's1');
});

test('raceAircraft lists who may race a track, suggested first; canRace checks a choice', () => {
  const loop = findTrack('town-strip-loop')!;
  const ids = raceAircraft(loop).map((a) => a.id);
  assert.deepEqual(ids.slice(0, 4), loop.suggested);
  assert.ok(ids.includes('kestrel') && !ids.includes('tourer') && !ids.includes('heliPiston'));
  assert.ok(canRace('town-strip-loop', 'whoop'));
  assert.ok(!canRace('town-strip-loop', 'tourer'));
  assert.ok(!canRace('nowhere', 'whoop'));
  assert.ok(!canRace(undefined, 'whoop'));
});

test('an airplane is put back in the air with a speed', () => {
  const runner = new RaceRunner(circuit());
  runner.addPilot('me');
  runner.start(0);
  fly(runner, 'me', [[0, 1, -5], north, [0, 1, 15]], 0);
  assert.deepEqual(runner.respawnPose('me', () => 0, 14).spawn, { agl: 1, speed: 14 });
});

/** One-way: a, then b flown either way (two-way), then c. b faces north; a and c sit beside it. */
const twoWay = () => parseTrack({
  version: 1, id: 'test-two-way', map: 'town', layout: 'oneWay', format: 'laps', start: 'flying',
  gates: [square('a', [0, 0, 10]), square('b', [10, 0, 20]), square('c', [20, 0, 10], Math.PI)],
  sequence: [{ gate: 'a' }, { gate: 'b', twoWay: true }, { gate: 'c' }],
  slots: [{ id: 's1', position: [0, 0, 0], heading: 0 }],
});

test('a two-way gate counts from either side, and the crash respawn faces the way it was flown', () => {
  for (const [label, path, facing] of [
    ['along', [[0, 1, 5], [0, 1, 15], [10, 1, 15], [10, 1, 25]], 0],
    ['against', [[0, 1, 5], [0, 1, 30], [10, 1, 30], [10, 1, 15]], Math.PI],
  ] as [string, Vec3[], number][]) {
    const runner = new RaceRunner(twoWay());
    runner.addPilot('p');
    runner.start(0);
    const events = record(runner);
    fly(runner, 'p', path, 0);
    assert.deepEqual(events.filter((e) => e.type === 'gate').map((e) => e.gate), ['a', 'b'], label);
    assert.equal(events.some((e) => e.type === 'missed'), false, label);
    near(runner.respawnPose('p', () => 0).heading, facing);
  }
});

test('a one-way gate flown from behind still does not count', () => {
  const t = twoWay();
  const runner = new RaceRunner({ ...t, sequence: [{ gate: 'a' }, { gate: 'b' }, { gate: 'c' }] });
  runner.addPilot('p');
  runner.start(0);
  const events = record(runner);
  fly(runner, 'p', [[0, 1, 5], [0, 1, 30], [10, 1, 30], [10, 1, 15]], 0);
  assert.deepEqual(events.filter((e) => e.type === 'gate').map((e) => e.gate), ['a']);
});

test('parseTrack keeps twoWay, and refuses it with reverse or as a non-boolean', () => {
  assert.equal(twoWay().sequence[1].twoWay, true);
  assert.equal(twoWay().sequence[0].twoWay, undefined);
  const base = {
    version: 1, id: 'x', map: 'town', layout: 'oneWay', format: 'laps',
    gates: [square('a', [0, 0, 10])], slots: [{ id: 's1', position: [0, 0, 0], heading: 0 }],
  };
  assert.throws(() => parseTrack({ ...base, sequence: [{ gate: 'a', twoWay: true, reverse: true }] }), /two-way step has no reverse/);
  assert.throws(() => parseTrack({ ...base, sequence: [{ gate: 'a', twoWay: 'yes' }] }), /twoWay/);
});

/** North from sf: a checkpoint off to the east that turns back west, then g1 further north. */
const withCheckpoint = (required?: boolean) => parseTrack({
  version: 1, id: 'test-checkpoint', map: 'town', layout: 'circuit', format: 'laps', laps: 1, start: 'flying',
  gates: [
    { ...square('sf', [0, 0, 0]), kind: 'startFinish' },
    { ...square('cp', [10, 0, 10], -Math.PI / 2), kind: 'checkpoint', ...(required ? { required } : {}) },
    square('g1', [0, 0, 20], Math.PI),
  ],
  sequence: [{ gate: 'sf' }, { gate: 'cp' }, { gate: 'g1' }],
  slots: [{ id: 's1', position: [0, 0, -5], heading: 0, agl: 1, speed: 10 }],
});

test('a checkpoint is a waypoint unless it must be flown: skipping it is no miss, flying it moves the crash restart', () => {
  const lap: Vec3[] = [[0, 1, 5], [-5, 1, 25], [0, 1, 25], [0, 1, 15], [0, 1, 5], [-5, 1, 5], [-5, 1, -5], [0, 1, -5], [0, 1, 1]];
  const start = (track = withCheckpoint()) => {
    const runner = new RaceRunner(track);
    runner.addPilot('me');
    const events = record(runner);
    runner.start(0);
    return { runner, events, t: fly(runner, 'me', [[0, 1, -5], [0, 1, 5]], 0) };
  };
  const { runner, events, t } = start();
  let s = runner.snapshot('me', t);
  assert.deepEqual([s.gate, s.gates, s.nextGate, s.nextStep, s.afterGate], [2, 2, 'g1', 2, 'sf']);
  // After a crash here: past the start/finish, facing the checkpoint.
  near(runner.respawnPose('me', () => 0).heading, Math.atan2(10, 7));
  fly(runner, 'me', lap, t);
  assert.deepEqual(events.filter((e) => e.type !== 'lap').map((e) => e.gate ?? e.type), ['go', 'sf', 'g1', 'sf', 'finish']);

  const through = start();
  fly(through.runner, 'me', [[0, 1, 5], [15, 1, 5], [15, 1, 10], [5, 1, 10]], through.t);
  const pose = through.runner.respawnPose('me', () => 0);
  near(pose.at[0], 7); // 3 m past the checkpoint, on its way
  near(pose.heading, -Math.PI / 2);
  s = through.runner.snapshot('me', 60);
  assert.equal(s.nextGate, 'g1');
  assert.equal(through.events.filter((e) => e.type === 'gate').length, 1, 'nothing counted');

  const must = start(withCheckpoint(true));
  assert.equal(must.runner.snapshot('me', must.t).nextGate, 'cp');
  fly(must.runner, 'me', lap, must.t);
  assert.ok(!must.events.some((e) => e.type === 'finish'));
});
