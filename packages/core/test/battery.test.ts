import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFlightModel, WHOOP, cadetSpec, TOURER } from '../src/aircraft.ts';
import { SPORT_450 } from '../src/helicopters.ts';
import { NEUTRAL } from '../src/input.ts';
import { migrateProfile, defaultProfile, selectRealism, realismOf, REALISM_PRESETS } from '../src/profile.ts';
import { FLAT_WORLD } from '../src/world.ts';
import { FULL_CELL } from '../src/propulsion.ts';

const CADET = cadetSpec();

test('each realism preset sets wind, flight time and the cold start', () => {
  const profile = defaultProfile();
  assert.equal(realismOf(profile), 'relaxed');
  selectRealism(profile, 'realistic');
  assert.deepEqual([profile.wind, profile.realBattery, profile.coldStart], ['gusty', true, true]);
  assert.equal(realismOf(profile), 'realistic');
  selectRealism(profile, 'relaxed');
  assert.deepEqual([profile.wind, profile.realBattery, profile.coldStart], ['off', false, false]);
  assert.equal(realismOf(profile), 'relaxed');
});

test('changing a setting of a preset makes it custom, changing it back or choosing one again ends that', () => {
  const profile = defaultProfile();
  const changes = { wind: 'light', realBattery: false, coldStart: false } as const;
  for (const key of Object.keys(REALISM_PRESETS.realistic) as (keyof typeof changes)[]) {
    selectRealism(profile, 'realistic');
    Object.assign(profile, { [key]: changes[key] });
    assert.equal(realismOf(profile), 'custom', key);
    Object.assign(profile, { [key]: REALISM_PRESETS.realistic[key] });
    assert.equal(realismOf(profile), 'realistic', key);
  }
  profile.wind = 'light';
  const saved = migrateProfile(JSON.parse(JSON.stringify(profile)));
  assert.equal(realismOf(saved), 'custom');
  assert.equal(saved.coldStart, true);
  selectRealism(saved, 'realistic');
  assert.equal(saved.wind, 'gusty');
});

test('unlimited flight time keeps pack sag under load', () => {
  for (const finite of [false, true]) {
    const m = createFlightModel({ model: 'quad', spec: WHOOP }, finite);
    m.reset([0, 0, 0], 0, { agl: 50 });
    for (let i = 0; i < 60; i++) m.step({ ...NEUTRAL, throttle: 0.8 }, 1 / 240, FLAT_WORLD);
    const power = m.state.power!;
    assert.ok(power.volts > 0 && power.volts < FULL_CELL * WHOOP.battery.cells);
    assert.equal(power.charge < 1, finite);
    m.reset([0, 0, 0], 0);
    assert.equal(m.state.power!.charge, 1);
  }
});

const charge = (battery: boolean, flight: Parameters<typeof createFlightModel>[0], seconds: number, throttle: number) => {
  const m = createFlightModel(flight, battery);
  m.reset([0, 0, 0], 0, { agl: 50, speed: flight.model === 'airplane' ? 15 : 0 });
  for (let i = 0; i < seconds * 120; i++) m.step({ ...NEUTRAL, throttle }, 1 / 120, FLAT_WORLD);
  return m.state.power!.charge;
};

test('the battery runs down only when the player chooses it; in minutes on a drone', () => {
  assert.equal(charge(false, { model: 'quad', spec: WHOOP }, 60, 0.5), 1, 'unlimited by default');
  const whoop = charge(true, { model: 'quad', spec: WHOOP }, 60, 0.5);
  assert.ok(whoop < 0.9 && whoop > 0.5, `a minute of a whoop: ${whoop}`);
  assert.ok(charge(true, { model: 'airplane', spec: CADET }, 60, 0.6) < 1, 'an airplane too');
  assert.equal(defaultProfile().realBattery, false);
  assert.equal(migrateProfile({ version: 2, realBattery: true }).realBattery, true);
});

test('an empty battery gives nothing more: the motor stops, on a drone all four at once, and what flew comes down', () => {
  const small = <T extends { capacity?: number }>(b: T): T => ({ ...b, capacity: 8 });
  const heli = SPORT_450;
  const crafts: Record<string, Parameters<typeof createFlightModel>[0]> = {
    whoop: { model: 'quad', spec: { ...WHOOP, battery: small(WHOOP.battery) } },
    cadet: { model: 'airplane', spec: { ...CADET, battery: small(CADET.battery!) } },
    helicopter: { model: 'heli', spec: { ...heli, drive: heli.drive.kind === 'electric' ? { ...heli.drive, battery: small(heli.drive.battery) } : heli.drive } },
  };
  for (const [name, flight] of Object.entries(crafts)) {
    const m = createFlightModel(flight, true), fly = (seconds: number, until = () => false) => {
      for (let i = 0; i < seconds * 240 && !until(); i++) m.step({ ...NEUTRAL, throttle: 0.9 }, 1 / 240, FLAT_WORLD);
    };
    m.assist = 'trainer';
    m.reset([0, 0, 0], 0, { agl: 60, speed: flight.model === 'airplane' ? 15 : 0 });
    const power = m.state.power!;
    fly(60, () => power.charge === 0);
    assert.equal(power.charge, 0, name);
    fly(0.5);
    const high = m.state.position[1];
    for (let i = 0; i < 240 * 40 && !m.state.crashed && !m.state.onGround; i++) {
      fly(1 / 240);
      assert.deepEqual([power.amps, power.charge], [0, 0], name);
    }
    assert.ok(m.state.position[1] < high - 30, `${name}: from ${high.toFixed(0)} m to ${m.state.position[1].toFixed(0)}`);
    m.reset([0, 0, 0]);
    assert.equal(m.state.power!.charge, 1, `${name}: a full one after a reset`);
  }
});

test('the tourer burns its fuel in the realistic setting, about 40 L an hour at full power, and stops dry', () => {
  const fuel = (battery: boolean, seconds: number) => {
    const m = createFlightModel({ model: 'airplane', spec: TOURER }, battery);
    m.reset([0, 0, 0], 0, { agl: 500, speed: 50 });
    for (let i = 0; i < seconds * 120; i++) m.step({ ...NEUTRAL, throttle: 1 }, 1 / 120, FLAT_WORLD);
    return m;
  };
  assert.equal(fuel(false, 10).state.power!.fuel, undefined, 'not counted by default');
  const burnt = (1 - fuel(true, 60).state.power!.fuel!) * 200 * 60; // litres an hour
  assert.ok(burnt > 30 && burnt < 45, `${burnt} L/h`);
  const dry = createFlightModel({ model: 'airplane', spec: { ...TOURER, motor: { ...TOURER.motor, piston: { ...(TOURER.motor as { piston: object }).piston, fuel: 0.05 } } } as typeof TOURER }, true);
  dry.reset([0, 0, 0], 0, { agl: 500, speed: 50 });
  for (let i = 0; i < 20 * 120; i++) dry.step({ ...NEUTRAL, throttle: 1 }, 1 / 120, FLAT_WORLD);
  assert.equal(dry.state.power!.fuel, 0);
  assert.ok(dry.state.power!.rpm < 2000, `windmilling at ${dry.state.power!.rpm} rpm`);
  dry.reset([0, 0, 0], 0);
  assert.equal(dry.state.power!.fuel, 1, 'a fresh flight refills the tank');
});
