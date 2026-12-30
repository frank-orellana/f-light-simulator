import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FULL_THROWS, NEUTRAL, detectBinding, isCentred, readCentred, readControls, readThrottle, shapeStick, updateRanges } from '../src/input.ts';
import { stallWarning, type FlightModel } from '../src/flightModel.ts';
import { ComponentAirplane } from '../src/airplane.ts';
import { rotate } from '../src/math.ts';
import { Simulation } from '../src/simulation.ts';
import { FLAT_WORLD } from '../src/world.ts';
import { controllerFromText, controllerToFile, defaultProfile, migrateProfile, readControllerFile } from '../src/profile.ts';
import { AIRCRAFT, AVAILABLE_MODES, cadetSpec, createFlightModel, FLIGHT_MODES, hasFlaps, isFlyable, spotKindOf, startViewOf, TOURER, viewsOf } from '../src/aircraft.ts';
import { describeController, describeKey, parseGamepadId } from '../src/controllerInfo.ts';

const CADET = cadetSpec();

const idle = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
const run = (m: FlightModel, c: Partial<typeof idle>, seconds: number) => {
  for (let i = 0; i < seconds * 240; i++) m.step({ ...idle, ...c }, 1 / 240, FLAT_WORLD);
};
const airborne = () => {
  const m = new ComponentAirplane(CADET);
  m.state.position = [0, 60, 0];
  m.state.velocity = [0, 0, 14];
  m.state.onGround = false;
  return m;
};

test('finds the moved channel and its direction', () => {
  let ranges = updateRanges([], [-1, -1, -1]);
  ranges = updateRanges(ranges, [1, 1, 1]);
  const b = detectBinding([0, 0, -1], [0, -0.9, -1], ranges, []);
  assert.equal(b?.channel, 1);
  assert.equal(b?.sign, -1);
  assert.equal(readCentred([0, -1, -1], b!), 1);
  assert.equal(readCentred([0, 0, -1], b!), 0);
});

test('ignores used channels and small wiggles', () => {
  const ranges = [{ min: -1, max: 1 }, { min: -1, max: 1 }];
  assert.equal(detectBinding([0, 0], [1, 0.2], ranges, [0]), null);
});

test('throttle runs 0..1 without a centre, either way round', () => {
  const b = { channel: 0, rest: -1, min: -1, max: 1, sign: 1 as const };
  assert.deepEqual([-1, 0, 1].map((v) => readThrottle([v], b)), [0, 0.5, 1]);
  assert.equal(readThrottle([1], { ...b, rest: 1, sign: -1 }), 0);
});

test('stays parked at idle', () => {
  const m = new ComponentAirplane(CADET);
  run(m, {}, 5);
  assert.ok(m.state.onGround && !m.state.crashed);
  assert.ok(Math.hypot(m.state.position[0], m.state.position[2]) < 0.01);
});

test('takes off with throttle and a little up elevator', () => {
  const m = new ComponentAirplane(CADET);
  run(m, { throttle: 1 }, 3);
  run(m, { throttle: 1, pitch: 0.2 }, 3);
  assert.ok(!m.state.crashed);
  assert.ok(m.state.position[1] > 3, `height ${m.state.position[1]}`);
});

test('stick directions: right roll, nose up, right yaw', () => {
  const roll = airborne(); run(roll, { roll: 0.5, throttle: 0.6 }, 0.4);
  assert.ok(rotate(roll.state.orientation, [1, 0, 0])[1] < -0.1);
  const pitch = airborne(); run(pitch, { pitch: 0.5, throttle: 0.6 }, 0.3);
  assert.ok(rotate(pitch.state.orientation, [0, 0, 1])[1] > 0.05);
  const yaw = airborne(); run(yaw, { yaw: 1, throttle: 0.6 }, 0.4);
  assert.ok(rotate(yaw.state.orientation, [0, 0, 1])[0] > 0.02);
});

test('a hard dive into the ground is a crash and numbers stay finite', () => {
  const m = airborne();
  m.state.position = [0, 5, 0];
  m.state.velocity = [0, -10, 10];
  run(m, {}, 3);
  assert.ok(m.state.crashed);
  assert.ok(m.state.position.every(Number.isFinite));
});

