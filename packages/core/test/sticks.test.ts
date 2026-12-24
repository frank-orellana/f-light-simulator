import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  auxOf, auxSteps, bindingInputs, centredHere, controlsByChannel, copyMapping, followBinding, detectAux, detectBinding, inputRef, DIGITAL_RAMP, DIGITAL_START, DigitalSticks, flownControls, fromStick, InputArbiter, invertBinding, isCentred, mirrorHalf, NEUTRAL, readCentred, readControls, readThrottle, hatStepBinding, isNudgePair, LeverNudge, NUDGE_RATE, powerMiddle, remapMode, withMiddle, resetSteps, setStep, sticksFor, STICK_MODES,
  toStick, type Binding, type ControlName, type Controls, type Mapping, type SwitchSteps,
} from '../src/input.ts';
import { asFlown, controllerFromText, mappingInMode, migrateProfile, powerSpringsBack, withDeadZones } from '../src/profile.ts';
import { KeptPower, STICK_POWER_RATE } from '../src/power.ts';

test('every mode puts each control on exactly one stick', () => {
  for (const mode of STICK_MODES) {
    const names = sticksFor(mode).flatMap((s) => [s.x, s.y]).sort();
    assert.deepEqual(names, ['pitch', 'roll', 'throttle', 'yaw'], `mode ${mode}`);
  }
  assert.deepEqual(sticksFor(2), [{ x: 'yaw', y: 'throttle' }, { x: 'roll', y: 'pitch' }]);
  assert.deepEqual(sticksFor(1)[1], { x: 'roll', y: 'throttle' });
});

test('stick positions and controls convert both ways', () => {
  const [left, right] = sticksFor(2);
  assert.deepEqual(fromStick(left, 0.5, -1), { yaw: 0.5, throttle: 0 }); // throttle at the bottom
  assert.deepEqual(fromStick(right, 0, -1), { roll: 0, pitch: 1 }); // pulled back: nose up
  const c: Controls = { ...NEUTRAL, roll: -0.5, pitch: 0.25, yaw: 1, throttle: 0.75 };
  for (const mode of STICK_MODES) {
    const back = Object.assign({}, ...sticksFor(mode).map((s) => {
      const { x, y } = toStick(s, c);
      return fromStick(s, x, y);
    }));
    assert.deepEqual(back, { roll: -0.5, pitch: 0.25, yaw: 1, throttle: 0.75 }, `mode ${mode}`);
  }
});

test('stick modes are kept, and default to mode 2', () => {
  assert.equal(migrateProfile({ version: 2, stickMode: 3 }).stickMode, 3);
  assert.equal(migrateProfile({ version: 2, touchStickMode: 1 }).stickMode, 1); // earlier name
  assert.equal(migrateProfile({ version: 2, stickMode: 7 }).stickMode, 2);
  assert.equal(migrateProfile({ version: 2 }).stickMode, 2);
  const p = migrateProfile({ version: 2, controllers: { a: { type: 'gamepad', mode: 3 }, b: { type: 'radio', mode: 9 } } });
  assert.equal(p.controllers.a.mode, 3);
  assert.equal('mode' in p.controllers.b, false);
});

// A Mode 2 radio: left stick = rudder (ch 3) and throttle (ch 2), right = aileron (ch 0)
// and elevator (ch 1). Axes run -1..1; the throttle rests at the bottom.
const centred = (channel: number) => ({ channel, rest: 0, min: -1, max: 1, sign: 1 as const });
const mode2 = {
  roll: centred(0), pitch: { ...centred(1), sign: -1 as const }, yaw: centred(3),
  throttle: { channel: 2, rest: -1, min: -1, max: 1, sign: 1 as const },
  flightMode: centred(5),
};

test('changing mode keeps each physical stick where it is', () => {
  const mode1 = remapMode(mode2, 2, 1);
  // Mode 1 left stick: rudder (x) and elevator (y), on the channels of the left stick.
  assert.equal(mode1.yaw!.channel, 3);
  assert.equal(mode1.pitch!.channel, 2);
  assert.equal(mode1.throttle!.channel, 1);
  assert.equal(mode1.roll!.channel, 0);
  assert.deepEqual(mode1.flightMode, mode2.flightMode);
  // Left stick pushed up (channel 2 high): was more throttle, is now nose down.
  const up = [0, 0, 1, 0];
  assert.equal(readControls(up, mode2).throttle, 1);
  assert.equal(readControls(up, mode1).pitch, -1);
  // Right stick pushed up (channel 1 high: nose down in mode 2, as sign is -1): now full throttle.
  assert.equal(readControls([0, 1, 0, 0], mode2).pitch, -1);
  assert.equal(readControls([0, 1, 0, 0], mode1).throttle, 1);
  assert.equal(readControls([0, 0, 0, 0], mode1).pitch, 0); // elevator rests in the middle
});

test('changing mode and back gives the same bindings', () => {
  for (const to of STICK_MODES) {
    assert.deepEqual(remapMode(remapMode(mode2, 2, to), to, 2), mode2, `via mode ${to}`);
  }
});

test('assigning a switch takes the channel that travelled furthest, skipping the sticks', () => {
  const rest = [0, 0, -1, 0];
  const ranges = [{ min: -1, max: 1 }, { min: 0, max: 0.1 }, { min: -1, max: 1 }, { min: -0.5, max: 0.5 }];
  assert.equal(detectAux(rest, ranges, [0])?.channel, 2);
  assert.equal(detectAux(rest, ranges, [0, 2])?.channel, 3);
  assert.equal(detectAux(rest, [{ min: 0, max: 0.2 }], []), null);
});

test('aux bindings can be kept apart from the sticks', () => {
  const b = { channel: 5, rest: 0, min: -1, max: 1, sign: 1 as const };
  assert.deepEqual(auxOf({ roll: b, flightMode: b }), { flightMode: b });
  assert.deepEqual(auxOf(null), {});
});

test('a mapping copy is plain data, also when its bindings are proxies', () => {
  const proxied = { ...mode2, flightMode: new Proxy(mode2.flightMode, {}) };
  assert.throws(() => structuredClone(proxied));
  const copy = copyMapping(proxied);
  assert.deepEqual(structuredClone(copy), mode2);
  assert.notEqual(copy.roll, mode2.roll); // not shared with the original
});

