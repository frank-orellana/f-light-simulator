import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calibrationKey, calibrationModel, cloudProfile, guestProfile, migrateProfile, profileForDevice, defaultProfile, type ControllerProfile, type Profile } from '../src/profile.ts';
import { mergeForSave, mergeProfile } from '../src/profileMerge.ts';
import { recordRaceResult, recordTutorialCompletion } from '../src/progress.ts';

const radioCalibrated: ControllerProfile = {
  type: 'radio',
  name: 'Pocket',
  mapping: {
    roll: { channel: 0, rest: 0, min: -1, max: 1, sign: 1 },
    pitch: { channel: 1, rest: 0, min: -1, max: 1, sign: 1 },
    yaw: { channel: 2, rest: 0, min: -1, max: 1, sign: 1 },
    throttle: { channel: 3, rest: -1, min: -1, max: 1, sign: 1 },
  },
};

const gamepadCalibrated: ControllerProfile = {
  type: 'gamepad',
  name: 'Xbox Pad',
  mapping: {
    roll: { channel: 2, rest: 0, min: -1, max: 1, sign: 1 },
  },
};

test('2-way guest sign-in merges progress monotonically, unions controllers/setups, and dismisses welcome', () => {
  const guestBase = defaultProfile();
  const guestRace = recordRaceResult(guestBase.progress, 'town|whoop75|acro', { lap: 18.4, time: 58.2, now: 1000 });
  const guestTut = recordTutorialCompletion(guestRace.progress, 'rc-plane-controls', { score: 90, elapsed: 40, now: 1100 });
  const guest: Profile = {
    ...guestBase,
    updatedAt: 2000,
    language: 'es',
    showWelcome: false,
    controllers: { '1209:4f54': radioCalibrated },
    setups: { whoop75: { cameraTilt: 30 } },
    progress: guestTut.progress,
  };

  const remoteBase = defaultProfile();
  const remoteRace = recordRaceResult(remoteBase.progress, 'town|whoop75|acro', { lap: 19.1, time: 55.0, now: 1500 });
  const remoteTut = recordTutorialCompletion(remoteRace.progress, 'rc-plane-turns', { score: 85, elapsed: 50, now: 1600 });
  const remote: Profile = {
    ...remoteBase,
    updatedAt: 5000, // remote is newer overall
    language: 'en',
    showWelcome: true,
    soundVolume: 0.4,
    controllers: { '045e:02ea': gamepadCalibrated },
    setups: { whoop75: { cameraFov: 100 }, cadet: { autoBrake: true } },
    progress: remoteTut.progress,
  };

  const merged = mergeProfile(guest, remote);

  // Progress: fastest lap from guest (18.4), fastest race from remote (55.0), both tutorials kept!
  assert.equal(merged.progress.races?.['town|whoop75|acro']?.bestLap, 18.4);
  assert.equal(merged.progress.races?.['town|whoop75|acro']?.bestTime, 55.0);
  assert.ok(merged.progress.tutorials['rc-plane-controls']?.completedAt);
  assert.ok(merged.progress.tutorials['rc-plane-turns']?.completedAt);

  // Controllers & setups: union across both sides, and whoop75 merges distinct setup fields!
  assert.deepEqual(Object.keys(merged.controllers).sort(), ['045e:02ea', '1209:4f54']);
  assert.deepEqual(merged.setups.whoop75, { cameraTilt: 30, cameraFov: 100 });
  assert.deepEqual(merged.setups.cadet, { autoBrake: true });

  // Scalar preferences: newer remote wins, except showWelcome stays dismissed once dismissed anywhere
  assert.equal(merged.language, 'en');
  assert.equal(merged.soundVolume, 0.4);
  assert.equal(merged.showWelcome, false);
  assert.equal(merged.updatedAt, 5000);
});