test('left inputs mirror right: roll, yaw', () => {
  const roll = airborne(); run(roll, { roll: -0.5, throttle: 0.6 }, 0.4);
  assert.ok(rotate(roll.state.orientation, [1, 0, 0])[1] > 0.1);
  const yaw = airborne(); run(yaw, { yaw: -1, throttle: 0.6 }, 0.4);
  assert.ok(rotate(yaw.state.orientation, [0, 0, 1])[0] < -0.02);
});

test('a stick resting at one end is rejected', () => {
  const b = { channel: 0, rest: 0, min: -1, max: 1, sign: 1 as const };
  assert.ok(isCentred(b));
  assert.ok(!isCentred({ ...b, rest: -1 }));
});

test('simulation reports takeoff to listeners', () => {
  const sim = new Simulation();
  sim.add('a', new ComponentAirplane(CADET));
  const events: string[] = [];
  sim.on((e) => events.push(e.type));
  for (let i = 0; i < 60; i++) sim.advance(0.1, () => ({ ...idle, throttle: 1, pitch: i > 30 ? 0.2 : 0 }));
  assert.equal(events[0], 'takeoff');
});

test('migrates v1 mappings to radio controller profiles', () => {
  const b = { channel: 0, rest: 0, min: -1, max: 1, sign: 1 as const };
  const mapping = { roll: b, pitch: b, yaw: b, throttle: b };
  const p = migrateProfile({ version: 1, updatedAt: 5, language: 'es', touch: 'on', mappings: { pad: mapping } });
  assert.equal(p.version, 2);
  assert.equal(p.language, 'es');
  assert.deepEqual(p.controllers, { pad: { type: 'radio', mapping } });
  assert.equal('mappings' in p, false);
});

test('saved controllers are keyed by model, whatever the browser called them', () => {
  const radio = { type: 'radio' as const };
  const pad = { type: 'gamepad' as const };
  const p = migrateProfile({
    version: 2, updatedAt: 1,
    controllers: { '1209-4f54-EdgeTX Radio': radio, 'Pad (STANDARD GAMEPAD Vendor: 045e Product: 028e)': pad },
  });
  assert.deepEqual(p.controllers, { '1209:4f54': radio, '045e:028e': pad });
  assert.deepEqual(migrateProfile(p).controllers, p.controllers); // already keyed: unchanged
});

test('a saved controller survives export and import; broken files are refused', () => {
  const b = (channel: number) => ({ channel, rest: 0, min: -1, max: 1, sign: 1 as const });
  const mapping = { throttle: b(2), yaw: b(3), pitch: b(1), roll: b(0), flaps: b(5) };
  const c = { type: 'radio' as const, name: 'Pocket USB', product: 'Radiomaster Pocket Joystick', mode: 2 as const, mapping };
  assert.deepEqual(readControllerFile(controllerToFile('1209:4f54', c), 'pocket.controller.json'), { model: '1209:4f54', controller: c });
  assert.deepEqual(readControllerFile(JSON.stringify(c), 'old.json'), { controller: c }); // before files had a format
  assert.equal(readControllerFile(JSON.stringify({ ...c, format: 'something-else' }), 'x.json'), undefined);
  assert.equal(readControllerFile('<vdf>', 'x.vdf'), undefined);
  // Where the setup was made goes with it, checked; a broken record is dropped, not the setup.
  const pad = { id: 'Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)', mapping: '', axes: 8, buttons: 24 };
  const made = { ...c, madeOn: { system: 'Edge 143 Windows', pad } };
  assert.deepEqual(readControllerFile(controllerToFile('1209:4f54', made), 'p.controller.json')?.controller, made);
  const noPad = { ...c, madeOn: { system: 'Edge 143 Windows', pad: { ...pad, axes: -1 } } };
  assert.deepEqual(readControllerFile(controllerToFile('1209:4f54', noPad), 'p.controller.json')?.controller.madeOn, { system: 'Edge 143 Windows' });
  assert.deepEqual(controllerFromText(JSON.stringify({ ...c, madeOn: { system: 42 } })), c);
  assert.deepEqual(controllerFromText('{"type":"gamepad"}'), { type: 'gamepad' }); // not calibrated yet
  assert.equal(controllerFromText('not json'), undefined);
  // Controls the controller lacks: kept once each, in order; anything else dropped.
  assert.deepEqual(controllerFromText('{"type":"flightstick","none":["yaw","wing","throttle","yaw"]}'), { type: 'flightstick', none: ['throttle', 'yaw'] });
  assert.deepEqual(controllerFromText('{"type":"radio","none":["wing"]}'), { type: 'radio' });
  assert.equal(controllerFromText('{"type":"toaster"}'), undefined);
  const { roll: _, ...noRoll } = mapping;
  // A stick control may be missing (no aileron on this controller): kept as it is.
  assert.deepEqual(controllerFromText(JSON.stringify({ type: 'radio', mapping: noRoll }))?.mapping, noRoll);
  const badSign = { ...mapping, yaw: { ...b(3), sign: 0 } };
  assert.equal(controllerFromText(JSON.stringify({ type: 'radio', mapping: badSign })), undefined);
});

