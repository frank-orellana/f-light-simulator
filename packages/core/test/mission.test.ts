import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findAircraft } from '../src/aircraft.ts';
import type { AircraftState, FlightModel } from '../src/flightModel.ts';
import type { Vec3 } from '../src/math.ts';
import { FlightPath } from '../src/mission/flightPath.ts';
import { MissionError, inZone, parseMission, type Mission } from '../src/mission/mission.ts';
import { MISSIONS, canStartMission, findMission, missionAircraft, missionFor } from '../src/mission/missions.ts';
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

/** A mission as JSON, for its variants. */
const VARIED = {
  version: 1, id: 'varied', map: 'town', start: { position: [0, 0, 0], heading: 0 },
  objectives: [{ id: 'lift', trigger: { kind: 'takeoff' } }],
};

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
  const unprintable = { toString: 0 };
  assert.throws(() => parseMission({ version: unprintable, objectives: [{ id: [unprintable], cargo: 'unload' }, { id: unprintable, cargo: 'drop' }] }), (e) =>
    e instanceof MissionError && ['version object (expected 1)', 'object.cargo: nothing aboard to unload', 'object.cargo'].every((p) => e.problems.includes(p)));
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

const DEG = Math.PI / 180;
/** Near enough: a curve's length is added up from its samples. */
const near = (p: Vec3 | undefined, to: Vec3, why?: string) => assert.ok(!!p && Math.hypot(p[0] - to[0], p[1] - to[1], p[2] - to[2]) < 1e-6, `${why ?? ''} ${p?.join(', ')}`);

test('a flight path runs straight between two points at an even pace, held at the end or round again', () => {
  const line = new FlightPath([[0, 10, 0], [0, 10, 100]], 10);
  near(line.pose(0).position, [0, 10, 0]);
  near(line.pose(20).position, [0, 10, 20]);
  near(line.pose(500).position, [0, 10, 100], 'held at the end');
  near(line.pose(-5).position, [0, 10, 0], 'held at the start');
  assert.equal(line.pose(20).bank, 0);
  const round = new FlightPath([[0, 0, 0], [100, 0, 0], [100, 0, 100], [0, 0, 100]], 10, true);
  near(round.pose(round.length + 15).position, round.pose(15).position, 'round again');
});