test("a controller is flown in the pilot's mode, whatever mode it was calibrated in", () => {
  const radio = { type: 'radio' as const, mapping: mode2 }; // no mode saved: Mode 2
  assert.deepEqual(mappingInMode(radio, 2), mode2);
  assert.deepEqual(mappingInMode(radio, 1), remapMode(mode2, 2, 1));
  assert.deepEqual(mappingInMode({ ...radio, mode: 1 }, 1), mode2);
  assert.equal(mappingInMode({ type: 'radio' }, 1), undefined);
});

test('a centred control split over two one-way inputs (buttons, pedals) reads their difference', () => {
  // Right on button 9 (rests at 0, pressed 1), left on a pedal at 10 resting at 1, pressed -1.
  const right: Binding = { channel: 9, rest: 0, min: 0, max: 1, sign: 1 };
  const left: Binding = { channel: 10, rest: 1, min: -1, max: 1, sign: -1 };
  const yaw: Binding = { ...right, opposite: left };
  const raw = (button: number, pedal: number) => { const r = new Array(11).fill(0); r[9] = button; r[10] = pedal; return r; };
  assert.equal(readCentred(raw(0, 1), yaw), 0);
  assert.equal(readCentred(raw(1, 1), yaw), 1);
  assert.equal(readCentred(raw(0, -1), yaw), -1);
  assert.equal(readCentred(raw(0, 0), yaw), -0.5);
  assert.equal(readCentred(raw(1, -1), yaw), 0); // both: they cancel
  const flipped = invertBinding(yaw);
  assert.equal(readCentred(raw(1, 1), flipped), -1);
  assert.equal(readCentred(raw(0, -1), flipped), 1);
  // Saved and read back.
  const mapping = { roll: right, pitch: right, throttle: right, yaw };
  const back = controllerFromText(JSON.stringify({ type: 'gamepad', mapping }));
  assert.deepEqual(back?.mapping?.yaw, yaw);
  assert.equal(controllerFromText(JSON.stringify({ type: 'gamepad', mapping: { ...mapping, yaw: { ...right, opposite: { channel: 'x' } } } })), undefined);
});

test('a d-pad reported as one hat axis gives whole centred controls, one per axis', () => {
  // As a steering wheel's d-pad reads in Chrome: let go 9/7, right -3/7, left 5/7, down 1/7.
  const LET_GO = 9 / 7, RIGHT = -3 / 7, LEFT = 5 / 7, DOWN = 1 / 7, UP_RIGHT = -5 / 7;
  const at = (v: number) => [0, 0, v];
  const rest = at(LET_GO);
  const ranges = [{ min: 0, max: 0 }, { min: 0, max: 0 }, { min: -1, max: LET_GO }];
  // Rudder: held right, it becomes the hat's x axis, right positive.
  const yaw = detectBinding(rest, at(RIGHT), ranges, [])!;
  assert.deepEqual({ channel: yaw.channel, hat: yaw.hat, sign: yaw.sign }, { channel: 2, hat: 'x', sign: 1 });
  assert.equal(readCentred(at(RIGHT), yaw), 1);
  assert.equal(readCentred(at(LEFT), yaw), -1);
  assert.equal(readCentred(at(LET_GO), yaw), 0);
  assert.equal(readCentred(at(UP_RIGHT), yaw), 1); // diagonals count
  assert.ok(isCentred(yaw));
  // Elevator back (toward you) on the same d-pad's y axis, while its x axis is taken.
  assert.equal(detectBinding(rest, at(RIGHT), ranges, [], ['2x']), null);
  const pitch = detectBinding(rest, at(DOWN), ranges, [], ['2x'])!;
  assert.deepEqual({ hat: pitch.hat, sign: pitch.sign }, { hat: 'y', sign: -1 });
  assert.equal(readCentred(at(DOWN), pitch), 1);
  assert.equal(readCentred(at(RIGHT), pitch), 0);
  assert.equal(detectBinding(rest, at(UP_RIGHT), ranges, []), null); // a diagonal: which axis?
  // The G920 reads 1.0 for up, the browser's up-left: with x taken, it is the y axis, up.
  const up = detectBinding(rest, at(1), ranges, [], ['2x'])!;
  assert.deepEqual({ hat: up.hat, sign: up.sign }, { hat: 'y', sign: 1 });
  const back = controllerFromText(JSON.stringify({ type: 'gamepad', mapping: { roll: yaw, pitch, yaw, throttle: yaw } }));
  assert.equal(back?.mapping?.pitch?.hat, 'y');
});

test('a switch on a button that steps moves on each press; without stepping it holds only while pressed', () => {
  const axis: Binding = { channel: 0, rest: 0, min: -1, max: 1, sign: 1 };
  const y: Binding = { channel: 1, rest: 0, min: 0, max: 1, sign: 1 };
  const m = { roll: axis, pitch: axis, yaw: axis, throttle: axis, flightMode: { ...y, step: true } };
  const steps: SwitchSteps = {};
  const mode = (pressed: number) => readControls([0, pressed], m, steps).aux!.flightMode;
  assert.equal(mode(0), 0);
  assert.equal(mode(1), 1); // pressed: the next position
  assert.equal(mode(1), 1); // held: stays
  assert.equal(mode(0), 1); // let go: stays
  assert.equal(mode(1), 2);
  assert.equal(mode(0), 2);
  assert.equal(mode(1), 0); // and round
  assert.equal(readControls([0, 1], { ...m, flightMode: y }, steps).aux!.flightMode, 2); // held, not stepping
  assert.equal(readControls([0, 0], { ...m, flightMode: y }, steps).aux!.flightMode, 0);
  // With Easy in the rotation: Easy (-1), then trainer, sport, acro, and round.
  const easy: SwitchSteps = {};
  const withEasy = (pressed: number) => readControls([0, pressed], { ...m, flightMode: { ...y, step: true, easy: true } }, easy).aux!.flightMode;
  assert.deepEqual([0, 1, 0, 1, 0, 1, 0, 1].map(withEasy), [-1, 0, 0, 1, 1, 2, 2, -1]);
});

