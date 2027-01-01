import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RACER, WHOOP } from '../src/aircraft.ts';
import { assistFromSwitch } from '../src/assist.ts';
import { NEUTRAL, type Controls } from '../src/input.ts';
import { attitude } from '../src/instruments.ts';
import { fromAxisAngle, rotate, type Vec3 } from '../src/math.ts';
import { AUTO_ARM_SECONDS, groundEffect, LEVEL_RATES, Quadcopter, type QuadSpec } from '../src/quadcopter.ts';
import { rateAt } from '../src/rates.ts';
import { gateSolids, type Gate } from '../src/gates.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';
import { FLAT_WORLD, fieldWorld, touch, type World } from '../src/world.ts';

const run = (q: Quadcopter, c: Partial<Controls>, seconds: number, world: World = FLAT_WORLD) => {
  for (let i = 0; i < seconds * 240; i++) q.step({ ...NEUTRAL, ...c }, 1 / 240, world);
};
/** A whoop in this mode, hovering 10 m up, level and still. */
function hovering(assist: Quadcopter['assist']) {
  const q = new Quadcopter(WHOOP);
  q.assist = assist;
  Object.assign(q.state, { position: [0, 10, 0], onGround: false });
  run(q, { throttle: q.hoverOutput }, 0.5);
  return q;
}
const DEG = 180 / Math.PI;

test('a whoop hovers at about a third of its throttle, and outclimbs its weight five times over', () => {
  const q = new Quadcopter(WHOOP);
  assert.ok(q.hoverOutput > 0.2 && q.hoverOutput < 0.4, `hover ${q.hoverOutput}`);
  assert.ok(4 * q.maxThrust / (WHOOP.mass * 9.81) > 4.5);
});

test('stick to rate: gentle near the centre, the full rate at full stick', () => {
  const stickRate = (x: number) => rateAt('actual', { rcRate: 70, rate: 670, expo: 0.54 }, x);
  assert.equal(stickRate(0), 0);
  assert.ok(Math.abs(stickRate(1) - 670) < 1e-9);
  assert.equal(stickRate(-0.5), -stickRate(0.5));
  assert.ok(stickRate(0.1) < 0.1 * 670 / 2);
});

test('throttle down on the ground: disarmed, props still; raised, it lifts off', () => {
  const q = new Quadcopter(WHOOP);
  run(q, {}, 1);
  assert.ok(q.motorOutputs.every((o) => o === 0) && q.state.onGround);
  run(q, { throttle: 0.6 }, 1);
  assert.ok(!q.state.onGround && q.state.position[1] > 1 && !q.state.crashed);
  // A bound arm switch wins over the throttle.
  const off = new Quadcopter(WHOOP);
  run(off, { throttle: 0.6, aux: { arm: 0 } }, 1);
  assert.ok(off.state.onGround);
});

test('no arm switch: it arms on its own 3 s after a reset, and a landing disarms it once flown', () => {
  const q = new Quadcopter(WHOOP);
  run(q, {}, AUTO_ARM_SECONDS - 0.5);
  assert.ok(q.motorOutputs.every((o) => o === 0), 'still disarmed');
  run(q, {}, 1);
  assert.ok(q.motorOutputs.every((o) => o > 0) && q.state.onGround, 'armed: props at idle, still on the ground');
  run(q, { throttle: 0.6 }, 1);
  assert.ok(!q.state.onGround);
  run(q, { throttle: 0.2 }, 6);
  run(q, {}, 4); // it tumbles, and turns itself back over
  assert.ok(q.state.onGround && q.motorOutputs.every((o) => o === 0), 'landed, throttle down: disarmed');
  run(q, {}, AUTO_ARM_SECONDS + 1);
  assert.ok(q.motorOutputs.every((o) => o === 0), 'once per reset: it stays disarmed');
  // A bound switch: never on its own.
  const sw = new Quadcopter(WHOOP);
  run(sw, { aux: { arm: 0 } }, AUTO_ARM_SECONDS + 1);
  assert.ok(sw.motorOutputs.every((o) => o === 0));
});

test('trainer: full stick tilts it to 55°, then let go it levels', () => {
  const q = hovering('trainer');
  run(q, { throttle: q.hoverOutput, roll: 1 }, 0.6);
  assert.ok(Math.abs(attitude(q.state.orientation).roll - 55) < 4, `roll ${attitude(q.state.orientation).roll}`);
  run(q, { throttle: q.hoverOutput }, 0.6);
  assert.ok(Math.abs(attitude(q.state.orientation).roll) < 3);
  run(q, { throttle: q.hoverOutput, pitch: -1 }, 0.6);
  assert.ok(Math.abs(attitude(q.state.orientation).pitch + 55) < 4, 'stick forward: nose down');
});

