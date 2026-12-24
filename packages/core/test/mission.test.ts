import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AircraftState, FlightModel } from '../src/flightModel.ts';
import type { Vec3 } from '../src/math.ts';
import { MissionError, inZone, parseMission, pathLength, pathPoint, type Mission } from '../src/mission/mission.ts';
import { MISSIONS, canStartMission, findMission, missionAircraft } from '../src/mission/missions.ts';
import { MissionRunner, withEngineOut, type MissionEvent } from '../src/mission/runner.ts';
import { Simulation, STEP } from '../src/simulation.ts';

const state = (position: Vec3, onGround = false, velocity: Vec3 = [0, 0, 0], crashed = false): AircraftState => ({
  position, velocity, orientation: [0, 0, 0, 1], rates: [0, 0, 0], onGround, crashed,
});

const delivery = (extra: Record<string, unknown> = {}): Mission => parseMission({
  version: 1, id: 'delivery', map: 'town',
  start: { position: [0, 0, 0], heading: 0 },
  objectives: [
    { id: 'lift', trigger: { kind: 'takeoff' } },
    { id: 'gate', trigger: { kind: 'gate', gate: { kind: 'square', position: [0, 5, 50], heading: 0, width: 4, height: 4 } } },
    { id: 'hover', trigger: { kind: 'zone', zone: { center: [0, 0, 100], radius: 5, above: 10 }, hold: 2 } },
    { id: 'drop', trigger: { kind: 'landing', zone: { center: [0, 0, 150], radius: 5 }, maxSpeed: 3 } },
  ],
  ...extra,
});

test('parseMission fills defaults and tags the map frame', () => {
  const m = delivery();
  assert.equal(m.frame, 'map');
  assert.equal(m.failOnCrash, true);
  assert.equal(m.timeLimit, undefined);
  assert.equal(m.objectives.length, 4);
});

test('parseMission lists every problem', () => {
  assert.throws(() => parseMission({
    version: 2, id: '', map: 'town', frame: 'wgs84', start: { position: [0, 0], heading: 0 },
    objectives: [
      { id: 'a', trigger: { kind: 'zone', zone: { center: [0, 0, 0], radius: 0 } } },
      { id: 'a', trigger: { kind: 'teleport' } },
    ],
    timeLimit: -1,
  }), (e: unknown) => {
    assert.ok(e instanceof MissionError);
    for (const p of ['version 2 (expected 1)', 'id', 'frame', 'start', 'a.trigger.zone.radius', 'objectives[1]: id a used twice', 'a.trigger.kind', 'timeLimit']) {
      assert.ok(e.problems.includes(p), `missing "${p}" in ${e.problems.join(', ')}`);
    }
    return true;
  });
  assert.throws(() => parseMission({ version: 1, id: 'x', map: 'town', start: { position: [0, 0, 0], heading: 0 }, objectives: [] }), /objectives: none/);
});

test('inZone: a cylinder, with optional height limits', () => {
  const z = { center: [10, 2, 10] as Vec3, radius: 3, below: 1, above: 4 };
  assert.ok(inZone(z, [12, 2, 10]));
  assert.ok(!inZone(z, [14, 2, 10]), 'too far across');
  assert.ok(!inZone(z, [10, 7, 10]), 'too high');
  assert.ok(!inZone(z, [10, 0.5, 10]), 'too low');
  assert.ok(inZone({ center: [0, 0, 0], radius: 1 }, [0, 500, 0]), 'any height without limits');
});