test('the view goes round: a step for each press of a button, or each move of a switch either way', () => {
  const button: Binding = { channel: 0, rest: 0, min: 0, max: 1, sign: 1 };
  const lever: Binding = { channel: 0, rest: -1, min: -1, max: 1, sign: 1 };
  /** The place shown in the setup and the steps the game takes, for the input's readings in turn. */
  const go = (view: Binding, readings: number[]) => {
    const shown: SwitchSteps = {}, flown: SwitchSteps = {};
    return {
      shown: readings.map((v) => readControls([v], { view }, shown).aux!.view),
      steps: readings.map((v) => flownControls([v], { view }, flown).aux!.view),
    };
  };
  assert.deepEqual(go(button, [0, 1, 1, 0, 1, 0, 1]), { shown: [0, 1, 1, 1, 2, 2, 0], steps: [0, 1, 0, 0, 1, 0, 1] });
  assert.deepEqual(go(button, [1, 0, 1]).steps, [0, 0, 1], 'held when first read: not a press');
  // Three positions: down, middle, up and back again, a view each.
  assert.deepEqual(go(lever, [-1, 0, 0, 1, 0, -1]), { shown: [0, 1, 1, 2, 0, 1], steps: [0, 1, 0, 1, 1, 1] });
  assert.deepEqual(go(lever, [1, -1, 1]).steps, [0, 1, 1], 'a two-position switch, wherever it starts');
  assert.deepEqual(go({ channel: 0, rest: 9 / 7, min: -1, max: 9 / 7, sign: 1 }, [9 / 7, -1, 9 / 7, 1 / 7]).steps, [0, 1, 0, 1], 'a hat');
  // A reset is no step, also with the switch away from where it started.
  const steps: SwitchSteps = {};
  for (const v of [-1, 0]) flownControls([v], { view: lever }, steps);
  resetSteps(steps);
  assert.equal(flownControls([0], { view: lever }, steps).aux!.view, 0);
});

test('a switch on a button says nothing in flight until it is pressed, and again after a reset', () => {
  const b = (channel: number): Binding => ({ channel, rest: 0, min: 0, max: 1, sign: 1, step: true });
  const m: Mapping = { arm: b(0), turtle: b(1), flaps: b(2), flightMode: b(3), governor: { ...b(4), step: undefined }, parkingBrake: b(5) };
  const steps: SwitchSteps = {};
  const fly = (...down: number[]) => flownControls([0, 1, 2, 3, 4, 5].map((c) => (down.includes(c) ? 1 : 0)), m, steps).aux;
  // Off would keep a drone from arming and turning itself over. A held switch is where it is, and so says it.
  assert.deepEqual(fly(), { flaps: 0, flightMode: 0, governor: 0 });
  assert.equal(fly(0)?.arm, 1);
  assert.equal(fly()?.arm, 1);
  assert.equal(fly(0)?.arm, 0); // off, and said
  fly(2);
  fly(3);
  assert.deepEqual(fly(), { arm: 0, flaps: 1 / 3, flightMode: 1, governor: 0 });
  resetSteps(steps);
  assert.deepEqual(fly(), { flaps: 0, flightMode: 1, governor: 0 });
  // A cold start puts the parking brake on: the button's first press lets it go.
  setStep(steps, m, 'parkingBrake', 1);
  assert.equal(fly()?.parkingBrake, 1);
  assert.equal(fly(5)?.parkingBrake, 0);
});

test('keys and d-pads: part of the throw at a press, full after holding, centre at once on release', () => {
  const ramp = new DigitalSticks();
  assert.equal(ramp.read('roll', 1, 1 / 60), DIGITAL_START.roll);
  assert.equal(ramp.read('yaw', -1, 1 / 60), -DIGITAL_START.yaw);
  const half = ramp.read('roll', 1, DIGITAL_RAMP / 2);
  assert.ok(Math.abs(half - (DIGITAL_START.roll + 1) / 2) < 1e-9);
  assert.equal(ramp.read('roll', 1, DIGITAL_RAMP), 1); // held long enough: full, no further
  assert.equal(ramp.read('roll', 0, 1 / 60), 0);
  assert.equal(ramp.read('roll', -1, 1 / 60), -DIGITAL_START.roll); // starts over the other way
  assert.equal(ramp.read('roll', 1, 1 / 60), DIGITAL_START.roll); // reversing too
  ramp.read('pitch', 1, 1 / 60);
  assert.equal(ramp.read('pitch', 1, DIGITAL_RAMP * 2), DIGITAL_START.pitch); // pitch stays steady
});

test('a d-pad reads full throw before the ramp', () => {
  const pad = (hat: 'x' | 'y'): Binding => ({ channel: 0, rest: 9 / 7, min: -1, max: 1, sign: 1, hat });
  const thr: Binding = { channel: 1, rest: 0, min: 0, max: 1, sign: 1 };
  const right = -3 / 7;
  const c = readControls([right, 0], { roll: pad('x'), pitch: pad('y'), yaw: pad('x'), throttle: thr });
  assert.equal(c.roll, 1);
  assert.equal(c.yaw, 1);
  assert.equal(c.pitch, 0);
});

test('a dead zone reads as centre and the rest of the travel still reaches full', () => {
  const b: Binding = { channel: 0, rest: 0, min: -1, max: 1, sign: 1, dead: 0.1 };
  assert.equal(readCentred([0.05], b), 0);
  assert.equal(readCentred([-0.1], b), 0);
  assert.ok(Math.abs(readCentred([0.55], b) - 0.5) < 1e-9);
  assert.equal(readCentred([1], b), 1);
  assert.equal(readCentred([-1], b), -1);
  // A split pair keeps its dead zone when inverted.
  const pair: Binding = { ...b, channel: 4, rest: 0, min: 0, max: 1, opposite: { channel: 5, rest: 0, min: 0, max: 1, sign: 1 } };
  assert.equal(invertBinding(pair).dead, 0.1);
  assert.equal(copyMapping({ roll: b, pitch: b, yaw: b, throttle: b }).roll!.dead, 0.1);
});