test('acro: full stick rolls at its full rate; let go, it holds the attitude it is in', () => {
  const q = hovering('acro');
  run(q, { throttle: 0.35, roll: 1 }, 0.3);
  assert.ok(Math.abs(-q.state.rates[2] * DEG - 750) < 120, `rate ${-q.state.rates[2] * DEG}`);
  run(q, { throttle: 0.35, roll: 1 }, 0.1);
  run(q, { throttle: 0.35 }, 0.4);
  const held = attitude(q.state.orientation).roll;
  run(q, { throttle: 0.35 }, 0.5);
  assert.ok(Math.abs(attitude(q.state.orientation).roll - held) < 5, 'no self-levelling');
});

test('sport: small sticks tilt and level as trainer; full stick flips it over', () => {
  const q = hovering('sport');
  run(q, { throttle: q.hoverOutput, roll: 0.3 }, 0.6);
  const small = attitude(q.state.orientation).roll;
  assert.ok(small > 5 && small < 30, `small ${small}`);
  const flip = hovering('sport');
  let over = false;
  for (let i = 0; i < 0.6 * 240 && !over; i++) {
    run(flip, { throttle: 0.35, roll: 1 }, 1 / 240);
    over = Math.abs(attitude(flip.state.orientation).roll) > 150;
  }
  assert.ok(over, 'upside down at full stick');
});

test('easy: throttle centred holds the height; sticks let go, it stops', () => {
  const q = hovering('easy');
  const y = q.state.position[1];
  run(q, { throttle: 0.5 }, 2);
  assert.ok(Math.abs(q.state.position[1] - y) < 0.5);
  run(q, { throttle: 0.5, pitch: -1 }, 2);
  assert.ok(q.state.velocity[2] > 4, 'flies forward');
  assert.ok(Math.abs(attitude(q.state.orientation).pitch) <= 31, 'tilt limited');
  run(q, { throttle: 0.5 }, 4);
  assert.ok(Math.hypot(q.state.velocity[0], q.state.velocity[2]) < 1.5, 'stopped');
  assert.ok(Math.abs(q.state.position[1] - y) < 1.5);
});

/** Dropped onto flat ground at this speed, m/s, or flown level into a wall at it: crashed? */
function hit(spec: QuadSpec, speed: number, into: 'ground' | 'wall') {
  const q = new Quadcopter(spec);
  if (into === 'ground') {
    Object.assign(q.state, { position: [0, 0.3, 0], velocity: [0, -speed, 0], onGround: false });
    run(q, {}, 0.5);
  } else {
    q.assist = 'acro';
    q.reset([0, 0, 298], 0, { agl: 2, speed });
    run(q, { throttle: q.hoverOutput }, 0.5, WALLED);
  }
  return q.state.crashed;
}
const WALLED = fieldWorld({
  ...TOWN_AIRFIELD, trees: [],
  structures: [{ kind: 'building', x: 0, z: 301, width: 20, length: 1, top: 6, surface: 'concrete' }],
});

test('it lands softly at a slow descent, and breaks when dropped hard', () => {
  const q = new Quadcopter(WHOOP);
  Object.assign(q.state, { position: [0, 0.3, 0], velocity: [0, -1.5, 0], onGround: false });
  run(q, {}, 1);
  assert.ok(q.state.onGround && !q.state.crashed);
  assert.ok(hit(WHOOP, 14, 'ground'));
});

test('a whoop shrugs off bumps that break a 5" racer', () => {
  assert.ok(!hit(WHOOP, 8, 'ground') && hit(RACER, 8, 'ground'), 'a hard drop');
  assert.ok(!hit(WHOOP, 9, 'wall') && hit(RACER, 9, 'wall'), 'into a wall');
  assert.ok(hit(WHOOP, 16, 'wall'), 'into a wall near its top speed');
});

/** Dropped from a few cm, turned this far about this body axis: on its back, side or nose. */
function tipped(spec: typeof WHOOP, axis: Vec3, angle: number, assist: Quadcopter['assist']) {
  const q = new Quadcopter(spec);
  q.assist = assist;
  Object.assign(q.state, { position: [0, 0.1, 0], onGround: false, orientation: fromAxisAngle(axis, angle) });
  return q;
}
const upright = (q: Quadcopter) => rotate(q.state.orientation, [0, 1, 0])[1];