test('objectives go in order: takeoff, a gate timed inside the move, a held zone, a slow landing in a zone', () => {
  const runner = new MissionRunner(delivery());
  const events: MissionEvent[] = [];
  runner.on((e) => events.push(e));
  // A landing first does nothing: the takeoff comes first.
  runner.handle({ type: 'landing', id: 'p', time: 0.5 }, state([0, 0, 150], true));
  assert.equal(runner.index, 0);
  runner.handle({ type: 'takeoff', id: 'p', time: 1 }, state([0, 0.2, 0]));
  // Through the gate between 2 s and 3 s, three quarters of the way.
  runner.update(2, state([0, 6, 35]));
  runner.update(3, state([0, 6, 55]));
  assert.equal(runner.index, 2);
  assert.ok(Math.abs(events[1].time - 2.75) < 1e-9, `gate at ${events[1].time}`);
  // The zone must be held 2 s on end: leaving starts it again.
  runner.update(4, state([0, 5, 100]));
  runner.update(5, state([20, 5, 100]));
  runner.update(6, state([0, 5, 100]));
  runner.update(7, state([0, 5, 100]));
  assert.deepEqual(runner.snapshot(7).held, { seconds: 1, needed: 2 });
  runner.update(8, state([0, 5, 100]));
  assert.equal(runner.index, 3);
  // Too fast, then outside the zone, then right.
  runner.handle({ type: 'landing', id: 'p', time: 10 }, state([0, 0, 150], true, [0, 0, 6]));
  runner.handle({ type: 'landing', id: 'p', time: 11 }, state([20, 0, 150], true, [0, 0, 1]));
  assert.equal(runner.phase, 'flying');
  runner.handle({ type: 'landing', id: 'p', time: 12 }, state([1, 0, 151], true, [0, 0, 1]));
  assert.equal(runner.phase, 'complete');
  assert.deepEqual(events.map((e) => e.objective ?? e.type), ['lift', 'gate', 'hover', 'drop', 'complete']);
  const snap = runner.snapshot(30);
  assert.equal(snap.time, 12, 'the clock stops at the end');
  assert.equal(snap.next, null);
  assert.equal(snap.index, 4);
});

test('a crash fails the mission unless it allows crashes; the time limit fails it at the limit', () => {
  const crashy = new MissionRunner(delivery());
  crashy.handle({ type: 'crash', id: 'p', time: 4 }, state([0, 0, 10], true, [0, 0, 0], true));
  assert.equal(crashy.phase, 'failed');
  assert.equal(crashy.reason, 'crash');

  const forgiving = new MissionRunner(delivery({ failOnCrash: false }));
  forgiving.handle({ type: 'crash', id: 'p', time: 4 }, state([0, 0, 10], true, [0, 0, 0], true));
  assert.equal(forgiving.phase, 'flying');

  const timed = new MissionRunner(delivery({ timeLimit: 30 }), 100);
  const events: MissionEvent[] = [];
  timed.on((e) => events.push(e));
  timed.update(120, state([0, 0, 0], true));
  assert.equal(timed.snapshot(120).timeLeft, 10);
  timed.update(131, state([0, 0, 0], true));
  assert.equal(timed.phase, 'failed');
  assert.deepEqual(events, [{ type: 'failed', time: 130, reason: 'timeUp' }]);
  assert.equal(timed.snapshot(200).time, 30);
});

test('attach follows one aircraft in the simulation, reading its state at each event', () => {
  // A stand-in model: climbs off the ground after 0.1 s.
  let t = 0;
  const mine = state([0, 0, 0], true);
  const model = {
    state: mine,
    step(_c: unknown, dt: number) { t += dt; mine.onGround = t < 0.1; mine.position = [0, t < 0.1 ? 0 : 1, 0]; },
    reset() {},
  } as unknown as FlightModel;
  const theirs = state([0, 0, 0], true);
  const other = { state: theirs, step() { theirs.onGround = false; }, reset() {} } as unknown as FlightModel;
  const sim = new Simulation();
  sim.add('me', model);
  sim.add('them', other);
  const runner = new MissionRunner(parseMission({
    version: 1, id: 'hop', map: 'town', start: { position: [0, 0, 0], heading: 0 },
    objectives: [{ id: 'lift', trigger: { kind: 'takeoff' } }],
  }));
  const stop = runner.attach(sim, 'me');
  sim.advance(STEP * 2, () => ({}) as never); // 'them' takes off: not ours
  assert.equal(runner.phase, 'flying');
  sim.advance(0.2, () => ({}) as never);
  assert.equal(runner.phase, 'complete');
  stop();
});

const mission = (trigger: Record<string, unknown>, extra: Record<string, unknown> = {}) => parseMission({
  version: 1, id: 'one', map: 'town', start: { position: [0, 0, 0], heading: 0 },
  objectives: [{ id: 'it', trigger }], ...extra,
});

test('parseMission checks the rescue, pursuit and air show triggers', () => {
  assert.throws(() => parseMission({
    version: 1, id: 'x', map: 'town', start: { position: [0, 0, 0], heading: 0 },
    objectives: [
      { id: 'a', trigger: { kind: 'zone', zone: { center: [0, 0, 0], radius: 5 }, maxSpeed: 0 } },
      { id: 'b', trigger: { kind: 'pursuit', path: [[0, 0, 0]], speed: 0, radius: -1, seconds: 'x', loop: 1 } },
      { id: 'c', trigger: { kind: 'manoeuvre', manoeuvre: 'barrel', within: 0 } },
    ],
  }), (e: unknown) => {
    assert.ok(e instanceof MissionError);
    assert.deepEqual(e.problems, ['a.trigger.maxSpeed', 'b.trigger.path', 'b.trigger.speed', 'b.trigger.radius',
      'b.trigger.seconds', 'b.trigger.loop', 'c.trigger.manoeuvre', 'c.trigger.within']);
    return true;
  });
  assert.equal(mission({ kind: 'manoeuvre', manoeuvre: 'roll' }).objectives[0].trigger.kind, 'manoeuvre');
});