test('2-way merge prefers calibrated controller over uncalibrated placeholder even if uncalibrated is newer', () => {
  const local: Profile = {
    ...defaultProfile(),
    updatedAt: 1000,
    controllers: { '1209:4f54': radioCalibrated },
  };
  const remote: Profile = {
    ...defaultProfile(),
    updatedAt: 9000,
    controllers: { '1209:4f54': { type: 'radio', name: 'Pocket' } },
  };
  const merged = mergeProfile(local, remote);
  assert.ok(merged.controllers['1209:4f54']?.mapping?.roll);
});

test('3-way offline merge preserves independent edits on two devices and honors deletions', () => {
  const base: Profile = {
    ...defaultProfile(),
    updatedAt: 1000,
    soundVolume: 0.7,
    controllers: {
      '1209:4f54': radioCalibrated,
      '045e:02ea': gamepadCalibrated,
    },
    setups: {
      whoop75: { cameraTilt: 25, cameraFov: 95 },
      cadet: { autoBrake: false },
    },
  };

  // Device A (older): lowers soundVolume, deletes Xbox pad, tweaks graphics shadows, changes whoop cameraTilt
  const deviceA: Profile = {
    ...structuredClone(base),
    updatedAt: 2000,
    soundVolume: 0.3,
    graphics: { ...base.graphics, shadows: 'all' },
    controllers: { '1209:4f54': radioCalibrated },
    setups: { whoop75: { cameraTilt: 35, cameraFov: 95 }, cadet: { autoBrake: false } },
  };

  // Device B (newer): switches language to es, changes lookMode, tweaks graphics fov, changes whoop cameraFov, deletes cadet setup
  const deviceB: Profile = {
    ...structuredClone(base),
    updatedAt: 3000,
    language: 'es',
    lookMode: 'stay',
    graphics: { ...base.graphics, fov: { ...base.graphics.fov, chase: 105 } },
    setups: { whoop75: { cameraTilt: 25, cameraFov: 110 } },
  };

  const merged = mergeProfile(deviceA, deviceB, { base, now: 4000 });

  // Independent scalar & nested edits from BOTH devices survive!
  assert.equal(merged.soundVolume, 0.3);
  assert.equal(merged.language, 'es');
  assert.equal(merged.lookMode, 'stay');
  assert.equal(merged.graphics.shadows, 'all');
  assert.equal(merged.graphics.fov.chase, base.graphics.fov.chase);

  // Deletions from each side are honored when the other side didn't edit that entry!
  assert.deepEqual(Object.keys(merged.controllers), ['1209:4f54']);
  assert.equal(merged.setups.cadet, undefined);
  // Independent setup fields on the same aircraft both survive!
  assert.deepEqual(merged.setups.whoop75, { cameraTilt: 35, cameraFov: 110 });
  assert.equal(merged.updatedAt, 4000);
});

test('3-way merge keeps an edited entry if the other device deleted it', () => {
  const base: Profile = {
    ...defaultProfile(),
    updatedAt: 1000,
    controllers: { '1209:4f54': radioCalibrated },
  };
  const deletedLocally: Profile = { ...structuredClone(base), updatedAt: 3000, controllers: {} };
  const editedRemotely: Profile = {
    ...structuredClone(base),
    updatedAt: 2000,
    controllers: { '1209:4f54': { ...radioCalibrated, name: 'My Pocket' } },
  };

  const merged = mergeProfile(deletedLocally, editedRemotely, { base });
  assert.equal(merged.controllers['1209:4f54']?.name, 'My Pocket');
});

