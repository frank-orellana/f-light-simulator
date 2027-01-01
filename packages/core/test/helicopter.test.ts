import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  availablePower, Helicopter, hoverPower, rotorLoads, SPOOL_UP, trimRotor, type HeliSpec,
} from '../src/helicopter.ts';
import { PISTON_TRAINER, SPORT_450 } from '../src/helicopters.ts';
import { ASSIST_LEVELS } from '../src/assist.ts';
import { NEUTRAL, type Controls } from '../src/input.ts';
import { FEET, FLAT_WORLD, isaDensity } from '../src/world.ts';

const HZ = 240;
const run = (h: Helicopter, c: Partial<Controls>, seconds: number, each?: () => void) => {
  for (let i = 0; i < seconds * HZ; i++) {
    h.step({ ...NEUTRAL, ...c }, 1 / HZ, FLAT_WORLD);
    each?.();
  }
};
/** In the air at `height`, level, still, the collective at a hover. */
function flying(spec: HeliSpec, assist: Helicopter['assist'], height = 30) {
  const h = new Helicopter(spec);
  h.assist = assist;
  Object.assign(h.state, { position: [0, height, 0], onGround: false });
  return h;
}
/** Holds it level, not turning, at this horizontal velocity: a rig for the rotor alone. */
const rig = (h: Helicopter, vx: number, vz: number) => () => {
  const s = h.state;
  s.orientation = [0, 0, 0, 1];
  s.rates = [0, 0, 0];
  s.velocity[0] = vx; s.velocity[2] = vz;
};
const HP = 745.7;
const W = PISTON_TRAINER.mass;

test('both helicopters load, park on their skids and start at their governed rotor speed', () => {
  for (const spec of [PISTON_TRAINER, SPORT_450]) {
    const h = new Helicopter(spec);
    h.reset([0, 0, 0]);
    run(h, {}, 3);
    const s = h.state;
    assert.ok(s.onGround && !s.crashed);
    assert.ok(Math.abs(s.position[1] - spec.skids.height) < 0.05 * spec.skids.height + 0.01, `height ${s.position[1]}`);
    assert.ok(Math.abs(s.rotor!.rpm - spec.governed) < 0.02, `rpm ${s.rotor!.rpm}`);
    assert.ok(Math.hypot(s.velocity[0], s.velocity[2]) < 0.05 && Math.abs(s.rates[1]) < 0.05, 'stays put');
    assert.ok(!s.rotor!.lowRpm);
  }
});

test('held still, the drawn disc leans with the cyclic and nothing else changes: the flight after is the same', () => {
  for (const spec of [PISTON_TRAINER, SPORT_450]) for (const assist of ASSIST_LEVELS) {
    const plain = flying(spec, assist), posed = flying(spec, assist);
    const stick = { throttle: 0.5, pitch: 0.2, roll: -0.1 };
    const flown = ({ state: { parts, ...rest } }: Helicopter) => structuredClone(rest);
    for (const h of [plain, posed]) run(h, stick, 0.5);
    const before = flown(posed);
    for (let i = 0; i < HZ; i++) posed.pose({ ...NEUTRAL, pitch: -1, roll: 1 }, 1 / HZ);
    assert.ok(Math.abs(posed.state.parts!.discPitch! - spec.rotor.cyclic) < 1e-3 && Math.abs(posed.state.parts!.discRoll! - spec.rotor.cyclic) < 1e-3);
    assert.deepEqual(flown(posed), before, 'only the drawing moved');
    for (const h of [plain, posed]) run(h, stick, 1);
    assert.ok(!posed.state.crashed);
    assert.deepEqual(flown(posed), flown(plain));
    assert.deepEqual(posed.state.parts, plain.state.parts, 'and the drawn disc is back on its own');
    posed.pose({ ...NEUTRAL, pitch: 1 }, 0.1);
    posed.reset([0, 0, 0]);
    run(posed, {}, 1 / HZ);
    assert.ok(Math.abs(posed.state.parts!.discPitch!) < 0.01, 'a reset forgets it');
  }
});