test('pathPoint walks straight legs, held at the end or round again with loop', () => {
  const square: Vec3[] = [[0, 0, 0], [10, 0, 0], [10, 0, 10], [0, 0, 10]];
  assert.equal(pathLength(square), 30);
  assert.equal(pathLength(square, true), 40);
  assert.deepEqual(pathPoint(square, 15), [10, 0, 5]);
  assert.deepEqual(pathPoint(square, 99), [0, 0, 10], 'held at the end');
  assert.deepEqual(pathPoint(square, -5), [0, 0, 0], 'held at the start');
  assert.deepEqual(pathPoint(square, 35, true), [0, 0, 5], 'the closing leg');
  assert.deepEqual(pathPoint(square, 45, true), [5, 0, 0], 'round again');
});

test('a rescue hover counts only while slow enough in the zone', () => {
  const runner = new MissionRunner(mission({ kind: 'zone', zone: { center: [0, 0, 0], radius: 5, above: 4 }, hold: 3, maxSpeed: 1 }));
  runner.update(0, state([0, 2, 0], false, [0, 0, 4]));
  runner.update(1, state([0, 2, 0], false, [0, 0, 4]));
  assert.equal(runner.snapshot(1).held?.seconds, 0, 'too fast: not held');
  runner.update(2, state([0, 2, 0], false, [0.5, 0, 0]));
  runner.update(4, state([0, 2, 0], false, [0.5, 0, 0]));
  runner.update(4.5, state([0, 2, 0], false, [2, 0, 0]));
  assert.equal(runner.snapshot(4.5).held?.seconds, 0, 'speeding up starts it again');
  runner.update(5, state([0, 2, 0], false, [0, 0.2, 0]));
  runner.update(7.9, state([0, 2, 0], false, [0, 0.2, 0]));
  assert.equal(runner.phase, 'flying');
  runner.update(8, state([0, 2, 0], false, [0, 0.2, 0]));
  assert.equal(runner.phase, 'complete');
  assert.equal(runner.snapshot().time, 8);
});

test('a pursuit counts the seconds near a target moving along its path, not on end', () => {
  const runner = new MissionRunner(mission({ kind: 'pursuit', path: [[0, 10, 0], [0, 10, 100]], speed: 10, radius: 3, seconds: 4 }));
  assert.deepEqual(runner.snapshot(0).target, [0, 10, 0]);
  runner.update(0, state([0, 10, -2]));
  // Flies with the target for 2 s, falls 10 m behind for 2 s, then catches up again.
  runner.update(1, state([0, 10, 9]));
  runner.update(2, state([0, 10, 19]));
  assert.deepEqual(runner.snapshot(2), {
    phase: 'flying', index: 0, count: 1, next: runner.mission.objectives[0], time: 2, timeLeft: null,
    held: { seconds: 2, needed: 4 }, target: [0, 10, 20], reason: null, loaded: false, engineOut: false,
  });
  runner.update(3, state([0, 10, 20]));
  runner.update(4, state([0, 10, 30]));
  assert.equal(runner.snapshot(4).held?.seconds, 2, 'not counted while behind');
  runner.update(5, state([0, 10, 49]));
  assert.equal(runner.phase, 'flying');
  runner.update(6, state([0, 10, 60]));
  assert.equal(runner.phase, 'complete');
  assert.equal(runner.snapshot().target, null);
});

test('a pursuit target waits at the end of its path, or goes round with loop', () => {
  const held = new MissionRunner(mission({ kind: 'pursuit', path: [[0, 0, 0], [0, 0, 10]], speed: 5, radius: 1, seconds: 9 }));
  held.update(0, state([0, 0, 0]));
  held.update(10, state([0, 0, 0]));
  assert.deepEqual(held.snapshot(10).target, [0, 0, 10]);
  const round = new MissionRunner(mission({ kind: 'pursuit', path: [[0, 0, 0], [0, 0, 10]], speed: 5, radius: 1, seconds: 9, loop: true }));
  round.update(0, state([0, 0, 0]));
  round.update(5, state([0, 0, 0]));
  assert.deepEqual(round.snapshot(5).target, [0, 0, 5], '25 m round a 20 m loop');
});