test('cloud layouts stay separate, device settings stay local and opt-out wins offline', () => {
  const phone = defaultProfile();
  phone.touch = 'off';
  phone.osd.show = Object.fromEntries(Object.entries(phone.osd.show).map(([k, v]) => [k, !v])) as typeof phone.osd.show;
  phone.flight.map = 'phone-map';
  phone.telemetry = false;
  const cloud = cloudProfile(phone, 'phone');
  for (const key of ['graphics', 'flight', 'touch', 'osd']) assert.ok(!(key in cloud));
  const desktop = defaultProfile();
  desktop.updatedAt = 500;
  desktop.graphics.fov.chase = 105;
  const remote = profileForDevice(cloud, 'desktop', desktop);
  const merged = mergeProfile(desktop, remote);
  assert.equal(merged.touch, 'on');
  assert.equal(merged.telemetry, false);
  assert.equal(mergeProfile(phone, desktop).telemetry, false);
  assert.deepEqual(merged.graphics, desktop.graphics);
  assert.deepEqual(merged.flight, desktop.flight);
  const saved = cloudProfile(migrateProfile(cloudProfile(merged, 'desktop')));
  assert.equal(profileForDevice(saved, 'phone', desktop).touch, 'off');
  assert.deepEqual(profileForDevice(saved, 'phone', desktop).osd.show, phone.osd.show);
  assert.equal(profileForDevice(saved, 'desktop', phone).touch, 'on');
  assert.equal(profileForDevice(phone, 'phone', desktop).touch, 'off');
  assert.deepEqual(guestProfile({ ...merged, controllers: { pad: gamepadCalibrated }, language: 'es' }),
    { ...defaultProfile(), graphics: desktop.graphics, flight: desktop.flight, telemetry: false });
});

test('one controller model retains platform, transport and unknown-layout variants after cloud round trip', () => {
  const model = '045e:028e';
  const key = (platform: string, id: string, axes = 4) => calibrationKey(model, platform, id, 'standard', axes, 12);
  const keys = [key('web-windows', 'USB'), key('web-windows', 'Bluetooth'), key('web-linux', 'USB'),
    key('web-linux', 'Pad'), key('web-linux', 'Pad', 6)];
  const a = defaultProfile();
  const b = defaultProfile();
  keys.forEach((k, i) => { (i % 2 ? a : b).controllers[k] = { ...gamepadCalibrated, name: String(i) }; });
  const restored = migrateProfile(cloudProfile(mergeProfile(a, b), 'desktop'));
  assert.equal(Object.keys(restored.controllers).length, keys.length);
  keys.forEach((k, i) => {
    assert.equal(calibrationModel(k), model);
    assert.equal(restored.controllers[k].name, String(i));
  });
});

test('tabs can change separate graphics settings', () => {
  const base = defaultProfile();
  const mine = { ...base, graphics: { ...base.graphics, autoPreset: !base.graphics.autoPreset } };
  const stored = { ...base, graphics: { ...base.graphics, antialias: !base.graphics.antialias } };
  assert.deepEqual(mergeForSave(mine, stored, base).graphics, {
    ...mine.graphics, antialias: stored.graphics.antialias,
  });
});

test('signing out replaces even a profile edited in another tab', () => {
  const base = defaultProfile();
  const stored = { ...base, updatedAt: 200, controllers: { pocket: radioCalibrated } };
  const guest = guestProfile(base);
  assert.deepEqual(mergeForSave(guest, stored, base, 'replace'), guest);
});

test('a tab saving keeps what another tab saved since it loaded', () => {
  const base: Profile = { ...defaultProfile(), updatedAt: 100 };
  // The other tab calibrated a radio and turned the sound down.
  const stored: Profile = { ...base, updatedAt: 200, controllers: { pocket: radioCalibrated }, soundVolume: 0.3 };
  // This tab, still holding base, calibrated a gamepad and changed the stick mode.
  const mine: Profile = { ...base, updatedAt: 300, controllers: { pad: gamepadCalibrated }, stickMode: 1 };
  const saved = mergeForSave(mine, stored, base);
  assert.deepEqual(Object.keys(saved.controllers).sort(), ['pad', 'pocket']);
  assert.equal(saved.soundVolume, 0.3);
  assert.equal(saved.stickMode, 1);
  assert.equal(saved.updatedAt, 300);
});