test('piston trainer: hover at max gross at sea level takes less power than it has', () => {
  const need = hoverPower(PISTON_TRAINER, W, isaDensity(0)).power;
  assert.ok(need < availablePower(PISTON_TRAINER, isaDensity(0)), `${need / HP} hp`);
});

test('piston trainer: its hover ceilings at max gross, out of ground effect 5000 ft, in it 9400 ft', () => {
  const at = (ft: number) => isaDensity(ft * FEET);
  const oge5000 = hoverPower(PISTON_TRAINER, W, at(5000)).power;
  assert.ok(Math.abs(oge5000 / availablePower(PISTON_TRAINER, at(5000)) - 1) < 0.03, `${oge5000 / HP} hp`);
  // At 9400 ft density altitude: no hover out of ground effect; at a 2 ft skid height, about.
  const oge = hoverPower(PISTON_TRAINER, W, at(9400)).power, ige = hoverPower(PISTON_TRAINER, W, at(9400), 2 * FEET).power;
  const has = availablePower(PISTON_TRAINER, at(9400));
  assert.ok(oge > 1.1 * has, `OGE ${oge / HP} hp, has ${has / HP}`);
  assert.ok(Math.abs(ige / has - 1) < 0.05, `IGE ${ige / HP} hp, has ${has / HP}`);
});

test('translational lift: the same thrust takes less power with the air crossing the disc', () => {
  const { rotor } = PISTON_TRAINER;
  const omega = rotor.rpm * 2 * Math.PI / 60 * 1.04;
  const hover = trimRotor(rotor, omega, W * 9.81, 0, 0, 1.225);
  const moving = trimRotor(rotor, omega, W * 9.81, 0, 10, 1.225);
  assert.ok(moving.power < 0.85 * hover.power, `${moving.power / HP} hp against ${hover.power / HP}`);
});

test('450: the hover takes about a quarter of what the pack can give', () => {
  const need = hoverPower(SPORT_450, SPORT_450.mass, 1.225).power, has = availablePower(SPORT_450, 1.225);
  assert.ok(need > 60 && need < 250 && has > 2.5 * need, `${need} W of ${has} W`);
});

test('piston trainer in trainer mode: lifts off, holds a hover, and holds its heading', () => {
  const h = new Helicopter(PISTON_TRAINER);
  h.assist = 'trainer';
  h.reset([0, 0, 0]);
  run(h, { throttle: h.hoverLever + 0.08 }, 4);
  run(h, { throttle: h.hoverLever }, 6);
  const s = h.state;
  assert.ok(!s.crashed && !s.onGround, 'flying');
  assert.ok(s.position[1] > 2, `height ${s.position[1]}`);
  assert.ok(Math.abs(s.velocity[1]) < 1, `climb ${s.velocity[1]}`);
  assert.ok(Math.abs(s.rates[1]) < 0.05, `yaw ${s.rates[1]}`);
  assert.ok(Math.abs(s.rotor!.rpm - 1.04) < 0.02, `rpm ${s.rotor!.rpm}`);
});

test('easy mode holds the height with the collective centred', () => {
  for (const spec of [PISTON_TRAINER, SPORT_450]) {
    const h = flying(spec, 'easy', 20);
    run(h, { throttle: 0.5 }, 8);
    const s = h.state;
    assert.ok(!s.crashed && Math.abs(s.position[1] - 20) < 2 && Math.abs(s.velocity[1]) < 0.3, `${s.position[1]} ${s.velocity[1]}`);
    assert.ok(Math.hypot(s.velocity[0], s.velocity[2]) < 1, 'stays over the spot');
  }
});

test('the main rotor torque yaws a counterclockwise-rotor helicopter right when the pedals are left alone', () => {
  const h = flying(PISTON_TRAINER, 'acro');
  // Centred pedals give less tail thrust than a hover needs.
  run(h, { throttle: h.hoverLever }, 1);
  assert.ok(h.state.rates[1] > 0.05, `yaw rate ${h.state.rates[1]}`);
});