test('unknown or missing profiles give the default', () => {
  assert.deepEqual(migrateProfile(null), defaultProfile());
  assert.deepEqual(migrateProfile({ version: 99 }), defaultProfile());
});

test('every flyable aircraft takes off and answers the sticks the right way', () => {
  for (const a of AIRCRAFT.filter(isFlyable)) {
    // Larger aircraft are slower in time and faster in speed: both by the square root of size.
    const k = Math.sqrt(a.span / 1.4);
    const m = createFlightModel(a.flight!);
    run(m, {}, 2);
    assert.ok(m.state.onGround && !m.state.crashed, `${a.id} parked`);
    if (a.floats) m.reset([0, 0, 0], 0, { agl: 5, speed: 38 }); // off water only: floats.test.ts
    run(m, { throttle: 1 }, 4 * k); // full size: a piston engine pulls less per kg
    run(m, { throttle: 1, pitch: 0.2 }, 4 * k);
    assert.ok(!m.state.crashed && m.state.position[1] > 3, `${a.id} height ${m.state.position[1]}`);
    for (const sign of [1, -1]) {
      const roll = createFlightModel(a.flight!);
      Object.assign(roll.state, { position: [0, 60 * k, 0], velocity: [0, 0, 14 * k], onGround: false });
      run(roll, { roll: 0.5 * sign, throttle: 0.6 }, 0.4 * k);
      assert.ok(rotate(roll.state.orientation, [1, 0, 0])[1] * sign < -0.1, `${a.id} roll ${sign}`);
    }
  }
});

test('catalogue ids are unique and the default choice is flyable', () => {
  assert.equal(new Set(AIRCRAFT.map((a) => a.id)).size, AIRCRAFT.length);
  const d = defaultProfile().flight;
  assert.ok(isFlyable(AIRCRAFT.find((a) => a.id === d.aircraft)!));
  assert.ok(AVAILABLE_MODES.includes(d.mode) && AVAILABLE_MODES.every((m) => FLIGHT_MODES.includes(m)));
});

test('parses gamepad ids from Chrome, Firefox and Safari', () => {
  assert.deepEqual(parseGamepadId('Xbox 360 Controller (STANDARD GAMEPAD Vendor: 045e Product: 028e)'),
    { name: 'Xbox 360 Controller', vendorId: '045e', productId: '028e' });
  assert.deepEqual(parseGamepadId('45e-28e-Xbox 360 Wired Controller'),
    { name: 'Xbox 360 Wired Controller', vendorId: '045e', productId: '028e' });
  assert.deepEqual(parseGamepadId('Xbox 360 Controller (XInput STANDARD GAMEPAD)'), { name: 'Xbox 360 Controller' });
  assert.deepEqual(parseGamepadId('DualSense Wireless Controller'), { name: 'DualSense Wireless Controller' });
});