/** A turn of angle rad about one body axis (0 pitch, 2 roll) over seconds, in steps, from level. */
function figure(runner: MissionRunner, axis: 0 | 2, angle: number, seconds: number, from = 0, steps = 60) {
  const rate = angle / seconds;
  for (let i = 0; i <= steps; i++) {
    const t = from + (i / steps) * seconds;
    const a = (i / steps) * angle;
    const rates: Vec3 = [0, 0, 0];
    rates[axis] = rate;
    const s = state([0, 50, 0]);
    s.orientation = axis === 0 ? [Math.sin(-a / 2), 0, 0, Math.cos(-a / 2)] : [0, 0, Math.sin(a / 2), Math.cos(a / 2)];
    s.rates = rates;
    runner.update(t, s);
  }
}

test('a loop: a whole turn about the pitch axis, nose up on the way, within the time', () => {
  const loop = new MissionRunner(mission({ kind: 'manoeuvre', manoeuvre: 'loop' }));
  figure(loop, 0, 0.8 * 2 * Math.PI, 4);
  assert.equal(loop.phase, 'flying', 'four fifths of a loop is not one');
  const whole = new MissionRunner(mission({ kind: 'manoeuvre', manoeuvre: 'loop' }));
  figure(whole, 0, 2 * Math.PI, 5);
  assert.equal(whole.phase, 'complete');
  // Too slow for its window: the start of it has gone out of the window by the end.
  const slow = new MissionRunner(mission({ kind: 'manoeuvre', manoeuvre: 'loop', within: 5 }));
  figure(slow, 0, 2 * Math.PI, 10);
  assert.equal(slow.phase, 'flying');
});

test('a steep turn is no loop: its pitch rate adds up but the nose never points up', () => {
  const runner = new MissionRunner(mission({ kind: 'manoeuvre', manoeuvre: 'loop' }));
  // Banked 80° and turning 360° at 30°/s: the body pitch rate is the turn rate's share, sin 80°.
  const bank = 80 * Math.PI / 180;
  for (let t = 0; t <= 14; t += 0.05) {
    const s = state([0, 50, 0]);
    s.orientation = [0, 0, Math.sin(bank / 2), Math.cos(bank / 2)];
    s.rates = [-Math.sin(bank) * Math.PI / 6, Math.cos(bank) * Math.PI / 6, 0];
    runner.update(t, s);
  }
  assert.equal(runner.phase, 'flying');
});

test('a roll: a whole turn about the roll axis; one way and back is none', () => {
  const back = new MissionRunner(mission({ kind: 'manoeuvre', manoeuvre: 'roll' }));
  figure(back, 2, Math.PI, 1.5);
  figure(back, 2, -Math.PI, 1.5, 1.6);
  assert.equal(back.phase, 'flying');
  const roll = new MissionRunner(mission({ kind: 'manoeuvre', manoeuvre: 'roll' }));
  const events: MissionEvent[] = [];
  roll.on((e) => events.push(e));
  figure(roll, 2, -2 * Math.PI, 3);
  assert.equal(roll.phase, 'complete');
  assert.ok(events[0].time <= 3 && events[0].time >= 0.9 * 3 - 0.1, `done at ${events[0].time}`);
  // On the ground nothing counts: a roll there is a crash, not a figure.
  const ground = new MissionRunner(mission({ kind: 'manoeuvre', manoeuvre: 'roll' }));
  for (let t = 0; t <= 3; t += 0.05) {
    const s = state([0, 0, 0], true);
    s.rates = [0, 0, 4];
    ground.update(t, s);
  }
  assert.equal(ground.phase, 'flying');
});

const cargoRun = (extra: Record<string, unknown> = {}) => parseMission({
  version: 1, id: 'parcel', map: 'town', start: { position: [0, 0, 0], heading: 0 },
  objectives: [
    { id: 'pickup', trigger: { kind: 'landing', zone: { center: [0, 0, 50], radius: 5 } }, cargo: 'load' },
    { id: 'lift', trigger: { kind: 'takeoff' } },
    { id: 'drop', trigger: { kind: 'landing', zone: { center: [0, 0, 150], radius: 5 } }, cargo: 'unload' },
  ],
  cargo: { maxDescent: 1.5 },
  ...extra,
});