test('autorotation: throttle to idle at 65 kt, collective down, the rotor stays within its power-off limits', () => {
  const h = flying(PISTON_TRAINER, 'acro', 1500);
  const speed = 65 * 0.5144;
  h.state.velocity[2] = speed;
  const hold = rig(h, 0, speed);
  run(h, { throttle: 0, aux: { throttleHold: 1 } }, 20, hold);
  const r = h.state.rotor!;
  assert.ok(r.rpm > 0.9 && r.rpm < 1.1, `rpm ${r.rpm}`);
  assert.ok(r.engine < r.rpm - 0.1, 'the clutch lets the rotor overrun the engine');
  const sink = -h.state.velocity[1];
  assert.ok(sink > 4 && sink < 12, `descending ${sink} m/s`);
});

test('engine off in a hover: the rotor slows and the low-rpm horn sounds within a second or two', () => {
  const h = flying(PISTON_TRAINER, 'acro');
  const hold = rig(h, 0, 0);
  run(h, { throttle: h.hoverLever }, 1, hold);
  assert.ok(!h.state.rotor!.lowRpm);
  let when = Infinity, t = 0;
  run(h, { throttle: h.hoverLever, aux: { throttleHold: 1 } }, 3, () => {
    hold();
    t += 1 / HZ;
    if (h.state.rotor!.lowRpm && t < when) when = t;
  });
  assert.ok(when < 2, `horn after ${when} s`);
});

test('450: the governor holds the headspeed through a collective punch', () => {
  const h = flying(SPORT_450, 'sport');
  run(h, { throttle: h.hoverLever }, 1);
  let low = Infinity;
  run(h, { throttle: 0.95 }, 1.5, () => { low = Math.min(low, h.state.rotor!.rpm); });
  assert.ok(low > 0.95, `headspeed fell to ${low}`);
  assert.ok(h.state.rotor!.governor);
  assert.ok(h.state.velocity[1] > 3, `climbing ${h.state.velocity[1]}`);
});

test('vortex ring: a slow vertical descent with power on warns, a fast forward one does not', () => {
  const h = flying(PISTON_TRAINER, 'acro', 1000);
  const hold = rig(h, 0, 0);
  // About the hover's own downwash (~ 7.5 m/s): descending at 4 m/s, at the hover collective.
  run(h, { throttle: h.hoverLever }, 2, () => { hold(); h.state.velocity[1] = -4; });
  assert.ok(h.state.rotor!.vortexRing, 'warns');
  const fast = flying(PISTON_TRAINER, 'acro', 1000);
  run(fast, { throttle: fast.hoverLever }, 2, () => { rig(fast, 0, 25)(); fast.state.velocity[1] = -4; });
  assert.ok(!fast.state.rotor!.vortexRing, 'not in forward flight');
});

test('the 450 in sport: a snapped roll stick reaches its 250°/s without overshooting it', () => {
  const h = flying(SPORT_450, 'sport', 100);
  run(h, { throttle: 0.5 }, 1);
  let most = 0;
  run(h, { throttle: 0.5, roll: 1 }, 1, () => { most = Math.max(most, Math.abs(h.state.rates[2])); });
  const deg = (r: number) => r * 180 / Math.PI;
  assert.ok(deg(most) < 270, `at most ${deg(most).toFixed(0)}°/s`);
  assert.ok(Math.abs(deg(Math.abs(h.state.rates[2])) - 250) < 15, `${deg(h.state.rates[2]).toFixed(0)}°/s after a second`);
});

test('piston trainer in acro, governor off: the twist grip rolled off drops the rotor speed, rolled on raises it', () => {
  const rpmAfter = (grip: number) => {
    const h = flying(PISTON_TRAINER, 'acro');
    const hold = rig(h, 0, 0);
    run(h, { throttle: h.hoverLever }, 1, hold);
    run(h, { throttle: h.hoverLever, aux: { twistGrip: grip } }, 1, hold); // rolls half its range
    run(h, { throttle: h.hoverLever }, 3, hold); // let go: the grip stays where it was put
    return h.state.rotor!.rpm;
  };
  const off = rpmAfter(-1), still = rpmAfter(0), on = rpmAfter(1);
  assert.ok(off < still - 0.02, `off ${off}, still ${still}`);
  assert.ok(on > still + 0.01, `on ${on}, still ${still}`);
});