test('a saved model key in words', () => {
  assert.equal(describeKey('1209:4f54'), 'EdgeTX / OpenTX (1209:4f54)');
  assert.equal(describeKey('046d:c262'), 'Logitech (046d:c262)');
  assert.equal(describeKey('abcd:0001'), 'abcd:0001');
  assert.equal(describeKey('Some Pad'), 'Some Pad');
});

test('guesses controller type and vendor', () => {
  const pad = (id: string, mapping = '') => describeController({ id, index: 0, mapping, axes: 4, buttons: 16 });
  assert.deepEqual([pad('xinput', 'standard').name, pad('xinput', 'standard').type], [null, 'gamepad']);
  const radio = pad('RadioMaster TX16S Joystick (Vendor: 1209 Product: 4f54)');
  assert.equal(radio.type, 'radio');
  assert.equal(radio.name, 'RadioMaster TX16S Joystick');
  assert.equal(pad('0483-5710-Joystick').type, 'radio'); // by vendor; generic name
  assert.equal(pad('0483-5710-Joystick').name, null);
  assert.equal(pad('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)', 'standard').vendor, 'Sony');
  assert.equal(pad('T.16000M (Vendor: 044f Product: b10a)').type, 'flightstick');
  assert.equal(pad('Saitek Pro Flight Rudder Pedals (Vendor: 06a3 Product: 0763)').type, 'yoke');
  assert.equal(pad('G920 Driving Force Racing Wheel (Vendor: 046d Product: c262)').type, 'wheel');
  assert.equal(pad('Logitech G29 Driving Force Racing Wheel').type, 'wheel');
  // A Switch Pro controller over Bluetooth (Firefox's id): named by its ids, not "Wireless Gamepad".
  const pro = pad('057e-2009-Wireless Gamepad');
  assert.deepEqual([pro.name, pro.vendor, pro.type], ['Switch Pro Controller', 'Nintendo', 'gamepad']);
  assert.equal(describeKey('057e:2009'), 'Switch Pro Controller (057e:2009)');
  assert.equal(pad('Wireless Gamepad').name, null);
  assert.equal(pad('Some Pad', 'standard').type, 'gamepad');
  assert.equal(pad('Mystery Device').type, null);
  assert.equal(pad('Generic   USB  Joystick').name, null);
});

test('recognises a radio over Bluetooth and USB by its ids', () => {
  const pad = (id: string) => describeController({ id, index: 0, mapping: '', axes: 8, buttons: 32 });
  const bt = pad('e502-bbab-Unknown Gamepad');
  assert.deepEqual([bt.type, bt.name, bt.vendor], ['radio', null, 'ESP32 Bluetooth']);
  const usb = pad('1209-4f54-Radiomaster Pocket Joystick');
  assert.deepEqual([usb.type, usb.name, usb.vendor], ['radio', 'Radiomaster Pocket Joystick', 'EdgeTX / OpenTX']);
  const e8 = pad('0483-5710-EMAXJoystick');
  assert.deepEqual([e8.type, e8.name, e8.vendor], ['radio', 'EMAXJoystick', 'EdgeTX / OpenTX']);
  assert.deepEqual([pad('2ca3-1020-DJI RC').type, pad('2ca3-1020-DJI RC').vendor], ['radio', 'DJI']);
});

test('a radio relayed by a drone flight controller is named after the firmware', () => {
  const info = describeController({ id: '0483-3256-Betaflight STM32F411', index: 0, mapping: '', axes: 8, buttons: 0 });
  assert.equal(info.type, 'radio');
  assert.equal(info.name, null);
  assert.deepEqual(info.relay, { firmware: 'Betaflight', board: 'STM32F411' });
});

