import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ComponentAirplane, type AirplaneSpec } from '../src/airplane.ts';
import { AIRCRAFT, cadetSpec, createFlightModel, findAircraft, KESTREL, TOURER, type FlightSpec } from '../src/aircraft.ts';
import { NEUTRAL, type Controls } from '../src/input.ts';
import { MAX_WATER_DEPTH, MIN_WATER_DEPTH, waterDepthAt, type WaterGrid } from '../src/map.ts';
import { TOWN_AIRFIELD as TEST_FIELD } from '../src/town.ts';
import { fromAxisAngle, rotate, type Vec3 } from '../src/math.ts';
import { fieldWorld, FLAT_WORLD, touch, type World } from '../src/world.ts';

const CADET = cadetSpec();

const run = (m: ComponentAirplane, c: Partial<Controls>, seconds: number, world: World = FLAT_WORLD) => {
  for (let i = 0; i < seconds * 240; i++) m.step({ ...NEUTRAL, ...c }, 1 / 240, world);
};
/** Gliding down onto flat ground at 12 m/s, from 0.5 m, with this bank (rad) and sink rate. */
function landing(bank: number, sink: number) {
  const m = new ComponentAirplane(CADET);
  Object.assign(m.state, {
    position: [0, 0.5, 0], velocity: [0, -sink, 12], onGround: false,
    orientation: fromAxisAngle([0, 0, 1], bank),
  });
  return m;
}

test('parked on its wheels: settled, no bounce, no creep', () => {
  const m = new ComponentAirplane(CADET);
  const start = [...m.state.position];
  run(m, {}, 3);
  assert.ok(m.state.onGround && !m.state.crashed);
  assert.ok(Math.abs(m.state.position[1] - start[1]) < 0.002, `height ${m.state.position[1]}`);
  assert.ok(Math.hypot(...m.state.velocity) < 0.01);
});

test('a gentle landing rolls out; a steep bank or a hard one crashes', () => {
  const good = landing(0.05, 1);
  run(good, {}, 3);
  assert.ok(good.state.onGround && !good.state.crashed);
  const banked = landing(0.6, 1); // the wingtip digs in
  run(banked, {}, 3);
  assert.ok(banked.state.crashed);
  const hard = landing(0, 5);
  run(hard, {}, 3);
  assert.ok(hard.state.crashed && !hard.state.inWater);
});

test('touching water is a crash, however gentle', () => {
  const lake = fieldWorld({ ...TEST_FIELD, structures: [], water: { cell: 10, reach: 100, rows: Array.from({ length: 20 }, () => [0, 20]) } });
  const m = landing(0, 0.3);
  run(m, {}, 2, lake);
  assert.ok(m.state.crashed && m.state.inWater);
  const dry = landing(0, 0.3);
  run(dry, {}, 2, fieldWorld({ ...TEST_FIELD, structures: [] }));
  assert.ok(!dry.state.crashed);
});

test('waterDepthAt slopes gently off a beach and reaches MAX_WATER_DEPTH offshore', () => {
  // West half (cols 0..9, x < 0) is dry beach; east half (cols 10..19, x >= 0) is water (5 m cells).
  const beach: WaterGrid = { cell: 5, reach: 50, rows: Array.from({ length: 20 }, () => [10, 20]) };
  assert.equal(waterDepthAt(beach, -10, 0), 0);
  const surf = waterDepthAt(beach, 2, 0); // 1 cell (5 m) from dry beach -> 0.4 m
  const mid = waterDepthAt(beach, 12, 0); // 3 cells (15 m) from dry beach -> 1.2 m
  const offshore = waterDepthAt(beach, 47, 0); // 10 cells (50 m) from dry beach -> capped at MAX_WATER_DEPTH
  assert.ok(surf >= MIN_WATER_DEPTH && surf < mid && mid < offshore, `${surf} < ${mid} < ${offshore}`);
  assert.equal(offshore, MAX_WATER_DEPTH);
  // All-wet lake (no interior shore) stays at MAX_WATER_DEPTH everywhere.
  const openSea: WaterGrid = { cell: 10, reach: 100, rows: Array.from({ length: 20 }, () => [0, 20]) };
  assert.equal(waterDepthAt(openSea, 0, 0), MAX_WATER_DEPTH);
});