test('inputs are named as the player counts them: axes, then buttons, from 1', () => {
  assert.deepEqual(inputRef(2, 6), { kind: 'axis', n: 3 });
  assert.deepEqual(inputRef(6, 6), { kind: 'button', n: 1 });
  const pair: Binding = { channel: 10, rest: 0, min: 0, max: 1, sign: 1, opposite: { channel: 11, rest: 0, min: 0, max: 1, sign: 1 } };
  assert.deepEqual(bindingInputs(pair, 6), { inputs: [{ kind: 'button', n: 5 }, { kind: 'button', n: 6 }] });
  const hat: Binding = { channel: 9, rest: 9 / 7, min: -1, max: 1, sign: 1, hat: 'x' };
  assert.deepEqual(bindingInputs(hat, 10), { inputs: [{ kind: 'axis', n: 10 }], hat: 'x' });
});

test('a new gamepad calibration starts with a dead zone on its centred sticks; a radio with none', () => {
  const b: Binding = { channel: 0, rest: 0, min: -1, max: 1, sign: 1 };
  const m = { roll: b, pitch: b, yaw: { ...b, dead: 0.02 }, throttle: b };
  const pad = withDeadZones(m, 'gamepad');
  assert.deepEqual([pad.roll!.dead, pad.pitch!.dead, pad.yaw!.dead, pad.throttle!.dead], [0.08, 0.08, 0.02, 0.08]);
  assert.equal(withDeadZones(m, 'radio'), m);
});

test('a worn gamepad stick resting far off its middle still springs: half power there, and all its choices', () => {
  // An Xbox One pad's left stick, up and down: it rests at -0.64 of XInput, 0.64 in the browser (up is negative).
  const REST = 0.64;
  const power: Binding = { channel: 1, rest: REST, min: -1, max: 1, sign: -1 };
  assert.ok(powerSpringsBack(power, 'gamepad'), 'the choices for its middle show');
  assert.ok(!powerSpringsBack({ ...power, rest: 1 }, 'gamepad'), 'a trigger read as an axis rests at its end');
  const m = asFlown(withDeadZones({ throttle: power }, 'gamepad'), 'gamepad');
  const at = (v: number) => readThrottle([0, v], m.throttle!);
  assert.equal(at(REST), 0.5);
  assert.equal(at(REST + 0.02), 0.5, 'its dead zone takes a loose spring');
  assert.equal(at(-1), 1);
  assert.equal(at(1), 0);
  assert.ok(at(0) > 0.5 && at(0) < 1);
  // Calibrated with its rest read wrong (in the middle): Centre the sticks puts it right.
  const wrong = { throttle: { ...power, rest: 0 }, yaw: { ...power, channel: 0, sign: 1 as const, rest: 0 } };
  const right = centredHere([0.05, REST], wrong, true);
  assert.deepEqual([right.throttle!.rest, right.yaw!.rest], [REST, 0.05]);
  assert.equal(centredHere([0.05, REST], wrong).throttle!.rest, 0, 'a radio\'s power has no centre');
  // Assigned again by pushing it up only: the rest of its travel is known all the same.
  assert.deepEqual(mirrorHalf({ ...power, max: REST }), power);
  assert.equal(readThrottle([0, 0], asFlown({ throttle: power }, 'radio').throttle!), 0.5, 'a radio reads where the stick stands');
});

test('flight mode on two buttons steps up and down, stopping at the ends', () => {
  const stick: Binding = { channel: 0, rest: 0, min: -1, max: 1, sign: 1 };
  const btn = (channel: number): Binding => ({ channel, rest: 0, min: 0, max: 1, sign: 1 });
  const m = { roll: stick, pitch: stick, yaw: stick, throttle: stick, flightMode: { ...btn(4), step: true, opposite: btn(5) } };
  const steps: SwitchSteps = {};
  const read = (up: number, down: number) => readControls([0, 0, 0, 0, up, down], m, steps).aux!.flightMode;
  assert.equal(read(0, 0), 0);
  assert.equal(read(0, 1), 0); // already at the bottom
  read(0, 0);
  assert.equal(read(1, 0), 1);
  read(0, 0);
  assert.equal(read(1, 0), 2);
  read(0, 0);
  assert.equal(read(1, 0), 2); // stops at the top, no wrap
  read(0, 0);
  assert.equal(read(0, 1), 1);
});

test('flaps on buttons: a notch a press, or down and up on two, still full while held without kept state', () => {
  const stick: Binding = { channel: 0, rest: 0, min: -1, max: 1, sign: 1 };
  const btn = (channel: number): Binding => ({ channel, rest: 0, min: 0, max: 1, sign: 1 });
  const two = { roll: stick, pitch: stick, yaw: stick, throttle: stick, flaps: { ...btn(4), step: true, opposite: btn(5) } };
  const steps: SwitchSteps = {};
  const read = (down: number, up: number) => readControls([0, 0, 0, 0, down, up], two, steps).aux!.flaps;
  assert.equal(read(0, 0), 0);
  assert.equal(read(1, 0), 1 / 3); // first notch of three past up
  read(0, 0);
  read(1, 0); read(0, 0);
  assert.equal(read(1, 0), 1);
  read(0, 0);
  assert.equal(read(1, 0), 1, 'stops at full flaps');
  read(0, 0);
  assert.equal(read(0, 1), 2 / 3);
  const one = { ...two, flaps: { ...btn(4), step: true } };
  const s1: SwitchSteps = {};
  readControls([0, 0, 0, 0, 0], one, s1); // held when first read: not a press
  for (let i = 0; i < 4; i++) { readControls([0, 0, 0, 0, 1], one, s1); readControls([0, 0, 0, 0, 0], one, s1); }
  assert.equal(readControls([0, 0, 0, 0, 0], one, s1).aux!.flaps, 0, 'one button goes round to up');
  assert.equal(readControls([0, 0, 0, 0, 1], one).aux!.flaps, 1, 'no kept state: held reads full');
  assert.equal(readControls([0, 0, 0, 0, 0.5], { ...two, flaps: { channel: 4, rest: -1, min: -1, max: 1, sign: 1 } }, steps).aux!.flaps, 0.75, 'a lever still reads smooth');
  assert.equal(auxSteps('flaps'), 4);
  assert.equal(auxSteps('menu'), 0);
  assert.equal(auxSteps('flightMode'), 3);
});