test('turtle mode: easy and trainer flip a quad lying on its back, side or nose back onto its feet', () => {
  for (const spec of [WHOOP, RACER]) {
    for (const [axis, angle, assist] of [
      [[0, 0, 1], Math.PI, 'trainer'], [[0, 0, 1], Math.PI / 2, 'easy'], [[1, 0, 0], 2, 'trainer'],
    ] as const) {
      const q = tipped(spec, [...axis], angle, assist);
      run(q, {}, 0.5);
      assert.equal(q.state.turtle, 'flipping', 'lying tipped: the turtle mode message shows');
      run(q, {}, 2.5);
      assert.ok(!q.state.turtle);
      const what = `${spec === WHOOP ? 'whoop' : 'racer'} ${assist} turned ${angle.toFixed(1)}`;
      assert.ok(upright(q) > 0.95 && q.state.onGround && !q.state.crashed, `${what}: up ${upright(q)}`);
      assert.ok(q.motorOutputs.every((o) => o === 0), `${what}: motors back to normal (disarmed)`);
    }
  }
  // Then it flies as usual.
  const q = tipped(WHOOP, [0, 0, 1], Math.PI, 'trainer');
  run(q, {}, 3);
  run(q, { throttle: 0.6 }, 1);
  assert.ok(q.state.position[1] > 1 && upright(q) > 0.9);
});

test('turtle mode: sport and acro leave it on its back and say so, until the turtle switch flips it, or the way a stick is pushed', () => {
  for (const assist of ['sport', 'acro'] as const) {
    const q = tipped(WHOOP, [0, 0, 1], Math.PI, assist);
    run(q, {}, 3);
    assert.ok(upright(q) < -0.8, `${assist}: still on its back`);
    assert.equal(q.state.turtle, 'waiting', 'the screen says how to flip it');
    run(q, { aux: { turtle: 1 } }, 0.1);
    assert.equal(q.state.turtle, 'flipping');
    run(q, { aux: { turtle: 1 } }, 2.5);
    assert.ok(upright(q) > 0.95 && q.state.onGround && !q.state.turtle, `${assist}: the switch alone flips it`);
  }
  for (const stick of [{ roll: 1 }, { roll: -1 }, { pitch: 1 }, { pitch: -1 }]) {
    const q = tipped(RACER, [0, 0, 1], Math.PI, 'acro');
    run(q, { ...stick, aux: { turtle: 1 } }, 3);
    assert.ok(upright(q) > 0.95 && q.state.onGround && !q.state.crashed, `${JSON.stringify(stick)}, still held: up ${upright(q)}`);
    run(q, { throttle: 0.6 }, 1);
    assert.ok(q.state.position[1] > 1, 'the stick let go, it flies');
  }
  // The switch pressed on and off again earlier changes nothing for easy and trainer.
  const off = tipped(WHOOP, [0, 0, 1], Math.PI, 'trainer');
  run(off, { aux: { turtle: 0 } }, 3);
  assert.ok(upright(off) > 0.95);
});

test('flown into a solid gate\'s post or beam, a racer never ends up stuck inside it', () => {
  // A 2 m gate's posts are 0.12 m across: less than the gaps between the racer's outer
  // contact points. Pressed in, then pulled back and up, as a pilot would.
  // The ring's side, at the same height, is where the post is.
  for (const kind of ['square', 'ring'] as const) {
    const gate: Gate = { kind, position: [0, 0, 300], heading: 0, width: 2, height: 2 };
    const world = fieldWorld({ ...TOWN_AIRFIELD, structures: [], trees: [] }, [], gateSolids(gate));
    const t = touch();
    for (const assist of ['easy', 'acro'] as const) {
      for (const x of [1, 1.06, 1.12, 1.18]) {
        for (const speed of [1, 2, 4, 5, 6]) {
          const q = new Quadcopter(RACER);
          q.assist = assist;
          q.reset([x, 0, 299.2], 0, { agl: 1, speed });
          const throttle = assist === 'easy' ? 0.5 : q.hoverOutput + 0.02;
          run(q, { throttle }, 1.5, world);
          run(q, { pitch: 0.5, throttle: Math.min(1, throttle + 0.25) }, 2.5, world);
          const { crashed, position } = q.state;
          assert.ok(crashed || world.touchAt(position, t).depth <= 0.02,
            `${kind}, ${assist} from x ${x} at ${speed} m/s: stuck at ${position.map((v) => v.toFixed(2))}`);
        }
      }
    }
  }
});