/** Down at sea, 3 m deep, with nobody flying it: how it lies after each of these times, s. */
function atSea(flight: FlightSpec, velocity: Vec3, pitchDown: number, times: number[]) {
  const sea = fieldWorld({ ...TEST_FIELD, structures: [], water: { cell: 10, reach: 100, rows: Array.from({ length: 20 }, () => [0, 20]) } });
  const m = createFlightModel(flight);
  Object.assign(m.state, { position: [0, 0.6, -60], velocity, orientation: fromAxisAngle([1, 0, 0], pitchDown), onGround: false });
  let wet = 0, lowest = Infinity;
  const at: { height: number; speed: number; up: number }[] = [];
  for (let i = 0; i < 20 * 240 && at.length < times.length; i++) {
    m.step(NEUTRAL, 1 / 240, sea, i / 240);
    if (!m.state.crashed) continue;
    assert.ok(m.state.inWater);
    lowest = Math.min(lowest, m.state.position[1]);
    if (++wet >= times[at.length] * 240) at.push({ height: m.state.position[1], speed: Math.hypot(...m.state.velocity), up: rotate(m.state.orientation, [0, 1, 0])[1] });
  }
  assert.equal(at.length, times.length, 'it came down in the water');
  return { at, lowest };
}

test('an RC airplane landing on water skims, slows down over a second or two and floats the right way up', () => {
  for (const id of ['cadet', 'kestrel']) {
    const { at: [early, later, still], lowest } = atSea(findAircraft(id)!.flight!, [0, -1, 14], -0.05, [0.25, 1, 5]);
    assert.ok(early.speed > 5, `${id} stops dead: ${early.speed} m/s`);
    assert.ok(later.speed < 7 && still.speed < 0.5, `${id} goes on: ${later.speed}, ${still.speed} m/s`);
    assert.ok(lowest > -0.3, `${id} dives: ${lowest} m`);
    assert.ok(still.up > 0.9, `${id} turns over`);
  }
});

test('every aircraft comes up and floats after a dive into the sea', () => {
  for (const { id, scale, flight, floats } of AIRCRAFT) {
    if (!flight) continue;
    const { at: [still] } = atSea(flight, [0, -15, 10], 0.9, [8]);
    assert.ok(still.height > (scale === 'rc' ? -0.15 : -1.5) && still.height < (floats ? 1 : 0.5), `${id} at ${still.height} m`);
    assert.ok(still.speed < 1, `${id} at ${still.speed} m/s`);
  }
});

test('in water shallower than it floats in, an aircraft rests on the bottom', () => {
  // Dry beach for x < 0, water for x >= 0 (1 m cells): 0.15 m deep at its edge.
  const beach = fieldWorld({ ...TEST_FIELD, structures: [], water: { cell: 1, reach: 100, rows: Array.from({ length: 200 }, () => [100, 200]) } });
  const m = createFlightModel(findAircraft('tourer')!.flight!);
  Object.assign(m.state, { position: [0.5, 1.5, 0], velocity: [0, -1, 6], onGround: false });
  for (let i = 0; i < 8 * 240; i++) m.step(NEUTRAL, 1 / 240, beach);
  assert.ok(m.state.crashed && m.state.inWater);
  assert.ok(m.state.position[1] > 0.5, `on its wheels, not ${m.state.position[1]} m`);
  assert.ok(Math.hypot(...m.state.velocity) < 1);
});

test('upside down on the ground is a crash', () => {
  const m = new ComponentAirplane(CADET);
  Object.assign(m.state, { position: [0, 1, 0], orientation: fromAxisAngle([0, 0, 1], Math.PI), onGround: false });
  run(m, {}, 2);
  assert.ok(m.state.crashed);
});