test('flight mode on one button per position: the last pressed sets it', () => {
  const stick: Binding = { channel: 0, rest: 0, min: -1, max: 1, sign: 1 };
  const m = { roll: stick, pitch: stick, yaw: stick, throttle: stick, flightMode: { channel: 4, rest: 0, min: 0, max: 1, sign: 1 as const, each: [4, 5, 6] } };
  const steps: SwitchSteps = {};
  const read = (...b: number[]) => readControls([0, 0, 0, 0, ...b], m, steps).aux!.flightMode;
  assert.equal(read(0, 0, 0), 0);
  assert.equal(read(0, 0, 1), 2);
  assert.equal(read(0, 0, 0), 2); // stays after it is let go
  assert.equal(read(0, 1, 0), 1);
  assert.equal(readControls([0, 0, 0, 0, 0, 0, 1], m).aux!.flightMode, 2); // no kept state: the one held
});

test('a 2-position switch stands for the switch positions chosen', () => {
  const stick: Binding = { channel: 0, rest: 0, min: -1, max: 1, sign: 1 };
  const sw: Binding = { channel: 4, rest: -1, min: -1, max: 1, sign: 1 };
  const m = (positions?: number[]) => ({ roll: stick, pitch: stick, yaw: stick, throttle: stick, flightMode: positions ? { ...sw, positions } : sw });
  const at = (v: number, positions?: number[]) => readControls([0, 0, 0, 0, v], m(positions)).aux!.flightMode;
  assert.deepEqual([at(-1), at(1)], [0, 2]); // all three positions: the ends
  assert.deepEqual([at(-1, [0, 1]), at(1, [0, 1])], [0, 1]); // trainer and sport
  assert.deepEqual([at(-1, [1, 2]), at(1, [1, 2])], [1, 2]); // sport and acro
  const back = controllerFromText(JSON.stringify({ type: 'radio', mapping: m([1, 2]) }));
  assert.deepEqual(back?.mapping?.flightMode?.positions, [1, 2]);
  assert.deepEqual(copyMapping(m([0, 2])).flightMode?.positions, [0, 2]);
});

test('a stick control not bound reads as neutral, survives a mode change and an import', () => {
  const b: Binding = { channel: 0, rest: 0, min: -1, max: 1, sign: 1 };
  const t: Binding = { channel: 2, rest: -1, min: -1, max: 1, sign: 1 };
  const noRudder = { roll: b, pitch: { ...b, channel: 1 }, throttle: t };
  assert.deepEqual(readControls([1, 0, 1], noRudder), { roll: 1, pitch: 0, yaw: 0, throttle: 1 });
  // Mode 2 to 1: yaw's place (left stick, x) stays empty, whatever control moves there.
  const mode1 = remapMode(noRudder, 2, 1);
  assert.equal(mode1.yaw, undefined);
  assert.deepEqual(Object.keys(mode1).sort(), ['pitch', 'roll', 'throttle']);
  assert.deepEqual(controllerFromText(JSON.stringify({ type: 'yoke', mapping: noRudder }))?.mapping, noRudder);
  const pedalsOnly = { yaw: b };
  assert.deepEqual(readControls([0.5], pedalsOnly), { roll: 0, pitch: 0, yaw: 0.5, throttle: 0 });
});

test('mirrorHalf: a stick moved one way from the middle reads both ways; a trigger does not', () => {
  const right = { channel: 0, rest: 0.02, min: 0.02, max: 0.98, sign: 1 as const };
  const both = mirrorHalf(right);
  assert.ok(isCentred(both));
  assert.ok(Math.abs(both.min - -0.94) < 1e-9 && both.max === 0.98);
  const trigger = { channel: 5, rest: -1, min: -1, max: 1, sign: 1 as const };
  assert.deepEqual(mirrorHalf(trigger), trigger);
  const hat = { channel: 9, rest: 3.29, min: -1, max: 1, sign: 1 as const, hat: 'x' as const };
  assert.deepEqual(mirrorHalf(hat), hat);
});

test('InputArbiter: last-moved wins per axis for levers, centred sticks, switches and split rigs', () => {
  const arbiter = new InputArbiter();
  const c = (over: Partial<Controls>): Controls => ({ ...NEUTRAL, ...over });

  // Two controllers plugged in: pocket parked at 0.35 throttle with slight roll drift (-0.15), HOTAS centred at 0.50.
  let out = arbiter.read([
    { id: 'pocket', controls: c({ roll: -0.15, throttle: 0.35, aux: { flaps: 0.5, arm: 0 } }) },
    { id: 'hotas', controls: c({ roll: 0, throttle: 0.5, aux: { flaps: 0, arm: 0 } }) },
  ]);
  // Before movement: centred axis picks closest to 0 (ignoring pocket drift), lever falls back to max.
  assert.equal(out.roll, 0);
  assert.equal(out.throttle, 0.5);
  assert.equal(out.aux?.flaps, 0.5);

  // HOTAS pulls throttle to 0, banks right, and moves flaps to 0 -> HOTAS wins those axes cleanly.
  arbiter.read([
    { id: 'pocket', controls: c({ roll: -0.15, throttle: 0.35, aux: { flaps: 0.5, arm: 0 } }) },
    { id: 'hotas', controls: c({ roll: 0.4, throttle: 0.2, aux: { flaps: 0.2, arm: 0 } }) },
  ]);
  out = arbiter.read([
    { id: 'pocket', controls: c({ roll: -0.145, throttle: 0.358, aux: { flaps: 0.5, arm: 0 } }) }, // small jitter ignored
    { id: 'hotas', controls: c({ roll: 0.4, throttle: 0, aux: { flaps: 0, arm: 0 } }) },
  ]);
  assert.equal(out.roll, 0.4);
  assert.equal(out.throttle, 0);
  assert.equal(out.aux?.flaps, 0);

  // Flipping a switch on pocket (first in list) works even though hotas stays untouched at 0!
  out = arbiter.read([
    { id: 'pocket', controls: c({ roll: -0.145, throttle: 0.358, aux: { flaps: 0.5, arm: 1 } }) },
    { id: 'hotas', controls: c({ roll: 0.4, throttle: 0, aux: { flaps: 0, arm: 0 } }) },
  ]);
  assert.equal(out.aux?.arm, 1);

  // Slow smooth move on pocket throttle crosses threshold from its untouched baseline and takes over.
  arbiter.read([
    { id: 'pocket', controls: c({ throttle: 0.362 }) },
    { id: 'hotas', controls: c({ throttle: 0 }) },
  ]);
  out = arbiter.read([
    { id: 'pocket', controls: c({ throttle: 0.375 }) },
    { id: 'hotas', controls: c({ throttle: 0 }) },
  ]);
  assert.equal(out.throttle, 0.375);

  // Split rig: HOTAS (roll/pitch/throttle) + standalone rudder pedals (yaw only) work simultaneously.
  const rig = new InputArbiter();
  const hotasBound = new Set<ControlName>(['roll', 'pitch', 'throttle']);
  const pedalsBound = new Set<ControlName>(['yaw']);
  rig.claim('hotas');
  out = rig.read([
    { id: 'hotas', controls: c({ roll: 0.5, pitch: -0.2, throttle: 0.7 }), bound: hotasBound },
    { id: 'pedals', controls: c({ yaw: -0.6 }), bound: pedalsBound },
  ]);
  assert.deepEqual({ roll: out.roll, pitch: out.pitch, yaw: out.yaw, throttle: out.throttle }, {
    roll: 0.5, pitch: -0.2, yaw: -0.6, throttle: 0.7,
  });
});