test('against a tyre wall a racer is not wedged, and its motors do not hold it there (bug report 1226-3CWM3)', () => {
  // The town's kart circuit, corner 10: each stack 8 cm over the grass. The drone tipped onto its side against
  // it, as in the report, there and a little to either side, with the sticks nearly let go.
  const stack = { kind: 'building', width: 0.6, length: 1.2, top: 0.78, bottom: 0.08, heading: -3.075024, surface: 'concrete',
    shape: { along: 1, round: true, ends: [{ at: [0, 0], half: [0.3, 0.6] }, { at: [0, 0], half: [0.3, 0.6] }] } } as const;
  const world = fieldWorld({ ...TOWN_AIRFIELD, structures: [], trees: [] }, [], [{ ...stack, x: -65.685, z: 128.842 }, { ...stack, x: -65.592, z: 130.239 }]);
  for (const along of [-0.1, 0, 0.1, 0.2, 0.3]) {
    const q = new Quadcopter(RACER);
    q.assist = 'acro';
    q.reset([-66.118, 0, 128.664], 0, { agl: 0.082, speed: 0 });
    Object.assign(q.state, { position: [-66.118, 0.082, 128.664 + along], orientation: [0.2201, 0.808, -0.069, 0.5422], velocity: [1.551, 0.489, -1.169] });
    run(q, { roll: 0.05, pitch: 0.04, throttle: 0.37 }, 1.5, world);
    run(q, {}, 1.5, world);
    const { crashed, position, power } = q.state;
    assert.ok(!crashed);
    assert.ok(power!.amps < 5, `${along}: the throttle down, ${power!.amps} A`);
    // Leaned back off it, it flies away.
    if (rotate(q.state.orientation, [0, 1, 0])[1] < 0.2) run(q, { aux: { turtle: 1 } }, 3, world);
    q.assist = 'easy';
    run(q, { throttle: 1 }, 1.5, world);
    assert.ok(q.state.position[1] > 1.5, `${along}: still at ${position.map((v) => v.toFixed(2))}`);
  }
});

test('a flight mode switch picks trainer, sport or acro; unbound, the chosen level', () => {
  assert.equal(assistFromSwitch(undefined, 'easy'), 'easy');
  assert.deepEqual([0, 1, 2].map((p) => assistFromSwitch(p, 'easy')), ['trainer', 'sport', 'acro']);
  assert.equal(assistFromSwitch(-1, 'acro'), 'easy'); // a stepping button's extra stop
});

test('like the real one: throttle cut, it drops at once; sticks let go, it soon stops', () => {
  // Measured on a real whoop's blackbox: its ESCs brake the props, and its ducts drag.
  const q = hovering('acro');
  const v = q.state.velocity[1];
  run(q, { throttle: 0 }, 0.1);
  const felt = (q.state.velocity[1] - v) / 0.1 / 9.81 + 1;
  assert.ok(felt < 0.45, `still ${felt} g of thrust 0.1 s after the cut`);

  const t = hovering('trainer');
  run(t, { throttle: t.hoverOutput + 0.1, pitch: -1 }, 1);
  const from = [...t.state.position];
  run(t, { throttle: t.hoverOutput }, 4);
  const coasted = Math.hypot(t.state.position[0] - from[0], t.state.position[2] - from[2]);
  assert.ok(coasted < 10 && Math.hypot(t.state.velocity[0], t.state.velocity[2]) < 0.5, `coasted ${coasted} m`);
});

test('a five-inch racer: a sixth of its throttle hovers it, ten times its weight in thrust', () => {
  const q = new Quadcopter(RACER);
  assert.ok(q.hoverOutput > 0.12 && q.hoverOutput < 0.22, `hover ${q.hoverOutput}`);
  const ratio = 4 * q.maxThrust / (RACER.mass * 9.81);
  assert.ok(ratio > 9 && ratio < 13, `thrust to weight ${ratio}`);
});

test('a five-inch racer punches out fast, and flat out it goes as fast as the real ones', () => {
  const q = new Quadcopter(RACER);
  q.assist = 'acro';
  Object.assign(q.state, { position: [0, 50, 0], onGround: false });
  run(q, { throttle: 1 }, 1);
  assert.ok(q.state.velocity[1] > 15, `climbing at ${q.state.velocity[1]} m/s after a second`);
  // Tilted 60° forward at full throttle (angle mode holds the tilt): racers top out around 150 km/h.
  const f = new Quadcopter(RACER);
  f.assist = 'trainer';
  Object.assign(f.state, { position: [0, 200, 0], onGround: false });
  run(f, { throttle: 0.75, pitch: -1 }, 8);
  const speed = Math.hypot(...f.state.velocity) * 3.6;
  assert.ok(speed > 90 && speed < 220 && !f.state.crashed, `${speed} km/h`);
});