test('parseMission checks a delivery: load before unload, one at a time, with cargo settings', () => {
  assert.equal(cargoRun().cargo?.maxDescent, 1.5);
  assert.throws(() => cargoRun({ objectives: cargoRun().objectives.slice(0, 2) }), /still aboard/);
  assert.throws(() => parseMission({
    version: 1, id: 'x', map: 'town', start: { position: [0, 0, 0], heading: 0 },
    objectives: [
      { id: 'a', trigger: { kind: 'takeoff' }, cargo: 'unload' },
      { id: 'b', trigger: { kind: 'takeoff' }, cargo: 'load' },
      { id: 'c', trigger: { kind: 'takeoff' }, cargo: 'load' },
      { id: 'd', trigger: { kind: 'takeoff' }, cargo: 'drop' },
    ],
  }), (e: unknown) => {
    assert.ok(e instanceof MissionError);
    assert.deepEqual(e.problems, ['a.cargo: nothing aboard to unload', 'c.cargo: a load is already aboard', 'd.cargo',
      'cargo: needed by objectives that load or unload']);
    return true;
  });
  assert.throws(() => cargoRun({ cargo: { maxDescent: 0 } }), /cargo\.maxDescent/);
});

test('a delivery: the load comes aboard, goes down gently and is delivered', () => {
  const runner = new MissionRunner(cargoRun());
  runner.handle({ type: 'landing', id: 'p', time: 1 }, state([0, 0, 50], true, [0, -3, 0]));
  assert.ok(runner.loaded, 'aboard (a hard landing before it is aboard breaks nothing)');
  assert.equal(runner.snapshot(1).loaded, true);
  runner.handle({ type: 'takeoff', id: 'p', time: 2 }, state([0, 0.2, 50]));
  runner.handle({ type: 'landing', id: 'p', time: 9 }, state([0, 0, 150], true, [0, -1, 0]));
  assert.equal(runner.phase, 'complete');
  assert.equal(runner.loaded, false);
});

test('a delivery fails on a hard landing with the load aboard, anywhere, or a crash even where crashes are allowed', () => {
  const hard = new MissionRunner(cargoRun());
  const events: MissionEvent[] = [];
  hard.on((e) => events.push(e));
  hard.handle({ type: 'landing', id: 'p', time: 1 }, state([0, 0, 50], true));
  hard.handle({ type: 'takeoff', id: 'p', time: 2 }, state([0, 0.2, 50]));
  hard.handle({ type: 'landing', id: 'p', time: 5 }, state([40, 0, 90], true, [1, -2, 0]));
  assert.equal(hard.phase, 'failed');
  assert.equal(hard.reason, 'cargoDamaged');
  assert.deepEqual(events.at(-1), { type: 'failed', time: 5, reason: 'cargoDamaged' });

  const crash = new MissionRunner(cargoRun({ failOnCrash: false }));
  crash.handle({ type: 'crash', id: 'p', time: 0.5 }, state([0, 0, 10], true, [0, 0, 0], true));
  assert.equal(crash.phase, 'flying', 'nothing aboard yet: the crash is allowed');
  crash.handle({ type: 'landing', id: 'p', time: 1 }, state([0, 0, 50], true));
  crash.handle({ type: 'crash', id: 'p', time: 3 }, state([0, 0, 60], true, [0, 0, 0], true));
  assert.equal(crash.reason, 'cargoDamaged');
});

const forced = (engineFailure: Record<string, unknown>) => parseMission({
  version: 1, id: 'forced', map: 'town', start: { position: [0, 300, 0], heading: 0, agl: 300, speed: 40 },
  objectives: [
    { id: 'climb', trigger: { kind: 'zone', zone: { center: [0, 300, 500], radius: 50 } } },
    { id: 'land', trigger: { kind: 'landing', zone: { center: [0, 0, 1500], radius: 100 }, maxSpeed: 25 } },
  ],
  engineFailure,
});

test('parseMission checks an engine failure: at a time or after an objective, one of the two', () => {
  assert.deepEqual(forced({ at: 30 }).engineFailure, { at: 30 });
  for (const [bad, problem] of [
    [{}, 'engineFailure: at or after, one of the two'],
    [{ at: 30, after: 'climb' }, 'engineFailure: at or after, one of the two'],
    [{ at: -1 }, 'engineFailure.at'],
    [{ after: 'nowhere' }, 'engineFailure.after'],
    [{ after: 'land' }, 'engineFailure.after'],
  ] as const) assert.throws(() => forced(bad), (e: unknown) => e instanceof MissionError && e.problems.includes(problem), problem);
});