test('a flight path turns as an airplane does: no kinks, banked into the turn at the rate that bank gives', () => {
  const speed = 13, dt = 0.05;
  // Round to the right (north, then east), over right-angled corners.
  const path = new FlightPath([[0, 30, 0], [0, 30, 120], [120, 40, 120], [120, 40, 0]], speed, true);
  for (let d = 0; d < path.length; d += speed * dt) {
    const a = path.pose(d), b = path.pose(d + speed * dt);
    const wrap = d + speed * dt >= path.length ? 2 * Math.PI : 0;
    const turn = (b.heading + wrap - a.heading) / dt;
    assert.ok(a.bank > 0 && a.bank < 40 * DEG, `banks right, not steeply: ${a.bank / DEG}° at ${d}`);
    assert.ok(Math.abs(b.bank - a.bank) / dt < 30 * DEG, `rolls gently at ${d}`);
    assert.ok(Math.abs(turn - 9.81 * Math.tan(a.bank) / speed) < 0.02, `turn rate ${turn} at ${d}`);
    // It goes where it points.
    const move = Math.atan2(b.position[0] - a.position[0], b.position[2] - a.position[2]);
    assert.ok(Math.abs(Math.sin(move - a.heading)) < 0.02, `heading at ${d}`);
  }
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
  near(runner.snapshot(0).target?.position, [0, 10, 0]);
  runner.update(0, state([0, 10, -2]));
  // Flies with the target for 2 s, falls 10 m behind for 2 s, then catches up again.
  runner.update(1, state([0, 10, 9]));
  runner.update(2, state([0, 10, 19]));
  const { target, ...snap } = runner.snapshot(2);
  near(target?.position, [0, 10, 20]);
  assert.deepEqual(snap, {
    phase: 'flying', index: 0, count: 1, next: runner.mission.objectives[0], time: 2, timeLeft: null,
    held: { seconds: 2, needed: 4 }, reason: null, loaded: false, engineOut: false, flaps: null,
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
  near(held.snapshot(10).target?.position, [0, 0, 10]);
  const square = { kind: 'pursuit', path: [[0, 0, 0], [0, 0, 60], [60, 0, 60], [60, 0, 0]], speed: 5, radius: 1, seconds: 9, loop: true };
  const round = new MissionRunner(mission(square)), start = round.snapshot(0).target?.position;
  round.update(0, state([0, 0, 0]));
  round.update(new FlightPath(square.path as Vec3[], 5, true).length / 5, state([0, 0, 0]));
  near(round.snapshot().target?.position, start!, 'once round');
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

test('a steep turn: a full circle banked past 35° the right way, unbroken', () => {
  /** Degrees turned (right positive) at 15°/s, banked this far (right positive), from time t0. */
  const turn = (runner: MissionRunner, degrees: number, bankDegrees: number, t0 = 0) => {
    const bank = bankDegrees * Math.PI / 180, yaw = Math.sign(degrees) * Math.PI / 12, end = Math.abs(degrees) / 15;
    for (let t = 0; t <= end; t += 0.05) {
      const s = state([0, 50, 0]);
      s.orientation = [0, 0, Math.sin(-bank / 2), Math.cos(bank / 2)];
      s.rates = [-Math.sin(bank) * yaw, Math.cos(bank) * yaw, 0];
      runner.update(t0 + t, s);
    }
    return runner.phase;
  };
  const right = () => new MissionRunner(mission({ kind: 'manoeuvre', manoeuvre: 'turnRight', within: 60 }));
  const left = () => new MissionRunner(mission({ kind: 'manoeuvre', manoeuvre: 'turnLeft', within: 60 }));
  assert.equal(turn(right(), 360, 42), 'complete');
  assert.equal(turn(left(), -360, -42), 'complete');
  assert.equal(turn(right(), 300, 42), 'flying', 'not a whole circle');
  assert.equal(turn(right(), 720, 30), 'flying', 'too shallow');
  assert.equal(turn(right(), -360, -42), 'flying', 'the wrong way');
  const broken = right();
  turn(broken, 200, 42);
  turn(broken, 15, 10, 14); // levels out halfway
  assert.equal(turn(broken, 200, 42, 16), 'flying', 'two halves are no circle');
});

test('a variant changes the mission for its kind of aircraft, and is checked as a mission is', () => {
  const chosen = parseMission({ ...VARIED, variants: { airplane: { start: { position: [70, 0, -300], heading: 0 }, timeLimit: 99 } } });
  assert.deepEqual(missionFor(chosen, findAircraft('tourer')!).start.position, [70, 0, -300]);
  assert.equal(missionFor(chosen, findAircraft('tourer')!).timeLimit, 99);
  assert.equal(missionFor(chosen, findAircraft('cadet')!), chosen);
  assert.throws(() => parseMission({ ...VARIED, variants: { airplane: { timeLimit: -1 } } }), /variants\.airplane/);
  assert.throws(() => parseMission({ ...VARIED, variants: { balloon: {} } }), /variants\.balloon/);
});

test('a level changes the mission, its own variants last, and is checked as a mission is', () => {
  const at = (z: number) => ({ start: { position: [0, 0, z], heading: 0 } });
  const chosen = parseMission({ ...VARIED, variants: { airplane: { ...at(1), timeLimit: 99 } }, levels: [{}, { ...at(2), variants: { rcAirplane: at(3) } }] });
  const flown = (id: string, level?: number) => missionFor(chosen, findAircraft(id)!, level);
  assert.equal(flown('cadet'), chosen, 'the first level is the mission as written');
  assert.equal(flown('tourer', 2).start.position[2], 2, 'a level goes before the variant of the mission');
  assert.equal(flown('tourer', 2).timeLimit, 99, 'and keeps what it does not change');
  assert.equal(flown('cadet', 2).start.position[2], 3);
  assert.throws(() => parseMission({ ...VARIED, levels: [{}] }), /levels/);
  assert.throws(() => parseMission({ ...VARIED, levels: [{}, { timeLimit: -1 }] }), /levels\[1\]/);
  assert.throws(() => parseMission({ ...VARIED, levels: [{}, { variants: { balloon: {} } }] }), /levels\[1\]\.variants\.balloon/);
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
  assert.ok(events[0].time <= 3 && events[0].time >= 0.8 * 3 - 0.1, `done at ${events[0].time}`);
  // On the ground nothing counts: a roll there is a crash, not a figure.
  const ground = new MissionRunner(mission({ kind: 'manoeuvre', manoeuvre: 'roll' }));
  for (let t = 0; t <= 3; t += 0.05) {
    const s = state([0, 0, 0], true);
    s.rates = [0, 0, 4];
    ground.update(t, s);
  }
  assert.equal(ground.phase, 'flying');
});

test('a roll counts after rolling the other way first, and with the nose wandering; three quarters of one does not', () => {
  const roll = () => new MissionRunner(mission({ kind: 'manoeuvre', manoeuvre: 'roll' }));
  // Half a roll left and a bank right, all in the same window, then a whole roll right.
  const after = roll();
  figure(after, 2, -Math.PI, 2);
  figure(after, 2, 2 * Math.PI, 3, 2.1);
  assert.equal(after.phase, 'complete');
  const wandering = roll();
  figure(wandering, 2, 0.85 * 2 * Math.PI, 3); // the rest of the turn went into pitch and yaw
  assert.equal(wandering.phase, 'complete');
  const short = roll();
  figure(short, 2, 0.75 * 2 * Math.PI, 3);
  assert.equal(short.phase, 'flying');
});

test('a gate crossed in the frame before the objective ahead of it is done does not count', () => {
  // What fast-check found: a takeoff late in a frame, the gate passed earlier in it on the ground,
  // and the gate was done before the takeoff and the mission complete.
  const runner = new MissionRunner(parseMission({ ...VARIED, objectives: [
    { id: 'lift', trigger: { kind: 'takeoff' } },
    { id: 'gate', trigger: { kind: 'gate', gate: { kind: 'square', position: [0, 0, 5], heading: 0, width: 10, height: 10 } } },
  ] }));
  const events: MissionEvent[] = [];
  runner.on((e) => events.push(e));
  runner.update(0, state([0, 1, 0], true));
  runner.handle({ type: 'takeoff', id: 'pilot', time: 0.08 }, state([0, 1, 8]));
  runner.update(0.1, state([0, 1, 10]));
  assert.deepEqual(events.map((e) => e.objective ?? e.type), ['lift']);
  // Flown round and through it again, it counts.
  runner.update(5, state([0, 1, -10]));
  runner.update(6, state([0, 1, 10]));
  assert.deepEqual(events.map((e) => e.objective ?? e.type), ['lift', 'gate', 'complete']);
});

test('a gate flown either way counts from both sides only where the mission says so', () => {
  const gate = { kind: 'checkpoint', position: [0, 0, 20], heading: 0, width: 30, height: 12 };
  const fly = (extra: Record<string, unknown>, from: number, to: number) => {
    const runner = new MissionRunner(mission({ kind: 'gate', gate, ...extra }));
    runner.update(1, state([0, 5, from]));
    runner.update(2, state([0, 5, to]));
    return runner.phase;
  };
  assert.equal(fly({ eitherWay: true }, 10, 30), 'complete');
  assert.equal(fly({ eitherWay: true }, 30, 10), 'complete');
  assert.equal(fly({}, 30, 10), 'flying');
  assert.throws(() => mission({ kind: 'gate', gate, eitherWay: 'yes' }), /it\.trigger\.eitherWay/);
});

test('a landing short of the zone counts once it rolls in, from any side; not if it flies in, or came down too fast', () => {
  const land = (speed: number) => {
    const runner = new MissionRunner(mission({ kind: 'landing', zone: { center: [0, 0, 0], radius: 50 }, maxSpeed: 20 }));
    runner.handle({ type: 'landing', id: 'p', time: 1 }, state([0, 0, 70], true, [0, 0, -speed]));
    runner.update(1.1, state([0, 0, 68], true, [0, 0, -10]));
    assert.equal(runner.phase, 'flying', 'not in the zone yet');
    return runner;
  };
  const rolled = land(12);
  rolled.update(4, state([0, 0, 45], true, [0, 0, -6]));
  assert.equal(rolled.phase, 'complete');
  const fast = land(25);
  fast.update(4, state([0, 0, 45], true, [0, 0, -6]));
  assert.equal(fast.phase, 'flying');
  const off = land(12);
  off.handle({ type: 'takeoff', id: 'p', time: 2 }, state([0, 0.2, 60]));
  off.update(4, state([0, 0, 45], true, [0, 0, -6]));
  assert.equal(off.phase, 'flying');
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
    [{ at: 30, runway: { from: [0, 0, 0] } }, 'engineFailure.runway'],
    [{ at: 30, runway: { from: [0, 0, 0], to: [0, 5, 0] } }, 'engineFailure.runway'],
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