test('InputArbiter: on-screen sticks dragged with the mouse work while a radio is plugged in', () => {
  const arbiter = new InputArbiter();
  const mode2 = sticksFor(2);
  // The on-screen sticks at rest (Mode 2): throttle at idle, the right stick centred.
  const touch = (rx: number, ry: number): Controls => ({
    ...NEUTRAL, ...fromStick(mode2[0], 0, -1), ...fromStick(mode2[1], rx, ry),
  });
  const radio = (roll: number): Controls => ({ ...NEUTRAL, roll, throttle: 0.6 });

  let out = arbiter.read([{ id: 'touch', controls: touch(0, 0) }, { id: 'radio', controls: radio(0.02) }]);
  assert.equal(out.throttle, 0.6); // the idle on-screen throttle doesn't pull the radio's down
  // Dragging the right stick left takes roll from the radio.
  out = arbiter.read([{ id: 'touch', controls: touch(-0.8, 0) }, { id: 'radio', controls: radio(0.02) }]);
  assert.equal(out.roll, -0.8);
  assert.equal(out.throttle, 0.6);
  // Let go: the stick springs back to the centre.
  out = arbiter.read([{ id: 'touch', controls: touch(0, 0) }, { id: 'radio', controls: radio(0.02) }]);
  assert.equal(out.roll, 0);
  // The radio's stick moves again and takes roll back.
  out = arbiter.read([{ id: 'touch', controls: touch(0, 0) }, { id: 'radio', controls: radio(0.5) }]);
  assert.equal(out.roll, 0.5);
});

test('controlsByChannel lists what each raw channel drives', () => {
  const b = (channel: number, extra: Partial<Binding> = {}): Binding => ({ channel, rest: 0, min: -1, max: 1, sign: 1, ...extra });
  const byChannel = controlsByChannel({
    throttle: b(2), roll: b(0),
    yaw: b(8, { opposite: b(9) }), // two buttons, one each way
    flightMode: b(10, { each: [10, 11, 12] }), // one button per position
    flaps: b(4), turtle: b(4), // one switch for two aircraft
  });
  assert.deepEqual([...byChannel.keys()].sort((x, y) => x - y), [0, 2, 4, 8, 9, 10, 11, 12]);
  assert.deepEqual(byChannel.get(4), ['flaps', 'turtle']);
  assert.deepEqual(byChannel.get(9), ['yaw']);
  assert.deepEqual(byChannel.get(12), ['flightMode']);
  assert.equal(byChannel.get(1), undefined);
  assert.equal(controlsByChannel({}).size, 0);
});

test('stick mode moves only a radio or gamepad mapping', () => {
  const m = { throttle: { channel: 2, rest: -1, min: -1, max: 1, sign: 1 as const }, pitch: { channel: 1, rest: 0, min: -1, max: 1, sign: 1 as const } };
  assert.deepEqual(mappingInMode({ type: 'flightstick', mapping: m, mode: 2 }, 1), m);
  assert.notDeepEqual(mappingInMode({ type: 'radio', mapping: m, mode: 2 }, 1), m);
});

test('reset releases the active input and treats held sticks as a new baseline', () => {
  const arb = new InputArbiter();
  const pad = { id: 'pad', controls: { ...NEUTRAL, roll: 0.5 } };
  const keys = { id: 'keys', controls: NEUTRAL };
  arb.claim(pad.id);
  assert.equal(arb.read([keys, pad]).roll, 0.5);
  arb.reset();
  assert.equal(arb.active, null);
  assert.equal(arb.read([keys, pad]).roll, 0);
  assert.equal(arb.active, null);
  pad.controls.roll = 1;
  assert.equal(arb.read([keys, pad]).roll, 1);
  assert.equal(arb.active, pad.id);
});

test('the arbiter names the active input: the source that last moved a stick', () => {
  const arb = new InputArbiter();
  const read = (a: number, b: number) => arb.read([
    { id: 'keys', controls: { ...NEUTRAL, roll: a } }, { id: 'pad', controls: { ...NEUTRAL, roll: b } },
  ]);
  read(0, 0);
  assert.equal(arb.active, null);
  read(0, 0.5);
  assert.equal(arb.active, 'pad');
  read(0, 0.5);
  assert.equal(arb.active, 'pad');
  read(1, 0.5);
  assert.equal(arb.active, 'keys');
  arb.read([{ id: 'pad', controls: { ...NEUTRAL, roll: 0.5 } }]); // the keyboard gone
  assert.equal(arb.active, null);
});