test('the collective lever in the moving parts: down on the ground, raised in a climb', () => {
  const h = new Helicopter(PISTON_TRAINER);
  h.assist = 'acro';
  assert.equal(h.state.parts!.collective, 0);
  run(h, { throttle: 0 }, 0.5);
  assert.ok(h.state.parts!.collective! < 0.05, `down: ${h.state.parts!.collective}`);
  const up = flying(PISTON_TRAINER, 'acro');
  run(up, { throttle: 0.8 }, 0.5);
  const lever = up.state.parts!.collective!;
  assert.ok(lever > 0.5 && lever <= 1, `raised: ${lever}`);
});

test('manifold pressure: the air outside stopped, less at idle, all of it wide open, less up high', async () => {
  const { manifoldPressure } = await import('../src/helicopter.ts');
  assert.ok(Math.abs(manifoldPressure(1.225, 0, false) - 29.92) < 0.01);
  assert.ok(manifoldPressure(1.225, 0) < 13);
  assert.ok(Math.abs(manifoldPressure(1.225, 1) - 29.92) < 0.01);
  assert.ok(manifoldPressure(1.0, 1) < 25);
});

test('a piston helicopter shows its manifold pressure, an electric one none', () => {
  const piston = new Helicopter(PISTON_TRAINER);
  piston.reset([0, 0, 0]);
  for (let i = 0; i < 50; i++) piston.step({ ...NEUTRAL, throttle: 0.5 }, 0.01, FLAT_WORLD);
  const map = piston.state.rotor!.manifold!;
  assert.ok(map > 10 && map < 30, String(map));
  const electric = new Helicopter(SPORT_450);
  electric.reset([0, 0, 0]);
  electric.step(NEUTRAL, 0.01, FLAT_WORLD);
  assert.equal(electric.state.rotor!.manifold, undefined);
});

test('piston helicopter stays finite at low rotor RPM, high forward speed, and thin air', () => {
  const thinWorld = { ...FLAT_WORLD, air: () => ({ density: 0.01, wind: [0, 0, 0] as [number, number, number] }) };
  const heli = new Helicopter(PISTON_TRAINER);
  heli.reset([0, 0, 0], 0, { agl: 200, speed: 60 });
  for (let i = 0; i < 480; i++) {
    heli.step({ ...NEUTRAL, throttle: 1, aux: { throttleHold: 1 } }, 1 / 240, thinWorld);
  }
  const s = heli.state;
  for (const v of [...s.position, ...s.velocity, ...s.orientation, ...s.rates, s.parts!.discPitch!, s.parts!.discRoll!]) {
    assert.ok(Number.isFinite(v), `non-finite value ${v}`);
  }
});

test('a rotor slowed or stopped in fast air drags as flat plates at most, by the square of the speed', () => {
  for (const spec of [PISTON_TRAINER, SPORT_450]) {
    const { rotor: b } = spec, blades = b.blades * b.chord * b.radius; // m²
    for (const share of [0, 0.02, 0.1, 0.3]) for (const air of [5, 20, 40, 80]) for (const pitch of [-0.2, 0, 0.2]) {
      const { torque } = rotorLoads(b, share * b.rpm * 2 * Math.PI / 60, pitch, 0, air, 0, 1.225, { thrust: 0, torque: 0, loading: 0, stalled: 0 });
      const speed = Math.hypot(air, share * b.rpm * 2 * Math.PI / 60 * b.radius, 1);
      const plates = 0.5 * 1.225 * speed * speed * 1.3 * blades * b.radius; // all of them at the tip, square to the air
      assert.ok(Math.abs(torque) < 2 * plates, `${b.rpm} rpm rotor at ${share * 100} %, ${air} m/s: ${torque} N·m`);
    }
  }
});