test('reads aux controls only when bound: levers 0..1, switches by position', () => {
  const stick = { channel: 0, rest: 0, min: -1, max: 1, sign: 1 as const };
  const sticks = { roll: stick, pitch: stick, yaw: stick, throttle: stick };
  assert.equal(readControls([0, 0, 0], sticks).aux, undefined);
  const mapping = {
    ...sticks,
    flaps: { channel: 1, rest: -1, min: -1, max: 1, sign: 1 as const },
    flightMode: { channel: 2, rest: -1, min: -1, max: 1, sign: 1 as const },
  };
  assert.deepEqual(readControls([0, 0, -1], mapping).aux, { flaps: 0.5, flightMode: 0 });
  assert.deepEqual(readControls([0, 1, 0], mapping).aux, { flaps: 1, flightMode: 1 });
  assert.deepEqual(readControls([0, -1, 1], mapping).aux, { flaps: 0, flightMode: 2 });
  assert.deepEqual(readControls([0, -1, 0.9], { ...mapping, flightMode: { ...mapping.flightMode, sign: -1 } }).aux,
    { flaps: 0, flightMode: 0 });
});

test('the stall measure: low in cruise, past 1 when the stick is held back at low power', () => {
  for (const a of AIRCRAFT.filter((a) => a.flight?.model === 'airplane')) {
    const k = Math.sqrt(a.span / 1.4);
    const cruise = createFlightModel(a.flight!);
    Object.assign(cruise.state, { position: [0, 300 * k, 0], velocity: [0, 0, 16 * k], onGround: false });
    run(cruise, { throttle: 0.6 }, 1);
    assert.ok(cruise.state.stall! < 0.7, `${a.id} cruise ${cruise.state.stall}`);
    const pulled = createFlightModel(a.flight!);
    Object.assign(pulled.state, { position: [0, 300 * k, 0], velocity: [0, 0, 16 * k], onGround: false });
    let most = 0;
    for (let i = 0; i < 8 * k * 240; i++) { pulled.step({ ...NEUTRAL, throttle: 0.2, pitch: 1 }, 1 / 240, FLAT_WORLD); most = Math.max(most, pulled.state.stall!); }
    assert.ok(most >= 1, `${a.id} pulled ${most}`);
  }
});

test('the stall warning comes on near the stall, goes off a little lower, never on the ground', () => {
  const s = { ...createFlightModel(AIRCRAFT[0].flight!).state, onGround: false, crashed: false };
  assert.equal(stallWarning({ ...s, stall: 0.84 }, false), false);
  assert.equal(stallWarning({ ...s, stall: 0.86 }, false), true);
  assert.equal(stallWarning({ ...s, stall: 0.82 }, true), true); // stays on
  assert.equal(stallWarning({ ...s, stall: 0.78 }, true), false);
  assert.equal(stallWarning({ ...s, stall: 1.2, onGround: true }, false), false);
});

test('flaps: more lift and more drag at the same speed, and a lower stall speed', () => {
  const after = (flaps: number, speed: number) => {
    const m = new ComponentAirplane(TOURER);
    Object.assign(m.state, { position: [0, 500, 0], velocity: [0, 0, speed], onGround: false });
    for (let i = 0; i < 60; i++) m.step({ ...idle, aux: { flaps } }, 1 / 240, FLAT_WORLD);
    return m.state;
  };
  const clean = after(0, 35), down = after(1, 35);
  assert.ok(down.velocity[1] > clean.velocity[1] + 0.5, `lift ${down.velocity[1]} vs ${clean.velocity[1]}`);
  assert.ok(down.velocity[2] < clean.velocity[2] - 0.05, `drag ${down.velocity[2]} vs ${clean.velocity[2]}`);
  // The slowest level flight: pulled to just below the stall, how fast the plane sinks.
  const sink = (flaps: number) => {
    const m = new ComponentAirplane(TOURER);
    Object.assign(m.state, { position: [0, 500, 0], velocity: [0, 0, 22], onGround: false });
    for (let i = 0; i < 240; i++) m.step({ ...idle, aux: { flaps } }, 1 / 240, FLAT_WORLD);
    return m.state.velocity[1];
  };
  assert.ok(sink(1) > sink(0) + 1, `sink at 22 m/s: flaps ${sink(1)}, clean ${sink(0)}`);
});