test('a radio switch sent as two buttons, nothing in the middle, reads as held', () => {
  const m = {
    flightMode: { channel: 4, rest: 0, min: 0, max: 1, sign: 1 as const, each: [4, 5], none: 1 },
  };
  const at = (a: number, b: number) => readControls([0, 0, 0, 0, a, b], m, {}).aux?.flightMode;
  assert.equal(at(1, 0), 0);
  assert.equal(at(0, 0), 1); // the middle sends nothing
  assert.equal(at(0, 1), 2);
  assert.equal(at(0, 0), 1); // back to the middle: not latched
  const saved = migrateProfile({ version: 2, updatedAt: 1, controllers: { pad: { name: 'Radio', mapping: m } } });
  assert.equal(saved.controllers.pad?.mapping?.flightMode?.none, 1);
});

test('a hat steps a switch up and down, one press a notch', () => {
  const rest = 9 / 7; // let go
  const up = hatStepBinding(9, rest, -1)!; // up reads -1
  const down = hatStepBinding(9, rest, 1 / 7)!; // down reads 1/7
  assert.deepEqual([up.hat, up.sign, down.hat, down.sign], ['y', 1, 'y', -1]);
  assert.equal(hatStepBinding(9, rest, rest), null);
  const m = { flightMode: { ...up, opposite: { ...down, step: undefined } } };
  const steps: SwitchSteps = {};
  const read = (v: number) => readControls([0, 0, 0, 0, 0, 0, 0, 0, 0, v], m, steps).aux?.flightMode;
  assert.equal(read(rest), 0);
  assert.equal(read(-1), 1); // up
  assert.equal(read(rest), 1);
  assert.equal(read(-1), 2);
  assert.equal(read(rest), 2);
  assert.equal(read(1 / 7), 1); // down
});

test('two buttons nudge the collective up and down, and it stays when let go', () => {
  const axes = 4;
  const b = { channel: 6, rest: 0, min: 0, max: 1, sign: 1 as const, opposite: { channel: 7, rest: 0, min: 0, max: 1, sign: 1 as const } };
  assert.equal(isNudgePair('collective', b, axes), true);
  assert.equal(isNudgePair('brake', b, axes), false);
  assert.equal(isNudgePair('collective', { ...b, opposite: { ...b.opposite, channel: 2 } }, axes), false);
  const n = new LeverNudge();
  assert.equal(n.read('collective', true, false, 1), NUDGE_RATE);
  assert.equal(n.read('collective', false, false, 1), NUDGE_RATE); // let go: stays
  assert.equal(n.read('collective', true, false, 5), 1); // stops at the top
  assert.equal(n.read('collective', false, true, 1), 1 - NUDGE_RATE);
});

test('asked for a control, the way first moved counts, however the stick moves after', () => {
  const ranges = [{ min: -1, max: 1 }, { min: -1, max: 1 }, { min: 0, max: 1 }];
  const rest = [0, 0, 0];
  const follow = (b: Binding | null, ...now: number[]) => followBinding(b, rest, now, ranges, []) ?? b;
  // A gamepad's stick pushed up reads -1: full power is that way.
  const up = follow(null, 0, -1, 0)!;
  assert.equal(readThrottle([0, -1, 0], up), 1);
  const back = follow(follow(up, 0, 0, 0), 0, 1, 0)!;
  assert.deepEqual(back, up);
  assert.equal(readThrottle([0, 1, 0], back), 0); // all the way down: no power, not full again
  assert.deepEqual(follow(up, 0.7, 0.7, 0), up); // round the edge: still up and down
  assert.equal(follow(up, 0, 0, 1)!.channel, 2); // let go, and another input: that one
  assert.equal(follow(follow(null, 0.7, -0.4, 0), 0.6, -1, 0)!.channel, 1); // mostly up after all
});

test('power on a stick that springs back can be off in its middle', () => {
  const b: Binding = { channel: 1, rest: 0.02, min: -1, max: 1, sign: -1, fromRest: true };
  const m = withDeadZones({ throttle: b }, 'gamepad');
  const power = (v: number) => readControls([0, v], m).throttle;
  assert.deepEqual([power(0.02), power(0.07), power(-0.03), power(1), power(-1)], [0, 0, 0, 0, 1]);
  assert.ok(power(-0.5) > 0.4 && power(-0.5) < 0.5);
  assert.equal(copyMapping(m).throttle!.fromRest, true);
  // In another mode, power is the other stick's, off in its middle too; and back, the same.
  const pad: Mapping = { ...mode2, throttle: b, pitch: { channel: 3, rest: 0.01, min: -1, max: 1, sign: 1 } };
  const one = remapMode(pad, 2, 1);
  assert.equal(readControls([0, 0, 0, 0.01], one).throttle, 0);
  assert.equal(readControls([0, 0, 0, -1], one).throttle, 1);
  assert.equal(readControls([0, 0.02, 0, 0], one).pitch, 0);
  assert.deepEqual(remapMode(one, 1, 2), pad);
});