test('Tourer flap travel decreases at speed only in realistic flight', () => {
  const travel = (speed: number, realistic = true, command = 1) => {
    const m = new ComponentAirplane(TOURER);
    m.realistic = realistic;
    m.reset([0, 0, 0], 0, { agl: 50, speed });
    m.step({ ...NEUTRAL, aux: { flaps: command } }, 1 / 240, FLAT_WORLD);
    return m.state.parts!.flapLever;
  };
  assert.equal(travel(35), 1);
  assert.ok(Math.abs(travel(47.5)! - 0.5) < 0.02);
  assert.equal(travel(47.5, true, 0.25), 0.25);
  assert.equal(travel(60), 0);
  assert.equal(travel(60, false), 1);
});

test('realistic trainer taxis under rudder control and coasts until braked', () => {
  const taxi = (brake: number) => {
    const m = new ComponentAirplane(CADET);
    m.realistic = true;
    m.assist = 'trainer';
    run(m, { throttle: 0.3, yaw: 1 }, 3);
    assert.ok(rotate(m.state.orientation, [0, 0, 1])[0] > 0.1);
    run(m, { aux: { brake } }, 1);
    assert.ok(m.state.onGround && !m.state.crashed);
    return Math.hypot(...m.state.velocity);
  };
  assert.ok(taxi(0) > taxi(1) + 1);
});

test('the nose wheel steers with the rudder, both ways', () => {
  for (const sign of [1, -1]) {
    const m = new ComponentAirplane(CADET);
    run(m, { throttle: 0.3, yaw: sign }, 3);
    const heading = rotate(m.state.orientation, [0, 0, 1]);
    assert.ok(m.state.onGround && !m.state.crashed);
    assert.ok(heading[0] * sign > 0.2, `heading ${heading[0]} for yaw ${sign}`);
  }
});

test('hills are solid: flying into one is a crash', () => {
  const world = fieldWorld(TEST_FIELD);
  const x = 4000; // inside the hills, behind the perimeter
  assert.ok(world.heightAt(x, 0) > 20);
  assert.notDeepEqual(world.touchAt([x, 0, 0], touch()).normal, [0, 1, 0]);
  const m = new ComponentAirplane(CADET);
  // 300 m before the hill, nose towards it (+x), slightly down.
  Object.assign(m.state, {
    position: [x - 300, world.heightAt(x, 0) + 5, 0], velocity: [20, 0, 0], onGround: false,
    orientation: fromAxisAngle([0, 1, 0], Math.PI / 2),
  });
  run(m, { throttle: 0.5, pitch: -0.3 }, 20, world);
  assert.ok(m.state.crashed);
});

test('wheel braking slows the airplane down quickly at idle in trainer mode and with down-elevator in acro', () => {
  const coast = new ComponentAirplane(CADET);
  coast.assist = 'acro';
  coast.state.velocity[2] = 8;
  run(coast, {}, 3);

  const trainer = new ComponentAirplane(CADET);
  trainer.assist = 'trainer';
  trainer.state.velocity[2] = 8;
  run(trainer, {}, 3);

  const manual = new ComponentAirplane(CADET);
  manual.assist = 'acro';
  manual.state.velocity[2] = 8;
  run(manual, { pitch: -0.8 }, 3);

  assert.ok(trainer.state.velocity[2] < 2.5, `trainer speed ${trainer.state.velocity[2]}`);
  assert.ok(trainer.state.position[2] < coast.state.position[2] - 4, `trainer ${trainer.state.position[2]} vs coast ${coast.state.position[2]}`);
  assert.ok(manual.state.velocity[2] < 2.5, `manual brake speed ${manual.state.velocity[2]}`);
});