test('reset clears stale rotor loads so first step matches a fresh helicopter', () => {
  const fresh = new Helicopter(PISTON_TRAINER);
  fresh.reset([0, 0, 0]);
  fresh.step(NEUTRAL, 1 / 240, FLAT_WORLD);

  const reused = new Helicopter(PISTON_TRAINER);
  reused.reset([0, 0, 0]);
  for (let i = 0; i < 240; i++) reused.step({ ...NEUTRAL, throttle: 1 }, 1 / 240, FLAT_WORLD);
  reused.reset([0, 0, 0]);
  reused.step(NEUTRAL, 1 / 240, FLAT_WORLD);

  assert.equal(reused.state.rotor!.rpm, fresh.state.rotor!.rpm);
  assert.equal(reused.state.parts!.collective, fresh.state.parts!.collective);
});

test('a cold start: the rotor spools up from standing to its governed rpm over a few seconds, too slow to lift before', () => {
  for (const [name, spec, time] of [['450', SPORT_450, SPOOL_UP.rc], ['piston', PISTON_TRAINER, SPOOL_UP.full]] as const) {
    const h = new Helicopter(spec);
    h.reset([0, 0, 0]);
    assert.equal(h.state.rotor!.rpm, spec.governed, 'a relaxed start is spun up');
    h.startCold();
    assert.equal(h.state.rotor!.rpm, 0);
    // The collective where it hovers once spun up: it stays down until the rpm is nearly there.
    const lever = h.hoverLever;
    let last = 0, lifted = Infinity;
    for (let t = 1; t <= time + 4; t++) {
      run(h, { throttle: lever }, 1);
      const rpm = h.state.rotor!.rpm / spec.governed;
      if (t === 1) assert.ok(rpm > 0.02 && rpm < 0.3, `${name} after a second: ${rpm}`);
      if (t < time) assert.ok(rpm > last, `${name} rising at ${t} s: ${rpm} after ${last}`);
      if (!h.state.onGround) lifted = Math.min(lifted, t);
      if (rpm < 0.8) assert.ok(h.state.onGround, `${name} lifted at ${rpm} of its rpm`);
      last = rpm;
    }
    assert.ok(Math.abs(last - 1) < 0.03, `${name} governed: ${last}`);
    assert.ok(lifted > 0.6 * time && lifted < Infinity, `${name} lifts once spun up, at ${lifted} s`);
    assert.ok(!h.state.crashed);
  }
});

test('a cold start waits for the throttle hold; in the air there is none', () => {
  const h = new Helicopter(SPORT_450);
  h.reset([0, 0, 0]);
  h.startCold();
  run(h, { aux: { throttleHold: 1 } }, 3);
  assert.ok(h.state.rotor!.rpm < 0.05, `held: ${h.state.rotor!.rpm}`);
  run(h, { aux: { throttleHold: 0 } }, SPOOL_UP.rc + 3);
  assert.ok(Math.abs(h.state.rotor!.rpm / SPORT_450.governed - 1) < 0.03, `${h.state.rotor!.rpm}`);
  const up = flying(SPORT_450, 'trainer');
  up.startCold();
  assert.equal(up.state.rotor!.rpm, SPORT_450.governed);
});

test('with assists the full-size rotor never sinks to its warning, however high the collective', () => {
  for (const assist of ['easy', 'trainer', 'sport'] as const) for (const throttle of [0.65, 0.8, 1]) {
    const h = new Helicopter(PISTON_TRAINER);
    h.assist = assist;
    h.reset([0, 0, 0]);
    let least = Infinity;
    run(h, { throttle }, 40, () => { least = Math.min(least, h.state.rotor!.rpm); });
    assert.ok(least > PISTON_TRAINER.warn.low + 0.03, `${assist}, collective ${throttle}: ${least}`);
    assert.ok(h.state.position[1] > 30, `and it climbs: ${h.state.position[1]} m`);
  }
});