test('power on a stick that springs back, staying where it was left: up adds, down takes away, then brakes', () => {
  const b: Binding = withMiddle({ channel: 1, rest: 0.02, min: -1, max: 1, sign: -1, fromRest: true }, 'stays');
  assert.equal(b.fromRest, undefined);
  assert.equal(powerMiddle(b), 'stays');
  const stick = (y: number) => [0, y], p = new KeptPower(), dt = 1 / 60;
  const hold = (y: number, seconds: number, moves = true) => { for (let i = 0; i < Math.round(seconds / dt); i++) p.read(stick(y), b, dt, moves); return p.read(stick(y), b, 0, moves); };
  assert.ok(Math.abs(hold(-1, 0.5) - 0.5 * STICK_POWER_RATE) < 0.02);
  const left = hold(0.05, 5); // let go, resting a little off its middle
  assert.ok(Math.abs(left - 0.5 * STICK_POWER_RATE) < 0.02);
  assert.equal(hold(-1, 1, false), left, 'paused, it moves nothing');
  assert.ok(hold(-0.5, 0.5) - left < 0.15, 'pushed half way, much slower');
  hold(1, 0.3);
  assert.equal(p.brake, 0, 'taking power away does not brake');
  assert.equal(hold(1, 2), 0);
  assert.ok(p.brake > 0.99);
  hold(0.25, 0.1);
  assert.equal(p.brake, 0, 'a little down, as while steering: no brake');
  // Off in the middle: up is the power while held, down brakes.
  const off = new KeptPower(), offB = withMiddle(b, 'off');
  assert.ok(off.read(stick(-1), offB, dt, true) > 0.99 && off.brake === 0);
  assert.equal(off.read(stick(0.02), offB, dt, true), 0);
  assert.equal(off.read(stick(1), offB, dt, true), 0);
  assert.ok(off.brake > 0.99);
  // Another stick mode keeps it.
  const m = { roll: { channel: 2, rest: 0, min: -1, max: 1, sign: 1 }, pitch: { channel: 3, rest: 0, min: -1, max: 1, sign: 1 }, yaw: { channel: 0, rest: 0, min: -1, max: 1, sign: 1 }, throttle: b } as const;
  const other = remapMode(copyMapping(m), 2, 1);
  assert.equal(other.throttle!.stays, true);
  assert.equal(other.pitch!.stays, undefined);
});

test('power on two buttons or a d-pad moves while held and stays when let go', () => {
  const button = (channel: number): Binding => ({ channel, rest: 0, min: 0, max: 1, sign: 1 });
  const pair: Binding = { ...button(4), opposite: button(5) };
  const hat: Binding = { channel: 4, rest: 9 / 7, min: -1, max: 1, sign: 1, hat: 'y' };
  const ways: [Binding, number[], number[], number[]][] = [
    [pair, [0, 0, 0, 0, 1, 0], [0, 0, 0, 0, 0, 1], [0, 0, 0, 0, 0, 0]],
    [hat, [0, 0, 0, 0, -1], [0, 0, 0, 0, 1 / 7], [0, 0, 0, 0, 9 / 7]],
  ];
  for (const [b, up, down, rest] of ways) {
    const p = new KeptPower();
    const hold = (raw: number[], seconds: number, spring = false) => { for (let i = 0; i < Math.round(seconds * 60); i++) p.step(raw, b, 1 / 60, 1, spring); return p.step(raw, b, 0, 1, spring); };
    assert.ok(Math.abs(hold(up, 0.7) - 0.7) < 0.02);
    assert.ok(Math.abs(hold(rest, 3) - 0.7) < 0.02, 'let go, it stays');
    assert.ok(Math.abs(hold(down, 0.3) - 0.4) < 0.02);
    assert.equal(hold(rest, 2, true), 0.5, 'a drone with the power springing back');
    // The setup shows both ways, and none of them is lost in another stick mode.
    assert.deepEqual([up, rest, down].map((r) => readControls(r, { throttle: b }).throttle), [1, 0.5, 0]);
    const m: Mapping = { ...mode2, throttle: b };
    const other = remapMode(m, 2, 1);
    assert.equal(readControls(up, other).pitch, -1, 'up on the stick is nose down');
    assert.deepEqual(remapMode(other, 1, 2), m);
  }
});

test('what the middle means for power counts only on a gamepad stick that springs back', () => {
  const stick: Binding = { channel: 1, rest: 0, min: -1, max: 1, sign: -1, stays: true };
  const flown = (type: 'gamepad' | 'radio' | 'flightstick', throttle: Binding) => mappingInMode({ type, mapping: { ...mode2, throttle }, mode: 2 }, 2)!.throttle!;
  assert.equal(flown('gamepad', stick).stays, true);
  assert.equal(flown('radio', stick).stays, undefined);
  assert.equal(flown('flightstick', { ...stick, stays: undefined, fromRest: true }).fromRest, undefined);
  const trigger = flown('gamepad', { channel: 7, rest: 0, min: 0, max: 1, sign: 1, stays: true });
  assert.deepEqual([0, 0.4, 1].map((v) => readThrottle([0, 0, 0, 0, 0, 0, 0, v], trigger)), [0, 0.4, 1]);
});

test('power kept by the game is only for what needs it: held is for full-size airplanes, half elsewhere', () => {
  const base: Binding = { channel: 3, rest: 0, min: -1, max: 1, sign: -1 };
  const up = [0, 0, 0, -1], rest = [0, 0, 0, 0], down = [0, 0, 0, 1];
  const now = { airplane: 'fullSize' as const, running: true, rate: 1, sprung: false };
  const flown = (p: KeptPower, raw: number[], b: Binding, at: typeof now | (Omit<typeof now, 'airplane'> & { airplane: 'rc' | null })) => {
    const c = { ...NEUTRAL, throttle: readThrottle(raw, b) };
    p.fly(c, raw, b, 0.5, at);
    return c;
  };
  const kept = withMiddle(base, 'stays'), p = new KeptPower();
  const left = flown(p, up, kept, now).throttle;
  assert.ok(left > 0.3 && left < 0.5, String(left));
  assert.equal(flown(p, rest, kept, now).throttle, left, 'let go, it stays');
  assert.equal(flown(p, up, kept, { ...now, running: false }).throttle, left, 'paused, it moves nothing');
  flown(p, down, kept, now);
  assert.ok(flown(p, down, kept, now).aux!.brake! > 0.9, 'down with no power left brakes');
  for (const airplane of ['rc', null] as const) assert.equal(flown(new KeptPower(), rest, kept, { ...now, airplane }).throttle, 0.5);
  assert.equal(flown(new KeptPower(), rest, base, now).throttle, 0.5, 'half stays half');
});

test('where the VR remotes have their power is kept, and is the trigger by default', () => {
  assert.equal(migrateProfile({ version: 2 }).vrPower, 'trigger');
  assert.equal(migrateProfile({ version: 2, vrPower: 'stays' }).vrPower, 'stays');
  assert.equal(migrateProfile({ version: 2, vrPower: 'nose' }).vrPower, 'trigger');
});