test('the brake control stops the airplane in any level, at any throttle, as hard as it is pulled', () => {
  const rolling = (assist: 'acro' | 'sport', c: Partial<Controls>) => {
    const m = new ComponentAirplane(CADET);
    m.assist = assist;
    m.state.velocity[2] = 8;
    run(m, c, 3);
    return m.state.velocity[2];
  };
  const coast = rolling('acro', {});
  const full = rolling('acro', { aux: { brake: 1 } });
  const half = rolling('sport', { aux: { brake: 0.5 } });
  assert.ok(full < 1, `full brake speed ${full}`);
  assert.ok(half > full + 0.5 && half < coast - 1, `half brake ${half} between full ${full} and coast ${coast}`);
  // With power on, a held brake still slows it more than letting it roll.
  assert.ok(rolling('acro', { throttle: 0.2, aux: { brake: 1 } }) < rolling('acro', { throttle: 0.2 }) - 1);
});

test('automatic brakes at idle: on in easy and trainer unless turned off, and in any level when turned on', () => {
  const rolled = (assist: 'trainer' | 'acro', autoBrake?: boolean) => {
    const m = new ComponentAirplane(CADET);
    m.assist = assist;
    m.autoBrake = autoBrake;
    m.state.velocity[2] = 8;
    run(m, {}, 3);
    return m.state.velocity[2];
  };
  assert.ok(rolled('acro', true) < 2.5, 'turned on in acro');
  assert.ok(rolled('trainer', false) > rolled('trainer') + 2, 'turned off in trainer');
  assert.ok(rolled('acro') > rolled('acro', true) + 2, 'acro coasts by default');
});

test('after a landing the automatic brakes stop it on the runway', () => {
  const braked = landing(0, 0.5);
  braked.autoBrake = true;
  const rolledOut = landing(0, 0.5);
  run(braked, {}, 6);
  run(rolledOut, {}, 6);
  assert.ok(!braked.state.crashed && braked.state.onGround);
  assert.ok(braked.state.position[2] < rolledOut.state.position[2] - 5,
    `braked ${braked.state.position[2]} vs rolled out ${rolledOut.state.position[2]}`);
});

test('a tree trunk between the wingtip and the fuselage is a crash', () => {
  // A 5 m tree: its trunk (0.2 m round) halfway out one of the Cadet's wings, clear of the
  // nose and the tip.
  const at = CADET.wing.span / 4;
  const flyBy = (trees: { x: number; z: number; height: number }[]) => {
    const world = fieldWorld({ ...TEST_FIELD, structures: [], trees: [] }, trees);
    const m = new ComponentAirplane(CADET);
    Object.assign(m.state, { position: [0, 1.2, 0], velocity: [0, 0, 12], onGround: false });
    run(m, { throttle: 0.6 }, 0.8, world);
    return m.state;
  };
  assert.ok(!flyBy([]).crashed, 'nothing in the way');
  assert.ok(flyBy([{ x: -at, z: 6, height: 5 }]).crashed, 'one wing');
  assert.ok(flyBy([{ x: at, z: 6, height: 5 }]).crashed, 'the other wing');
});

test('the parking brake holds the wheels whatever the brake control says', () => {
  const rolling = (c: Partial<Controls>) => {
    const m = new ComponentAirplane(CADET);
    m.assist = 'acro';
    m.state.velocity[2] = 8;
    run(m, c, 3);
    return m.state.velocity[2];
  };
  assert.ok(rolling({ aux: { parkingBrake: 1, brake: 0 } }) < 1);
  assert.ok(rolling({ aux: { parkingBrake: 0 } }) > 4, 'off, it rolls');
});

test('full spoilers give a controlled first second of descent and dissipate energy', () => {
  // Approach speed (m/s), additional drop (m) and specific energy lost (J/kg).
  for (const [spec, speed, targetDrop, targetLoss] of [
    [CADET, 13, 1, 15], [KESTREL, 16, 2.4, 28], [TOURER, 40, 0.9, 32],
  ] as const) {
    const approach = (spoilers: number) => {
      const m = new ComponentAirplane(spec);
      m.assist = 'acro';
      m.reset([0, 0, 0], 0, { agl: 80, speed });
      run(m, { throttle: 0, aux: { spoilers } }, 1);
      const height = m.state.position[1];
      return { height, energy: Math.hypot(...m.state.velocity) ** 2 / 2 + 9.81 * height };
    };
    const clean = approach(0), deployed = approach(1);
    const drop = clean.height - deployed.height;
    const loss = clean.energy - deployed.energy;
    assert.ok(Math.abs(drop - targetDrop) < 0.2, `${speed} m/s: extra drop ${drop} m`);
    assert.ok(Math.abs(loss - targetLoss) < 4, `${speed} m/s: energy loss ${loss} J/kg`);
  }
});