test('acro: each axis turns at its own rate, and the rates can change in flight', () => {
  const q = hovering('acro');
  run(q, { throttle: 0.35, yaw: 1 }, 0.4);
  assert.ok(Math.abs(q.state.rates[1] * DEG - 700) < 40, `yaw ${q.state.rates[1] * DEG}`);
  q.rates = { ...q.rates, yaw: { rcRate: 70, rate: 300, expo: 0 } };
  run(q, { throttle: 0.35, yaw: 1 }, 0.4);
  assert.ok(Math.abs(q.state.rates[1] * DEG - 300) < 20, `yaw ${q.state.rates[1] * DEG}`);
  // Half stick: the curve keeps it well under half the full rate.
  run(q, { throttle: 0.35, yaw: 0.5 }, 0.4);
  assert.ok(q.state.rates[1] * DEG < 120, `half stick ${q.state.rates[1] * DEG}`);
});

test("easy and trainer: yaw at the level's own rates, which the setup can change in flight", () => {
  const q = hovering('trainer');
  // Easy holds height with the throttle centred; trainer's is the pilot's.
  const yawAt = (throttle: number) => { run(q, { throttle, yaw: 1 }, 0.6); return q.state.rates[1] * DEG; };
  const throttle = q.hoverOutput;
  assert.ok(Math.abs(yawAt(throttle) - LEVEL_RATES.trainer.rate) < 25, `trainer ${q.state.rates[1] * DEG}`);
  q.levelRates = { trainer: { rcRate: 70, rate: 120, expo: 0 } };
  assert.ok(Math.abs(yawAt(throttle) - 120) < 15, `set ${q.state.rates[1] * DEG}`);
  q.assist = 'easy';
  assert.ok(Math.abs(yawAt(0.5) - LEVEL_RATES.easy.rate) < 20, `easy ${q.state.rates[1] * DEG}`);
  q.levelRates = { ...q.levelRates, easy: { rcRate: 60, rate: 250, expo: 0 } };
  assert.ok(Math.abs(yawAt(0.5) - 250) < 25, `easy set ${q.state.rates[1] * DEG}`);
});

test('ground effect: a prop close over the ground pushes harder, gone a few diameters up, upside down or at speed', () => {
  const r = WHOOP.prop.diameter / 2;
  assert.ok(groundEffect(0, r) > 1.1 && groundEffect(0, r) < 1.2, `${groundEffect(0, r)}`);
  assert.ok(groundEffect(r, r) > 1.05);
  assert.ok(groundEffect(8 * r, r) < 1.002);
  assert.equal(groundEffect(0, r, 0), 1);
  assert.ok(groundEffect(r, r, 1, 3) < 1.01);
  // At the hover output just over the ground it rises; at 10 m it holds.
  const climb = (height: number) => {
    const q = new Quadcopter(WHOOP);
    q.assist = 'acro';
    Object.assign(q.state, { position: [0, height, 0], onGround: false });
    run(q, { throttle: q.hoverOutput }, 0.3);
    return q.state.velocity[1];
  };
  assert.ok(climb(0.06) > climb(10) + 0.1, `${climb(0.06)} against ${climb(10)}`);
});

test('prop wash: sinking straight down into its own wash, a whoop wobbles; hovering or sinking while moving, it does not', () => {
  const wobble = (sink: number, across = 0) => {
    const q = hovering('acro');
    let most = 0;
    for (let i = 0; i < 240; i++) {
      q.state.velocity[1] = -sink; q.state.velocity[2] = across;
      q.step({ ...NEUTRAL, throttle: q.hoverOutput }, 1 / 240, FLAT_WORLD);
      most = Math.max(most, Math.hypot(q.state.rates[0], q.state.rates[2]));
    }
    return most;
  };
  const calm = wobble(0), washed = wobble(3), moving = wobble(3, 8);
  assert.ok(washed > 3 * calm, `${washed} against ${calm} rad/s`);
  assert.ok(moving < washed / 3, `${moving} moving across`);
});

test('airborne reset clears turtle mode and populates motor rpm immediately', () => {
  const q = tipped(RACER, [0, 0, 1], Math.PI, 'acro');
  run(q, { roll: 1, aux: { turtle: 1 } }, 0.5);
  q.reset([0, 0, 0], 0, { agl: 20 });
  assert.equal(!!q.state.turtle, false);
  assert.ok(q.state.power!.rpm > 0, `expected warm-started rpm, got ${q.state.power!.rpm}`);
  const startY = q.state.position[1];
  run(q, { throttle: q.hoverOutput + 0.1 }, 0.3);
  assert.ok(q.state.position[1] > startY, `expected climb, got ${q.state.position[1]} from ${startY}`);
});