test('moving parts follow the controls, and the prop turns with power', () => {
  const m = new ComponentAirplane(CADET);
  run(m, { roll: 1, pitch: 1, yaw: 1, throttle: 0.5 }, 0.5);
  const p = m.state.parts!;
  assert.ok(p.aileronRight < 0 && p.aileronLeft > 0, 'right roll: right aileron up');
  assert.ok(p.elevator < 0, 'nose up: elevator up');
  assert.ok(p.rudder < 0, 'nose right: trailing edge right');
  assert.ok(p.prop !== 0 && Math.abs(p.prop) < 2 * Math.PI);
});

test('dual rates and expo, as a radio: less throw at full stick, gentler near the centre', () => {
  assert.equal(shapeStick(1, { rate: 0.6, expo: 0.3 }), 0.6);
  assert.equal(shapeStick(-0.5, { rate: 1, expo: 0 }), -0.5);
  assert.ok(shapeStick(0.2, { rate: 1, expo: 0.5 }) < 0.11);
  const full = new ComponentAirplane(CADET), low = new ComponentAirplane(CADET);
  low.stickRates = { ...FULL_THROWS, roll: { rate: 0.5, expo: 0 } };
  run(full, { roll: 1 }, 0.1);
  run(low, { roll: 1 }, 0.1);
  assert.ok(Math.abs(low.state.parts!.aileronLeft - full.state.parts!.aileronLeft / 2) < 1e-9, 'half the aileron');
  assert.equal(low.state.parts!.elevator, full.state.parts!.elevator);
});

test('only airplanes with flaps on the wing have flaps', () => {
  const flight = (id: string) => AIRCRAFT.find((a) => a.id === id)!.flight!;
  assert.equal(hasFlaps(flight('tourer')), !!TOURER.wing.flap);
  assert.equal(hasFlaps(flight('whoop')), false);
  assert.ok(AIRCRAFT.some((a) => a.flight && hasFlaps(a.flight)), 'some aircraft has flaps');
});

test('race settings: the track\'s guide and the ghost by default; saved values kept, bad ones dropped', () => {
  assert.equal(defaultProfile().raceGuide, 'track');
  assert.equal(defaultProfile().raceGhost, true);
  const saved = migrateProfile({ ...defaultProfile(), raceGuide: 'off', raceGhost: false });
  assert.deepEqual([saved.raceGuide, saved.raceGhost], ['off', false]);
  const bad = migrateProfile({ ...defaultProfile(), raceGuide: 'sideways', raceGhost: 'no' });
  assert.deepEqual([bad.raceGuide, bad.raceGhost], ['track', true]);
});

test('each aircraft has a start spot kind: RC or full-size airplane or helicopter, or drone', () => {
  const kinds = Object.fromEntries(AIRCRAFT.map((a) => [a.id, spotKindOf(a)]));
  assert.deepEqual(kinds, {
    cadet: 'rcAirplane', kestrel: 'rcAirplane', tourer: 'airplane', floatplane: 'airplane',
    heliTrainer: 'rcHelicopter', heliPiston: 'helicopter', whoop: 'drone', racer: 'drone',
  });
  for (const a of AIRCRAFT) assert.equal(a.scale === 'fullSize', Boolean(a.flight?.look.cockpit.cabin), `${a.id}: full size has a cabin`);
});

test('a full-size aircraft starts in the cockpit and has no ground view; RC ones keep theirs', () => {
  const views = Object.fromEntries(AIRCRAFT.map((a) => [a.id, [startViewOf(a), ...viewsOf(a)].join(' ')]));
  assert.equal(views.tourer, 'cockpit cockpit chase');
  assert.equal(views.heliPiston, 'cockpit cockpit chase');
  assert.equal(views.cadet, 'ground ground cockpit onboard chase');
  for (const a of AIRCRAFT) {
    const rcModel = a.scale === 'rc' && a.category !== 'drone';
    assert.equal(viewsOf(a).includes('onboard'), rcModel, `${a.id}: the onboard camera is an RC airplane's or helicopter's`);
  }
  assert.equal(views.whoop.split(' ')[0], 'cockpit', 'drones still start through their camera');
});