test('the engine fails at its time, once, and the landing after it finishes the mission', () => {
  const runner = new MissionRunner(forced({ at: 20 }), 100);
  const events: MissionEvent[] = [];
  runner.on((e) => events.push(e));
  runner.update(110, state([0, 300, 200]));
  assert.equal(runner.engineOut, false);
  runner.update(121, state([0, 290, 600]));
  runner.update(122, state([0, 280, 640]));
  assert.ok(runner.engineOut);
  assert.equal(runner.snapshot(122).engineOut, true);
  assert.deepEqual(events.filter((e) => e.type === 'engineFailure'), [{ type: 'engineFailure', time: 120 }]);
  assert.deepEqual(withEngineOut({ roll: 0.2, pitch: -0.1, yaw: 0, throttle: 0.8 }), { roll: 0.2, pitch: -0.1, yaw: 0, throttle: 0 });
  runner.update(150, state([0, 300, 500]));
  runner.handle({ type: 'landing', id: 'p', time: 200 }, state([0, 0, 1500], true, [0, -2, 15]));
  assert.equal(runner.phase, 'complete');
});

test('a timed failure precedes a landing reported before the next frame', () => {
  const runner = new MissionRunner(forced({ at: 2 }), 10);
  const events: MissionEvent[] = [];
  runner.on(e => events.push(e));
  runner.update(11, state([0, 300, 500]));
  runner.handle({ type: 'landing', id: 'p', time: 12.01 }, state([0, 0, 1500], true));
  runner.update(12.02, state([0, 0, 1500], true));
  assert.deepEqual(events.map(e => [e.type, e.time]), [
    ['objective', 11], ['engineFailure', 12], ['objective', 12.01], ['complete', 12.01],
  ]);
});

test('a final gate crossed before a timed failure ends the mission first', () => {
  const runner = new MissionRunner(delivery({ objectives: [delivery().objectives[1]], engineFailure: { at: 2 } }));
  runner.update(1.9, state([0, 5, 49]));
  runner.update(2.1, state([0, 5, 53]));
  assert.equal(runner.phase, 'complete');
  assert.equal(runner.engineOut, false);
});

test('an engine failure after an objective comes when that objective is done', () => {
  const runner = new MissionRunner(forced({ after: 'climb' }));
  const events: MissionEvent[] = [];
  runner.on((e) => events.push(e));
  runner.update(5, state([0, 300, 100]));
  assert.equal(runner.engineOut, false);
  runner.update(12, state([0, 300, 510]));
  assert.ok(runner.engineOut);
  assert.deepEqual(events.map((e) => e.type), ['objective', 'engineFailure']);
});

test('built-in missions parse and list flyable airplanes for engine-failure landing', () => {
  assert.ok(MISSIONS.length >= 1);
  const m = findMission('town-engine-out');
  assert.ok(m?.engineFailure);
  const aircraft = missionAircraft(m);
  assert.equal(aircraft[0]?.id, 'tourer');
  assert.ok(aircraft.every((a) => a.category === 'airplane'));
  assert.ok(canStartMission('town-engine-out', 'tourer'));
  assert.ok(!canStartMission('town-engine-out', 'whoop'));
});

test('a landing with a roll ends after the roll, when stopped, or not at all if it flies on or crashes', () => {
  const rolling = () => new MissionRunner(mission({ kind: 'landing', roll: 5 }));
  const land = { type: 'landing', id: 'p', time: 10 } as const;
  const down = state([0, 0, 0], true, [0, 0, 20]), up = state([0, 1, 0], false, [0, 0, 20]);
  const whole = rolling();
  whole.handle(land, down);
  whole.update(11, down);
  whole.update(12, up); // a bounce
  whole.update(13, down);
  assert.equal(whole.phase, 'flying');
  whole.update(15, down);
  assert.equal(whole.phase, 'complete');

  const stopped = rolling();
  stopped.handle(land, down);
  stopped.update(12, state([0, 0, 0], true));
  assert.equal(stopped.phase, 'complete');

  const away = rolling();
  away.handle(land, down);
  away.update(13, up);
  away.update(16, down); // the event that says it landed again is still to come
  assert.equal(away.phase, 'flying');

  const crashed = rolling();
  crashed.handle(land, down);
  crashed.handle({ type: 'crash', id: 'p', time: 12 }, state([0, 0, 0], true, [0, 0, 5], true));
  assert.equal(crashed.reason, 'crash');
});