test('a tab saving with nobody else writing, or nothing stored, writes its own profile', () => {
  const base: Profile = { ...defaultProfile(), updatedAt: 100, controllers: { pocket: radioCalibrated } };
  const mine: Profile = { ...base, updatedAt: 300, controllers: {} };
  assert.deepEqual(mergeForSave(mine, structuredClone(base), base), mine); // its delete stays a delete
  assert.deepEqual(mergeForSave(mine, null, base), mine);
  assert.deepEqual(mergeForSave(mine, base, null), mine);
});

test('a tab saving keeps its own deletes, graphics, layouts and opt-in against older stored values', () => {
  const base: Profile = { ...defaultProfile(), updatedAt: 100, controllers: { pocket: radioCalibrated }, telemetry: false };
  const stored: Profile = { ...base, updatedAt: 200, soundVolume: 0.2 };
  const mine: Profile = {
    ...base, updatedAt: 300, controllers: {}, telemetry: true, showWelcome: !base.showWelcome,
    graphics: { ...base.graphics, antialias: !base.graphics.antialias },
    layoutsByForm: { ...base.layoutsByForm, phone: { mine: true } as never },
  };
  const saved = mergeForSave(mine, stored, base);
  assert.deepEqual(saved.controllers, {});
  assert.equal(saved.telemetry, true);
  assert.equal(saved.showWelcome, mine.showWelcome);
  assert.deepEqual(saved.graphics, mine.graphics);
  assert.deepEqual(saved.layoutsByForm, mine.layoutsByForm);
  assert.equal(saved.soundVolume, 0.2);
});

test('a tab saving takes the other tab\'s layouts and graphics when it changed neither', () => {
  const base: Profile = { ...defaultProfile(), updatedAt: 100 };
  const stored: Profile = {
    ...base, updatedAt: 200, layoutsByForm: { ...base.layoutsByForm, phone: { theirs: true } as never },
    graphics: { ...base.graphics, antialias: !base.graphics.antialias },
  };
  const mine: Profile = { ...base, updatedAt: 300, stickMode: 3 };
  const saved = mergeForSave(mine, stored, base);
  assert.deepEqual(saved.layoutsByForm, stored.layoutsByForm);
  assert.deepEqual(saved.graphics, stored.graphics);
  assert.equal(saved.stickMode, 3);
});

test('migrateProfile drops unknown fields on v1 and v2 and skips null or non-object entries', () => {
  const v2 = migrateProfile({
    version: 2,
    extra: 'drop-me',
    language: 'es',
    updatedAt: 123.9,
    flight: { aircraft: 'tourer', mode: 'race', map: 'marshfield', bogus: true },
    controllers: {
      good: radioCalibrated,
      badNull: null,
      badArr: [],
      badStr: 'oops',
    },
    layoutsByForm: {
      phone: { touch: 'off', osd: {} },
      tablet: null,
      desktop: [],
    },
  });
  assert.equal('extra' in v2, false);
  assert.equal('bogus' in v2.flight, false);
  const levelOf = (level: unknown) => migrateProfile({ version: 2, flight: { aircraft: 'tourer', mode: 'mission', level } }).flight.level;
  assert.deepEqual([levelOf(3), levelOf(0), levelOf('2')], [3, undefined, undefined]);
  assert.equal(v2.updatedAt, 123);
  assert.deepEqual(Object.keys(v2.controllers), ['good']);
  assert.deepEqual(Object.keys(v2.layoutsByForm ?? {}), ['phone']);

  const v1 = migrateProfile({
    version: 1,
    unknownV1: 42,
    mappings: {
      good: radioCalibrated.mapping,
      badNull: null,
      badNum: 7,
    },
  });
  assert.equal('unknownV1' in v1, false);
  assert.equal('mappings' in v1, false);
  assert.deepEqual(Object.keys(v1.controllers), ['good']);
});