test('spoilers up: the airplane sinks and slows; trim moves while held and stays when let go', () => {
  const flying = (c: Partial<Controls>, seconds = 2) => {
    const m = new ComponentAirplane(CADET);
    m.assist = 'acro';
    Object.assign(m.state, { position: [0, 80, 0], velocity: [0, 0, 16], onGround: false });
    run(m, { throttle: 0.5, ...c }, seconds);
    return m;
  };
  const clean = flying({}), spoiled = flying({ aux: { spoilers: 1 } });
  assert.ok(spoiled.state.position[1] < clean.state.position[1] - 1, `spoiled ${spoiled.state.position[1]} vs clean ${clean.state.position[1]}`);
  const energy = (a: ComponentAirplane) => Math.hypot(...a.state.velocity) ** 2 / 2 + 9.81 * a.state.position[1];
  assert.ok(energy(spoiled) < energy(clean) - 5, `more drag: ${energy(spoiled)} vs ${energy(clean)}`);
  assert.ok(Math.abs(spoiled.state.parts!.spoiler! - Math.PI / 3) < 1e-9, 'the panels stand up 60° on the model');
  assert.equal(clean.state.parts!.spoiler, 0);
  // An airplane's own spoilers: stronger ones sink it more, none at all change nothing.
  const own = (spoilers: AirplaneSpec['spoilers']) => {
    const a = new ComponentAirplane({ ...CADET, spoilers });
    a.assist = 'acro';
    Object.assign(a.state, { position: [0, 80, 0], velocity: [0, 0, 16], onGround: false });
    run(a, { throttle: 0.5, aux: { spoilers: 1 } }, 2);
    return a.state.position[1];
  };
  assert.ok(own({ lift: 0.8, drag: 0.16 }) < spoiled.state.position[1] - 0.5, 'stronger spoilers sink it more');
  assert.ok(Math.abs(own({ lift: 0, drag: 0 }) - clean.state.position[1]) < 0.01, 'spoilers of no strength change nothing');
  const m = flying({ aux: { trim: 1 } }, 1);
  assert.ok(Math.abs(m.trim - 0.25) < 0.01, `a second of trim up: ${m.trim}`);
  assert.equal(m.state.trim, m.trim, 'shown in the state, for the OSD');
  run(m, { aux: { trim: 0 } }, 1);
  assert.ok(Math.abs(m.trim - 0.25) < 0.01, 'centred, it stays');
  run(m, { aux: { trim: 0.05 } }, 1);
  assert.ok(Math.abs(m.trim - 0.25) < 0.01, 'a rocker resting a little off centre moves nothing');
  m.reset([0, 0, 0]);
  assert.equal(m.trim, 0);
});

test('engine stop: the motor or the engine stops, the prop only windmills; switched back, it runs', () => {
  for (const spec of [CADET, TOURER]) {
    const m = new ComponentAirplane(spec);
    m.assist = 'acro';
    run(m, { throttle: 0.6 }, 3);
    const running = m.state.power!.rpm;
    run(m, { throttle: 0.6, aux: { engineStop: 1 } }, 6);
    assert.ok(m.state.power!.rpm < running * 0.2, `${spec === CADET ? 'motor' : 'engine'} stopped: ${m.state.power!.rpm} of ${running}`);
    run(m, { throttle: 0.6, aux: { engineStop: 0 } }, 3);
    assert.ok(m.state.power!.rpm > running * 0.8, 'running again');
  }
});
