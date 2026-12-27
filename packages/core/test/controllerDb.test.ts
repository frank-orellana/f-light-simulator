import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inputsOf, validateDb, validateInput, validateLayout, validateMapping, emptyDb, slug, type ControllerDb, type BrowserMapping } from '../src/controllers/db.ts';
import { SEED_DB } from '../src/controllers/seed.ts';
import { SHIPPED_DB } from '../src/controllers/shipped.ts';
import { systemFromSummary, systemFromUserAgent, describeSystem } from '../src/controllers/system.ts';
import { bestLayout, matchLayouts, controlsFromMapping, channelNames, issuesFor, guessBinding, type PadSeen } from '../src/controllers/match.ts';
import { controllerSvg } from '../src/controllers/drawing.ts';
import { readSwitch } from '../src/input.ts';

const EDGE_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0';
const FIREFOX_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0';
const QUEST = 'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/40.1.0.0 SamsungBrowser/4.0 Chrome/138.0.0.0 VR Safari/537.36';
const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-G998B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
const IOS_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0 Mobile/15E148 Safari/604.1';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

test('the seed is a valid database, and only guessed or looked up', () => {
  const r = validateDb(SEED_DB, { seed: true });
  assert.ok(r.ok, r.ok ? '' : r.error);
  const statuses = new Set([...SEED_DB.models, ...SEED_DB.inputs, ...SEED_DB.layouts, ...SEED_DB.mappings, ...SEED_DB.issues].map((f) => f.status));
  assert.deepEqual([...statuses].filter((s) => s !== 'guessed' && s !== 'looked_up'), []);
  for (const i of SEED_DB.inputs) for (const a of i.actions) assert.ok(a.status === 'guessed' || a.status === 'looked_up', i.id);
});

test('the seed covers the owner\'s controllers, each with a source on every fact', () => {
  const ids = SEED_DB.models.map((m) => m.id);
  for (const id of ['radiomaster-pocket', 'thrustmaster-tflight-hotas-one', 'nintendo-switch-pro', 'nintendo-joy-con-l',
    'nintendo-joy-con-r', 'nintendo-joy-con-pair', 'emax-e8', 'meta-quest-3-touch-plus-left', 'meta-quest-3-touch-plus-right']) {
    assert.ok(ids.includes(id), id);
    assert.ok(SEED_DB.layouts.some((c) => c.modelId === id), `${id} has a layout`);
    assert.ok(inputsOf(SEED_DB, id).length >= 4, `${id} has inputs`);
  }
  for (const f of [...SEED_DB.models, ...SEED_DB.inputs, ...SEED_DB.layouts, ...SEED_DB.mappings, ...SEED_DB.issues]) {
    assert.ok(f.sources.length > 0, `${f.id} has a source`);
    assert.equal(f.editedBy, 'seed');
  }
  const sa = SEED_DB.inputs.find((i) => i.id === 'radiomaster-pocket/sa')!;
  assert.equal(sa.positions, 2);
  assert.equal(SEED_DB.inputs.find((i) => i.id === 'radiomaster-pocket/sb')!.positions, 3);
});

test('the shipped export starts valid', () => {
  assert.ok(validateDb(SHIPPED_DB).ok);
});

test('any Xbox-style pad in Firefox on Windows gets the generic entry, with every usual control', () => {
  const pad = { key: 'xinput', id: 'xinput', standard: true, axes: 4, buttons: 17 };
  const best = bestLayout(SEED_DB, pad, systemFromUserAgent(FIREFOX_WIN))!;
  assert.equal(best.model.id, 'xinput-gamepad');
  assert.equal(best.quality, 'exact');
  assert.deepEqual(best.mapping.channels.map((c) => c.channel), Array.from({ length: 20 }, (_, i) => i));
  const m = controlsFromMapping(SEED_DB, best.mapping, 2);
  assert.deepEqual([m.yaw?.channel, m.throttle?.channel, m.throttle?.sign, m.roll?.channel, m.pitch?.channel], [0, 1, -1, 2, 3]);
});

// The browser lays a standard gamepad out the same whatever its make (W3C: up and left are -1), so
// here a wrong sign is a fault for certain. The other tests name the axis, not its way.
test('no known setup of a standard gamepad flies upside down or backwards', () => {
  let checked = 0;
  for (const db of [SEED_DB, SHIPPED_DB]) for (const layout of db.mappings.filter((l) => l.when.standard)) {
    const m = controlsFromMapping(db, layout, 2);
    const way = [['yaw', 0, 1], ['throttle', 1, -1], ['roll', 2, 1], ['pitch', 3, 1]] as const;
    for (const [name, channel, sign] of way) {
      if (m[name]?.channel !== channel) continue; // on another input
      assert.equal(m[name].sign, sign, `${layout.id}: ${name} is the wrong way round`);
      checked++;
    }
  }
  assert.ok(checked >= 8, `only ${checked} sticks checked`);
});

/** The looked-up Xbox-style layout, shipped: what the game really ships changes with the owner's own. */
const XBOX_DB = (() => {
  const db = clone(SEED_DB);
  db.mappings = db.mappings.filter((l) => l.layoutId.startsWith('xinput-gamepad/')).map((l) => ({ ...l, status: 'shipped' as const }));
  return db;
})();

test('whatever is shipped, an Xbox controller flies at once in Firefox and Chrome', async () => {
  const { knownSetup } = await import('../src/controllers/defaults.ts');
  for (const [key, agent] of [['xinput', FIREFOX_WIN], ['Xbox One Game Controller (STANDARD GAMEPAD)', EDGE_WIN], ['045e:0b13', EDGE_WIN]] as const) {
    const k = knownSetup(SHIPPED_DB, { key, id: key, standard: true, axes: 4, buttons: 17 }, systemFromUserAgent(agent), 2)!;
    const m = k.profile.mapping!;
    assert.ok(k.flies, key);
    assert.deepEqual([m.yaw?.channel, m.throttle?.channel, m.roll?.channel, m.pitch?.channel], [0, 1, 2, 3], key);
  }
});

test('one controller shipped into the game: replaced, seen as current, taken out, the others left alone', async () => {
  const { gameIsCurrent, mappingIsCurrent, shippedDb, withShippedModel } = await import('../src/controllers/edit.ts');
  const db = clone(SEED_DB), pro = 'nintendo-switch-pro', radio = 'radiomaster-pocket';
  const others = (d: typeof db) => d.mappings.filter((l) => l.layoutId.startsWith(`${radio}/`)).length;
  const game = shippedDb({ ...db, mappings: db.mappings.map((l) => (l.layoutId.startsWith(`${radio}/`) ? { ...l, status: 'shipped' as const } : l)) });
  const mine = { ...db, mappings: db.mappings.map((l) => (l.id === `${pro}/bluetooth/chromium` ? { ...l, status: 'shipped' as const } : l)) };
  assert.ok(!gameIsCurrent(game, mine, pro), 'not in it yet');
  const added = withShippedModel(game, shippedDb(mine), pro);
  assert.ok(gameIsCurrent(added, mine, pro));
  assert.equal(others(added), others(game));
  assert.ok(validateDb(added).ok);
  const button = mine.inputs.find((i) => i.modelId === pro && i.kind === 'button')!;
  const changed = { ...mine, inputs: mine.inputs.map((i) => (i === button ? { ...i, actions: [{ name: 'gear' as const, status: 'guessed' as const, sources: [] }] } : i)) };
  assert.ok(!gameIsCurrent(added, changed, pro), 'an action changed is a change to ship');
  const bluetooth = mine.mappings.find((l) => l.id === `${pro}/bluetooth/chromium`)!;
  assert.ok(mappingIsCurrent(added, bluetooth), 'an action is no change of the layout');
  assert.ok(!mappingIsCurrent(added, { ...bluetooth, channels: bluetooth.channels.slice(1) }));
  assert.ok(!mappingIsCurrent(game, bluetooth), 'not in it at all');
  // Problems shown to players go with their controller; those about none in particular with any.
  const issue = (id: string, modelIds: string[]) => ({ ...mine.issues[0], id, modelIds, status: 'shipped' as const });
  const told = { ...mine, issues: [issue('its', [pro]), issue('any', []), issue('other', [radio])] };
  assert.ok(!gameIsCurrent(added, told, pro));
  const withIssues = withShippedModel(added, shippedDb(told), pro);
  assert.deepEqual(withIssues.issues.map((i) => i.id).sort(), ['any', 'its']);
  assert.ok(gameIsCurrent(withIssues, told, pro));
  assert.deepEqual(withShippedModel(withIssues, shippedDb(mine), pro).issues, [], 'and out again');
  assert.ok(gameIsCurrent(added, { ...mine, inputs: mine.inputs.map((i) => ({ ...i, updatedAt: 9, status: 'tested' as const })) }, pro), 'how sure someone was is none');
  assert.ok(gameIsCurrent(withShippedModel(added, shippedDb(changed), pro), changed, pro));
  const out = withShippedModel(added, shippedDb(db), pro);
  assert.ok(!out.models.some((m) => m.id === pro) && !out.inputs.some((i) => i.modelId === pro) && others(out) === others(game));
});

test('the Xbox-style setup: an "xinput" pad in Firefox flies at once and stays the player\'s to change', async () => {
  const { knownSetup } = await import('../src/controllers/defaults.ts');
  const ff = systemFromUserAgent(FIREFOX_WIN);
  const pad = { key: 'xinput', id: 'xinput', standard: true, axes: 4, buttons: 17 };
  const k = knownSetup(XBOX_DB, pad, ff, 2)!;
  assert.ok(k, 'built into the game, with no server');
  assert.equal(k.match.model.id, 'xinput-gamepad');
  assert.equal(k.match.mapping.status, 'shipped');
  assert.equal(k.match.quality, 'exact');
  assert.equal(k.flies, true, 'configured: no calibration first');
  assert.equal(k.profile.type, 'gamepad');
  const m = k.profile.mapping!;
  assert.deepEqual([m.yaw?.channel, m.throttle?.channel, m.throttle?.sign, m.roll?.channel, m.pitch?.channel], [0, 1, -1, 2, 3]);
  assert.ok((m.roll?.dead ?? 0) > 0, 'a gamepad gets its dead zone');
  assert.equal(k.names.size, 20, 'every channel has its Xbox name');
  // The same as the seed's layout: only its status changed.
  const seed = SEED_DB.mappings.find((l) => l.id === k.match.mapping.id)!;
  assert.deepEqual(k.match.mapping.channels, seed.channels);
  // Remapping: the setup is the player's own copy; changing it leaves the shipped one as it was.
  m.throttle!.channel = 7;
  assert.equal(knownSetup(XBOX_DB, pad, ff, 2)!.profile.mapping!.throttle!.channel, 1);
  // Mode 1 pilots get their own mode, as with any gamepad.
  assert.equal(knownSetup(XBOX_DB, pad, ff, 1)!.profile.mode, 1);
  // Only for Firefox's "xinput": a named Xbox pad, or Chrome, does not get it.
  const named = knownSetup(XBOX_DB, { ...pad, key: '045e:02ea', id: '045e-02ea-Xbox Wireless Controller' }, ff, 2);
  assert.notEqual(named?.match.model.id, 'xinput-gamepad');
  const chrome = knownSetup(XBOX_DB, pad, systemFromUserAgent(EDGE_WIN), 2);
  assert.ok(!chrome || chrome.match.quality !== 'exact', 'another browser is not an exact match');
});

test('any gamepad in the standard layout flies at once, under its own name; what is not one gets no setup', async () => {
  const { knownSetup } = await import('../src/controllers/defaults.ts');
  const edge = systemFromUserAgent(EDGE_WIN);
  const seen = (key: string, id: string, more: Partial<PadSeen> = {}) =>
    knownSetup(XBOX_DB, { key, id, standard: true, axes: 4, buttons: 17, ...more }, edge, 2);
  const xinput = knownSetup(XBOX_DB, { key: 'xinput', id: 'xinput', standard: true, axes: 4, buttons: 17 }, systemFromUserAgent(FIREFOX_WIN), 2)!;
  const dual = seen('054c:0ce6', 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', { buttons: 18 })!;
  assert.equal(dual.template, true);
  assert.equal(dual.flies, true);
  assert.deepEqual(dual.profile, xinput.profile, 'the Xbox-style controls');
  assert.equal(dual.match.model.id, '', 'no other model\'s issues or name');
  assert.ok(dual.names.has(0) && !dual.names.has(4), 'the sticks have a name, but none is told its button is A');
  const xbox = seen('045e:0b13', 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)')!;
  assert.equal(xbox.names.size, 20, 'an Xbox controller has the Xbox names');
  assert.ok(!xinput.template, 'a model the database knows keeps its own');
  assert.equal(seen('054c:0ce6', 'DualSense', { standard: false }), null, 'another order of inputs');
  assert.equal(seen('054c:0ce6', 'DualSense', { buttons: 10 }), null, 'too few buttons');
  assert.equal(seen('057e:2006', 'Joy-Con (L) (STANDARD GAMEPAD Vendor: 057e Product: 2006)'), null, 'one stick');
  assert.equal(seen('046d:c262', 'G920 Driving Force Racing Wheel (STANDARD GAMEPAD Vendor: 046d Product: c262)'), null, 'a wheel');
});

test('validation refuses owner statuses from the seed, tested without who, and broken references', () => {
  const db = clone(SEED_DB);
  db.inputs[0].status = 'tested';
  assert.equal(validateDb(db).ok, false, 'tested needs a Tested record');
  db.inputs[0].tested = { by: 'owner', browser: 'edge 143', os: 'windows', platform: 'web', at: '2026-12-14' };
  assert.ok(validateDb(db).ok);
  assert.equal(validateDb(db, { seed: true }).ok, false, 'the seed never writes tested');

  const broken = clone(SEED_DB);
  broken.mappings[0].channels[0].input = 'radiomaster-pocket/nope';
  const r = validateDb(broken);
  assert.equal(r.ok, false);
  assert.match(r.ok ? '' : r.error, /mapping\.channels\.input/);

  const dup = clone(SEED_DB);
  dup.models.push(clone(dup.models[0]));
  assert.equal(validateDb(dup).ok, false);

  const noUrl = clone(SEED_DB);
  noUrl.models[0].sources = [{ kind: 'web', at: '2026-12-14' }];
  assert.equal(validateDb(noUrl).ok, false, 'a web source needs its address');
});

test('validation keeps only known fields', () => {
  const input = { ...clone(SEED_DB.inputs[0]), extra: 'x', actions: [{ name: 'yaw', status: 'guessed', sources: [], junk: 1 }] };
  const r = validateInput(input);
  assert.ok(r.ok);
  assert.equal('extra' in r.value, false);
  assert.equal('junk' in r.value.actions[0], false);
  assert.equal(validateInput({ ...input, actions: [{ name: 'notAnAction', status: 'guessed', sources: [] }] }).ok, false);
  assert.equal(validateInput({ ...input, id: 'other-model/x' }).ok, false, 'an input id starts with its model id');
  assert.equal(validateInput({ ...input, at: { x: 500, y: 0 } }).ok, false);
});

test('slug makes stable ids', () => {
  assert.equal(slug('RadioMaster Pocket (ELRS)'), 'radiomaster-pocket-elrs');
  assert.deepEqual(emptyDb(), { models: [], inputs: [], layouts: [], mappings: [], issues: [] });
});

test('system from user agent: browser, engine, OS and platform', () => {
  assert.deepEqual(systemFromUserAgent(EDGE_WIN), { browser: 'edge', engine: 'chromium', version: 143, os: 'windows', platform: 'web' });
  assert.deepEqual(systemFromUserAgent(FIREFOX_WIN), { browser: 'firefox', engine: 'gecko', version: 146, os: 'windows', platform: 'web' });
  // A phone's desktop-site mode claims Linux; its touch screen gives it away.
  const desktopSite = 'Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0';
  assert.equal(systemFromUserAgent(desktopSite).os, 'linux');
  assert.equal(systemFromUserAgent(desktopSite, false, 5).os, 'android');
  assert.equal(systemFromUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', false, 5).os, 'ios');
  assert.deepEqual(systemFromUserAgent(QUEST), { browser: 'quest', engine: 'chromium', version: 40, os: 'horizon', platform: 'quest-browser' });
  assert.equal(systemFromUserAgent(QUEST, true).platform, 'webxr');
  assert.equal(systemFromUserAgent(CHROME_ANDROID).os, 'android');
  assert.equal(systemFromUserAgent(IOS_CHROME).engine, 'webkit');
  assert.equal(describeSystem(systemFromUserAgent(EDGE_WIN)), 'edge 143 on windows (web)');
});

test("a saved setup's browser text: the engine and OS a layout matches", () => {
  assert.deepEqual(systemFromSummary('Firefox 162 Windows'), { browser: 'gecko', os: 'windows' });
  assert.deepEqual(systemFromSummary('Edge 159 Android'), { browser: 'chromium', os: 'android' });
  assert.deepEqual(systemFromSummary('Chrome 150 iOS'), { browser: 'webkit', os: 'ios' }, 'iOS browsers are all WebKit');
  assert.deepEqual(systemFromSummary('Safari 18 macOS'), { browser: 'webkit', os: 'macos' });
  assert.equal(systemFromSummary('Other Linux'), null);
  assert.equal(systemFromSummary('Chrome 150 Other'), null);
  assert.equal(systemFromSummary(undefined), null);
});

const pocketUsb: PadSeen = { key: '1209:4f54', id: 'EdgeTX Radio Master Pocket Joystick (Vendor: 1209 Product: 4f54)', standard: false, axes: 8, buttons: 24 };
const switchPro: PadSeen = { key: '057e:2009', id: 'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)', standard: true, axes: 4, buttons: 18 };

test('matching: the model key first, then browser, OS and counts', () => {
  const edge = systemFromUserAgent(EDGE_WIN);
  const best = bestLayout(SEED_DB, pocketUsb, edge)!;
  assert.equal(best.model.id, 'radiomaster-pocket');
  assert.equal(best.mapping.id, 'radiomaster-pocket/usb/classic-chromium-windows');
  assert.equal(best.quality, 'exact');

  const ff = bestLayout(SEED_DB, pocketUsb, systemFromUserAgent(FIREFOX_WIN))!;
  assert.equal(ff.quality, 'close', 'another browser, same counts');
  assert.ok(ff.score < best.score);

  // Another browser and other counts: not this layout at all.
  assert.equal(bestLayout(SEED_DB, { ...pocketUsb, axes: 6 }, systemFromUserAgent(FIREFOX_WIN)), null);
  // Same browser, other counts (Advanced mode): still the model, as a guess.
  assert.equal(bestLayout(SEED_DB, { ...pocketUsb, axes: 6 }, edge)!.quality, 'guess');

  assert.equal(bestLayout(SEED_DB, { ...pocketUsb, key: 'dead:beef' }, edge), null);
  assert.equal(bestLayout(SEED_DB, switchPro, edge)!.model.id, 'nintendo-switch-pro');
  assert.deepEqual(matchLayouts(SEED_DB, pocketUsb, edge, true), [], 'the game only uses shipped mappings');
});

test('a layout becomes a mapping in the pilot\'s stick mode', () => {
  const layout = SEED_DB.mappings.find((l) => l.id === 'nintendo-switch-pro/bluetooth/chromium')!;
  const m2 = controlsFromMapping(SEED_DB, layout, 2);
  assert.equal(m2.throttle?.channel, 1);
  assert.equal(m2.throttle?.sign, -1);
  assert.equal(m2.roll?.channel, 2);
  assert.equal(m2.pitch?.channel, 3);
  assert.equal(m2.yaw?.channel, 0);
  assert.equal(m2.arm?.channel, 4 + 2, 'Y arms');
  assert.equal(m2.reset?.channel, 4 + 10, 'LS resets');
  assert.equal(m2.menu?.channel, 4 + 9, 'plus pauses');
  assert.equal(m2.flightMode?.step, true, 'a button steps through the modes');
  const m1 = controlsFromMapping(SEED_DB, layout, 1);
  assert.equal(m1.throttle?.channel, 3, 'Mode 1: throttle on the right stick');
  assert.equal(m1.pitch?.channel, 1);
});

test('throttleHold and turtle may share a switch; arm and gear do not take one input twice', () => {
  const layout: BrowserMapping = {
    ...clone(SEED_DB.mappings.find((l) => l.id === 'radiomaster-pocket/usb/classic-chromium-windows')!),
    channels: [
      { input: 'radiomaster-pocket/sa', channel: 4, status: 'guessed', sources: [] },
      { input: 'radiomaster-pocket/sd', channel: 5, status: 'guessed', sources: [] },
      { input: 'radiomaster-pocket/sb', channel: 6, status: 'guessed', sources: [] },
      { input: 'radiomaster-pocket/left-y', channel: 2, status: 'guessed', sources: [], rest: -1 },
    ],
  };
  const m = controlsFromMapping(SEED_DB, layout, 2);
  assert.equal(m.arm?.channel, 4);
  assert.equal(m.gear?.channel, 4, 'gear (airplanes) shares SA with arm (drones)');
  assert.equal(m.turtle?.channel, 5);
  assert.equal(m.throttleHold?.channel, 5);
  assert.equal(m.flightMode?.channel, 6);
  assert.equal(m.flightMode?.positions, undefined, 'a 3-position switch for 3 modes');
  assert.equal(m.throttle?.rest, -1, 'a throttle stick rests low');
  assert.equal(m.yaw, undefined, 'no channel for it here');
});

test('guessed bindings: a 2-position switch for a 3-position function uses its ends', () => {
  const sa = SEED_DB.inputs.find((i) => i.id === 'radiomaster-pocket/sa')!;
  const b = guessBinding(sa, { input: sa.id, channel: 5, status: 'guessed', sources: [] }, 'flightMode', false);
  assert.deepEqual(b.positions, [0, 2]);
  assert.equal(readSwitch([0, 0, 0, 0, 0, 1], b, 3), 2);
  assert.equal(readSwitch([0, 0, 0, 0, 0, -1], b, 3), 0);
});

test('channel names: the maker\'s names on the raw channels', () => {
  const layout = SEED_DB.mappings.find((l) => l.id === 'nintendo-switch-pro/bluetooth/chromium')!;
  const names = channelNames(SEED_DB, layout);
  assert.equal(names.get(4), 'B');
  assert.equal(names.get(4 + 9), '+ (plus)');
  assert.equal(names.get(0), 'Left stick (left/right)');
});

test('known issues for a controller here, open ones first', () => {
  const ff = systemFromUserAgent(FIREFOX_WIN);
  const pro = issuesFor(SEED_DB, 'nintendo-switch-pro', ff).map((i) => i.id);
  assert.ok(pro.includes('firefox-switch-pro-bluetooth'));
  assert.ok(pro.includes('firefox-hat-axes'), 'issues for every controller apply too');
  assert.ok(pro.includes('firefox-switch-pro-usb'), 'Firefox 146 is before the fix');
  const later = issuesFor(SEED_DB, 'nintendo-switch-pro', { ...ff, version: 156 }).map((i) => i.id);
  assert.equal(later.includes('firefox-switch-pro-usb'), false, 'fixed in 155');
  const states = issuesFor(SEED_DB, null, ff).map((i) => i.state);
  assert.deepEqual(states, [...states].sort((a, b) => (a === b ? 0 : a === 'open' ? -1 : 1)));
  assert.equal(issuesFor(SEED_DB, 'nintendo-switch-pro', systemFromUserAgent(EDGE_WIN)).some((i) => i.browser === 'firefox'), false);
});

test('the drawing: one mark per input, sticks share one, highlights and unplaced inputs', () => {
  const inputs = inputsOf(SEED_DB, 'radiomaster-pocket');
  const svg = controllerSvg('radio', inputs, { highlight: new Set(['radiomaster-pocket/sa']), selected: 'radiomaster-pocket/sb' });
  assert.match(svg, /^<svg /);
  assert.ok(svg.includes('class="in switch on" data-input="radiomaster-pocket/sa"'));
  assert.ok(svg.includes('class="in switch sel" data-input="radiomaster-pocket/sb"'));
  assert.equal((svg.match(/data-input="radiomaster-pocket\/left-y"/g) ?? []).length, 0, 'the second axis shares the first one\'s mark');
  assert.ok(svg.includes('>SA<'));
  const joy = controllerSvg('gamepad', inputsOf(SEED_DB, 'nintendo-joy-con-l'));
  assert.match(joy, /class="rule"/, 'inputs with no place go in a row underneath');
  assert.equal(controllerSvg('radio', [{ ...inputs[0], label: '<b>' }]).includes('<b>'), false, 'labels are escaped');
  const pro = controllerSvg('gamepad', inputsOf(SEED_DB, 'nintendo-switch-pro'));
  assert.ok(pro.includes('class="dot press" data-input="nintendo-switch-pro/ls"'), 'a stick\'s press is its dot');
  assert.equal((pro.match(/class="in button arrow"/g) ?? []).length, 4, 'the d-pad is four arrows');
  assert.ok(pro.includes('"label">D-pad<') && !pro.includes('"label">D-pad up<'), 'with one label');
  assert.ok(pro.includes('<title>− (minus)</title>') && pro.includes('>−<'), 'short labels, full names in tooltips');
  const boxes = [...pro.matchAll(/<text x="([\d.]+)" y="([\d.]+)" class="label">([^<]*)</g)]
    .map((m) => ({ x0: +m[1] - m[3].length * 1.55, x1: +m[1] + m[3].length * 1.55, y0: +m[2] - 4.5, y1: +m[2] }));
  for (const a of boxes) for (const b of boxes) if (a !== b) assert.ok(!(a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1), 'labels never overlap');
});

test('a database with no mappings matches nothing', () => {
  const db: ControllerDb = emptyDb();
  assert.equal(bestLayout(db, pocketUsb, systemFromUserAgent(EDGE_WIN)), null);
  assert.ok(validateMapping({ id: 'x/y/z', layoutId: 'x/y', when: {}, channels: [], status: 'guessed', sources: [], editedBy: 'owner', updatedAt: 1 }).ok);
});

test('editing: put checks references, remove takes what hangs on it', async () => {
  const { putRecord, removeRecord } = await import('../src/controllers/edit.ts');
  const input = { ...clone(SEED_DB.inputs[0]), id: 'nowhere/x', modelId: 'nowhere' };
  assert.equal(putRecord(SEED_DB, { kind: 'input', value: input }).ok, false, 'no such model');
  const renamed = { ...clone(SEED_DB.models[0]), name: 'Pocket (mine)', editedBy: 'owner' as const };
  const r = putRecord(SEED_DB, { kind: 'model', value: renamed });
  assert.ok(r.ok && r.value.models.find((m) => m.id === renamed.id)!.name === 'Pocket (mine)');
  assert.equal(r.ok && r.value.models.length, SEED_DB.models.length);

  const gone = removeRecord(SEED_DB, 'model', 'radiomaster-pocket');
  assert.equal(gone.db.inputs.some((i) => i.modelId === 'radiomaster-pocket'), false);
  assert.equal(gone.db.mappings.some((l) => l.layoutId.startsWith('radiomaster-pocket/')), false);
  assert.ok(gone.updated.some((e) => e.kind === 'issue'), 'issues lose the model');
  assert.ok(validateDb(gone.db).ok);
  const noInput = removeRecord(SEED_DB, 'input', 'nintendo-switch-pro/b');
  assert.ok(validateDb(noInput.db).ok, 'channels on the removed input go with it');
  assert.equal(noInput.updated.length, 2, 'its Bluetooth and USB mappings');
});

test('seed import never overwrites the owner', async () => {
  const { seedImport } = await import('../src/controllers/edit.ts');
  const first = seedImport(emptyDb(), SEED_DB);
  assert.equal(first.kept, 0);
  assert.equal(first.db.models.length, SEED_DB.models.length);
  const mine = clone(first.db);
  mine.models[0] = { ...mine.models[0], name: 'Mine', editedBy: 'owner' };
  mine.inputs[0] = { ...mine.inputs[0], status: 'tested', editedBy: 'owner', tested: { by: 'owner', browser: 'edge 143', os: 'windows', platform: 'web', at: '2026-12-14' } };
  const again = seedImport(mine, SEED_DB);
  assert.equal(again.kept, 2);
  assert.equal(again.db.models[0].name, 'Mine');
  assert.equal(again.db.inputs[0].status, 'tested');
});

test('one controller\'s seed: its model, inputs, layouts and mappings only', async () => {
  const { seedImport, seedOfModel } = await import('../src/controllers/edit.ts');
  const id = 'meta-quest-3-touch-plus-left';
  const one = seedOfModel(SEED_DB, id);
  assert.deepEqual(one.models.map((m) => m.id), [id]);
  assert.ok(one.inputs.length > 0 && one.inputs.every((i) => i.modelId === id));
  assert.ok(one.mappings.length > 0 && one.layouts.every((c) => c.modelId === id));
  const r = seedImport(emptyDb(), one);
  assert.ok(validateDb(r.db).ok);
  assert.equal(r.db.models.length, 1);
});

test('only shipped mappings, their models and shipped issues go into the game', async () => {
  const { shippedDb } = await import('../src/controllers/edit.ts');
  assert.deepEqual(shippedDb(SEED_DB), emptyDb());
  const db = clone(SEED_DB);
  const l = db.mappings.find((x) => x.id === 'nintendo-switch-pro/bluetooth/chromium')!;
  l.status = 'shipped';
  db.issues.find((i) => i.id === 'firefox-switch-pro-bluetooth')!.status = 'shipped';
  db.issues.find((i) => i.id === 'pocket-ble-eight-channels')!.status = 'shipped';
  db.models[0].image = { mime: 'image/webp', updatedAt: 1 };
  const out = shippedDb(db);
  assert.deepEqual(out.models.map((m) => m.id), ['nintendo-switch-pro']);
  assert.deepEqual(out.issues.map((i) => i.id), ['firefox-switch-pro-bluetooth'], 'the Pocket did not ship');
  assert.ok(out.inputs.every((i) => i.modelId === 'nintendo-switch-pro'));
  assert.ok(validateDb(out).ok);
});

test('issues by Gamepad id key, and where the controller works better', async () => {
  const { betterElsewhere, openIssues } = await import('../src/controllers/defaults.ts');
  const ff = systemFromUserAgent(FIREFOX_WIN);
  const xinput = openIssues(SEED_DB, null, ff, 'xinput').map((i) => i.id);
  assert.ok(xinput.includes('firefox-xinput-no-id'), 'found by its key with no model');
  assert.equal(openIssues(SEED_DB, null, ff, '045e:02ea').some((i) => i.id === 'firefox-xinput-no-id'), false);
  assert.equal(openIssues(SEED_DB, null, ff).some((i) => i.id === 'firefox-xinput-no-id'), false, 'not every controller');
  assert.deepEqual(betterElsewhere(openIssues(SEED_DB, null, ff, 'xinput'), ff), ['chromium'], 'from the trigger issue');
  assert.equal(SEED_DB.issues.find((i) => i.id === 'firefox-xinput-no-id')!.betterIn, undefined, 'a shared id is no reason to change browser');
  // Advice is never for every controller: a radio in Firefox gets none.
  assert.ok(SEED_DB.issues.every((i) => !i.betterIn?.length || i.modelIds.length || i.keys?.length));
  assert.deepEqual(betterElsewhere(openIssues(SEED_DB, null, ff, '1209:4f54'), ff), []);
  const edge = systemFromUserAgent(EDGE_WIN);
  const issues = SEED_DB.issues.filter((i) => i.betterIn?.length);
  assert.deepEqual(betterElsewhere(issues, edge), [], 'never the browser it runs in');
  assert.deepEqual(betterElsewhere([{ ...issues[0], betterIn: ['chromium', 'desktop'] }], { ...edge, platform: 'electron' }), []);
  // An issue about a key stays in the game when its model did not ship.
  const { shippedDb } = await import('../src/controllers/edit.ts');
  const db = clone(SEED_DB);
  db.issues.find((i) => i.id === 'firefox-xinput-no-id')!.status = 'shipped';
  const out = shippedDb(db);
  assert.deepEqual(out.issues.map((i) => [i.id, i.modelIds, i.keys]), [['firefox-xinput-no-id', [], ['xinput']]]);
  assert.ok(validateDb(out).ok);
  assert.equal(validateDb({ ...emptyDb(), issues: [{ ...db.issues[0], betterIn: 'chromium' }] }).ok, false);
});

test('new ids are the name and a random part', async () => {
  const { newId } = await import('../src/controllers/edit.ts');
  assert.match(newId('My Radio!'), /^my-radio-[a-z0-9]{6}$/);
  assert.notEqual(newId('x'), newId('x'));
});

test('capture: which channel moved and what it looks like', async () => {
  const { ChannelWatch } = await import('../src/controllers/capture.ts');
  const w = new ChannelWatch(4);
  const frame = (a: number[], b: number[] = [0, 0]) => w.update([...a, ...b]);
  frame([0, -1, -1, 9 / 7]);
  assert.deepEqual(w.moved(), []);
  // A stick both ways and back: a self-centring stick.
  for (const v of [0.3, 0.9, 0, -0.95, 0]) frame([v, -1, -1, 9 / 7]);
  assert.deepEqual(w.moved(), [0]);
  assert.deepEqual(w.guess(0, 0), { kind: 'stick', selfCentring: true, rest: 0 });
  // A throttle from its low end, left high: a trigger that does not centre.
  for (const v of [-0.5, 0.2, 1]) frame([0, v, -1, 9 / 7]);
  assert.deepEqual(w.guess(1, 1), { kind: 'trigger', selfCentring: false, rest: -1 });
  // A 3-position switch: jumps between -1, 0 and 1.
  for (const v of [-1, 0, 0, 1, 1]) frame([0, -1, v, 9 / 7]);
  assert.deepEqual(w.guess(2, 1), { kind: 'switch', positions: 3, rest: -1 });
  assert.deepEqual(w.guess(3, 9 / 7), { kind: 'hat', rest: 9 / 7 });
  frame([0, -1, -1, 9 / 7], [1, 0]);
  assert.equal(w.guess(4, 1)!.kind, 'button');
  assert.ok(w.moved().includes(4));
  assert.equal(w.atRest([0, -1, -1, 9 / 7, 1, 0]), false);
  assert.equal(w.atRest([0, -1, -1, 9 / 7, 0, 0]), true);
  w.reset();
  w.update([0.5, 0, 0, 0, 0, 0]);
  assert.deepEqual(w.moved(), [], 'after a reset, where things are is the new rest');
});

test('a known setup at runtime: only shipped mappings, flying at once unless a guess', async () => {
  const { knownSetup, openIssues } = await import('../src/controllers/defaults.ts');
  const edge = systemFromUserAgent(EDGE_WIN);
  assert.equal(knownSetup(SEED_DB, switchPro, edge, 2), null, 'nothing shipped yet');
  const db = clone(SEED_DB);
  for (const l of db.mappings) if (l.id === 'nintendo-switch-pro/bluetooth/chromium') l.status = 'shipped';
  const k = knownSetup(db, switchPro, edge, 2)!;
  assert.equal(k.match.model.id, 'nintendo-switch-pro');
  assert.equal(k.profile.type, 'gamepad');
  assert.equal(k.profile.mode, 2);
  assert.equal(k.profile.mapping?.throttle?.channel, 1);
  assert.ok((k.profile.mapping?.roll?.dead ?? 0) > 0, 'a gamepad gets its dead zone');
  assert.equal(k.flies, k.match.quality !== 'guess');
  assert.ok(k.names.size > 0);
  const guess = knownSetup(db, { ...switchPro, axes: 6 }, edge, 2);
  assert.ok(!guess || !guess.flies, 'other counts: only a start for the calibration');
  assert.ok(openIssues(db, null, systemFromUserAgent(FIREFOX_WIN)).every((i) => i.state === 'open'));
});

test('mapping an input to a channel in a layout: one input per channel, one channel per input', async () => {
  const { mapChannel } = await import('../src/controllers/edit.ts');
  const f = (input: string, channel: number, hat?: 'x' | 'y') => ({ input, channel, ...(hat && { hat }), status: 'guessed' as const, sources: [] });
  const start = [f('m/sb', 5), f('m/sc', 6)];
  const a = mapChannel(start, f('m/sa', 5));
  assert.deepEqual(a.replaced, ['m/sb']);
  assert.deepEqual(a.channels.map((c) => `${c.input}@${c.channel}`).sort(), ['m/sa@5', 'm/sc@6']);
  const b = mapChannel(a.channels, f('m/sa', 7));
  assert.deepEqual(b.replaced, []);
  assert.deepEqual(b.channels.map((c) => `${c.input}@${c.channel}`).sort(), ['m/sa@7', 'm/sc@6'], 'mapping again moves it');
  const hat = mapChannel(mapChannel([], f('m/hat', 9, 'x')).channels, f('m/hat', 9, 'y'));
  assert.equal(hat.channels.length, 2, 'a hat keeps both ways');
  assert.equal(start.length, 2, 'the input list is not changed');
});

test('a layout as a game controller file, and a file back as channels for a layout', async () => {
  const { profileFromMapping, channelsFromProfile } = await import('../src/controllers/files.ts');
  const { controllerToFile, readControllerFile } = await import('../src/profile.ts');
  const layout = SEED_DB.mappings.find((l) => l.id === 'nintendo-switch-pro/bluetooth/chromium')!;
  const model = SEED_DB.models.find((m) => m.id === 'nintendo-switch-pro')!;
  for (const mode of [1, 2] as const) {
    const p = profileFromMapping(SEED_DB, layout, model, mode);
    assert.equal(p.type, 'gamepad');
    assert.equal(p.mode, mode);
    const read = readControllerFile(controllerToFile('057e:2009', p), 'x.controller.json')!;
    assert.equal(read.model, '057e:2009');
    const { list, split } = channelsFromProfile(read.controller);
    assert.deepEqual([...split].sort(), ['flaps', 'lookSide', 'lookUp']);
    assert.equal(list.find((c) => c.action === 'throttle')?.channel, 1, `throttle back on its channel in mode ${mode}`);
    assert.ok(list.every((c) => layout.channels.some((f) => f.channel === c.channel)), 'only the layout\'s channels');
  }
});

test('the drawing: an input\'s own short name, and notches for a switch\'s positions', async () => {
  const { controllerSvg, drawnLabel, shortLabel } = await import('../src/controllers/drawing.ts');
  const { validateInput } = await import('../src/controllers/db.ts');
  const base = SEED_DB.inputs.find((i) => i.kind === 'button' && i.at)!;
  const named = { ...base, label: 'Button 5', short: 'X' };
  assert.equal(drawnLabel(named), 'X');
  assert.equal(drawnLabel({ ...named, short: undefined }), 'B5');
  assert.equal(shortLabel('Button B4 (10)'), 'B4 (10)');
  assert.equal(shortLabel('Axis 4'), 'A4');
  assert.equal(shortLabel('Switch SA'), 'SA');
  assert.equal(shortLabel('− (minus)'), '−');
  assert.ok(controllerSvg('gamepad', [named]).includes('class="label">X<'));
  assert.ok(validateInput(named).ok);
  assert.ok(!validateInput({ ...named, short: 'much too long' }).ok, 'a short name is short');
  const sw = { ...base, id: `${base.modelId}/sw`, kind: 'switch' as const, label: 'SA', positions: 3 };
  const svg = controllerSvg('radio', [sw]);
  assert.equal(svg.match(/<line x1/g)?.length, 3, 'three notches');
});

test('the drawing moves with the controller: stick knobs, a lone axis on a track, a lever and a hat', () => {
  const inputs = inputsOf(SEED_DB, 'radiomaster-pocket');
  const still = controllerSvg('radio', inputs);
  const right = inputs.find((i) => i.stick === 'right' && i.axis === 'x')!;
  const up = inputs.find((i) => i.stick === 'right' && i.axis === 'y')!;
  const moved = controllerSvg('radio', inputs, { live: new Map([[right.id, 1], [up.id, -1]]) });
  assert.notEqual(moved, still);
  assert.ok(moved.includes(`cx="${right.at!.x + 8}" cy="${right.at!.y - 8}" r="3"`), 'the knob goes right and up');
  assert.match(moved, /class="shaft"/);
  assert.equal(controllerSvg('radio', inputs, { live: new Map([[right.id, 9]]) }).includes(`cx="${right.at!.x + 8}"`), true, 'clamped to its throw');

  const base = { ...inputs[0], modelId: 'm', order: 0, actions: [], at: { x: 50, y: 50 } };
  const twist = { ...base, id: 'm/twist', label: 'Twist', kind: 'stick' as const, stick: undefined, axis: undefined };
  assert.ok(controllerSvg('flightstick', [twist], { live: new Map([['m/twist', -1]]) }).includes('<rect x="37" y="46" width="26" height="8" rx="4"/><circle cx="41" cy="50"'), 'a lone axis slides along a track');
  const throttle = { ...base, id: 'm/throttle', label: 'Throttle', kind: 'slider' as const };
  assert.ok(controllerSvg('flightstick', [throttle], { live: new Map([['m/throttle', 1]]) }).includes('y="41" width="9" height="4"'), 'full throttle at the top');
  assert.ok(!controllerSvg('flightstick', [throttle]).includes('class="knob"'), 'no knob when nothing is read');
  assert.ok(controllerSvg('flightstick', [throttle]).includes('<style>') && !controllerSvg('flightstick', [throttle], { style: false }).includes('<style>'), 'styles left out for a page that has them');
  const hat = { ...base, id: 'm/hat', label: 'Hat', kind: 'hat' as const };
  assert.ok(controllerSvg('flightstick', [hat], { live: new Map([['m/hat', { x: 0, y: -1 }]]) }).includes('cx="50" cy="45" r="2" class="knob"'), 'the hat shows its way');
});

test('a known HOTAS: its axes stay put in any stick mode, input order decides, a hat needs its way', async () => {
  const { knownSetup } = await import('../src/controllers/defaults.ts');
  const db = clone(SEED_DB);
  const model = 'thrustmaster-tflight-hotas-one';
  const layout = db.mappings.find((l) => l.layoutId.startsWith(`${model}/`))!;
  const fact = (input: string, channel: number, extra: Partial<BrowserMapping['channels'][number]> = {}) =>
    ({ input: `${model}/${input}`, channel, status: 'tested' as const, sources: [], ...extra });
  layout.status = 'shipped';
  layout.when = { axes: 10, buttons: 15 };
  // Mapped in another order than the inputs: the hat first, the VIEW button last.
  layout.channels = [fact('hat', 9, { rest: 9 / 7 }), fact('stick-x', 0), fact('stick-y', 1), fact('throttle', 2, { sign: -1 }), fact('twist', 5), fact('view-button', 20)];
  for (const i of db.inputs) if (i.id === `${model}/hat` || i.id === `${model}/view-button`) i.actions = [{ name: 'view', status: 'guessed', sources: [] }];
  const pad: PadSeen = { key: '044f:b68d', id: 'T.Flight Hotas One', standard: false, axes: 10, buttons: 15 };
  const edge = systemFromUserAgent(EDGE_WIN);
  for (const mode of [1, 2, 3, 4] as const) {
    const m = knownSetup(db, pad, edge, mode)!.profile.mapping!;
    assert.equal(m.pitch?.channel, 1, `mode ${mode}: the stick is still pitch`);
    assert.equal(m.throttle?.channel, 2, `mode ${mode}: the lever is still the throttle`);
    assert.equal(m.yaw?.channel, 5);
  }
  const m = controlsFromMapping(db, layout, 2);
  assert.equal(m.view?.channel, 20, 'a hat with no way is left out, so VIEW gets it');
  layout.channels[0] = fact('hat', 9, { hat: 'y' });
  assert.equal(controlsFromMapping(db, layout, 2).view?.channel, 9, 'with its way, the hat comes first in input order');
  assert.deepEqual(controlsFromMapping(db, { ...layout, channels: [...layout.channels].reverse() }, 2), controlsFromMapping(db, layout, 2), 'the order channels were mapped in does not matter');
  // Flaps on two buttons: the first in input order steps them down, the second back up.
  for (const i of db.inputs) if (i.id === `${model}/b5` || i.id === `${model}/b6`) i.actions = [{ name: 'flaps', status: 'guessed', sources: [] }];
  layout.channels.push(fact('b6', 15), fact('b5', 14));
  const flaps = controlsFromMapping(db, layout, 2).flaps!;
  assert.equal(flaps.channel, 14);
  assert.equal(flaps.step, true);
  assert.equal(flaps.opposite?.channel, 15);
  // Look around on the hat: each control on its own way of the one channel.
  for (const i of db.inputs) if (i.id === `${model}/hat`) i.actions = (['lookSide', 'lookUp'] as const).map((name) => ({ name, status: 'guessed' as const, sources: [] }));
  layout.channels = layout.channels.filter((c) => !c.input.endsWith('/hat')).concat(fact('hat', 9, { hat: 'x', rest: 9 / 7 }), fact('hat', 9, { hat: 'y', rest: 9 / 7 }));
  const looks = controlsFromMapping(db, layout, 2);
  assert.equal(looks.lookSide?.hat, 'x');
  assert.equal(looks.lookUp?.hat, 'y');
});

test('a layout for another browser still scores by its name, but is not for here', async () => {
  const { isForHere, scoreMapping } = await import('../src/controllers/match.ts');
  const pad = { key: '1209:4f54', id: 'Radiomaster Pocket Joystick', standard: false, axes: 8, buttons: 24 };
  const windows = { ...systemFromUserAgent(EDGE_WIN) };
  const app = { ...windows, platform: 'electron' as const };
  const layout = SEED_DB.mappings.find((l) => l.layoutId === 'radiomaster-pocket/usb')!;
  const named = SEED_DB.layouts.find((l) => l.id === layout.layoutId)!;
  const as = (when: object) => ({ ...layout, when: { axes: 8, buttons: 24, ...when } });
  const fits = (when: object, sys: typeof windows = app) => { const r = scoreMapping(named, as(when), pad, sys); assert.ok(r); return isForHere(r); };
  assert.ok(fits({ browser: 'chromium', os: 'windows', platform: 'electron' }));
  assert.ok(!fits({ browser: 'chromium', os: 'windows', platform: 'web' }));
  assert.ok(!fits({ browser: 'gecko', os: 'windows', platform: 'web' }));
  assert.ok(fits({}), 'any browser is this one too');
  assert.ok(fits({ browser: 'chromium', os: 'windows', platform: 'web' }, windows));
  assert.equal(isForHere(null), false);
});

test('a local server\'s shipped models go over the built-in ones, which keep the models it lacks', async () => {
  const { withModelsOf } = await import('../src/controllers/edit.ts');
  const pocket = SHIPPED_DB.models.find((m) => m.id === 'radiomaster-pocket')!;
  const local: ControllerDb = { ...emptyDb(), models: [{ ...pocket, name: 'Mine' }] };
  const db = withModelsOf(local, SHIPPED_DB);
  assert.ok(validateDb(db).ok);
  assert.deepEqual(db.models.filter((m) => m.id === pocket.id).map((m) => m.name), ['Mine']);
  assert.equal(inputsOf(db, pocket.id).length, 0, 'its own version only');
  const pad = { key: 'xinput', id: 'xinput', standard: true, axes: 4, buttons: 17 };
  // Whichever controller the game has for that name today: shipping another must not fail this.
  const builtIn = bestLayout(SHIPPED_DB, pad, systemFromUserAgent(FIREFOX_WIN), true)?.model.id;
  assert.ok(builtIn);
  assert.equal(bestLayout(db, pad, systemFromUserAgent(FIREFOX_WIN), true)?.model.id, builtIn);
});

test('validation: a layout needs its names, a mapping what it is for, and an input called absent must exist', () => {
  const layout = clone(SEED_DB.layouts[0]);
  assert.ok(validateLayout(layout).ok);
  assert.equal(validateLayout({ ...layout, names: undefined }).ok, false);
  assert.equal(validateLayout({ ...layout, names: [''] }).ok, false);
  const db = clone(SEED_DB);
  assert.equal(validateMapping({ ...db.mappings[0], when: undefined }).ok, false);
  db.mappings[0].absent = ['radiomaster-pocket/se'];
  assert.ok(validateDb(db).ok);
  db.mappings[0].absent = ['radiomaster-pocket/nope'];
  assert.match((validateDb(db) as { error: string }).error, /mapping\.absent/);
});

test('an input removed is no longer called absent either', async () => {
  const { removeRecord } = await import('../src/controllers/edit.ts');
  const db = clone(SEED_DB);
  const id = 'radiomaster-pocket/se', mapping = db.mappings.find((m) => m.layoutId === 'radiomaster-pocket/usb')!;
  mapping.absent = [id];
  const { db: next } = removeRecord(db, 'input', id);
  assert.ok(validateDb(next).ok);
  assert.equal(next.mappings.find((m) => m.id === mapping.id)!.absent, undefined);
});

test('the looked-up data adds no second mapping for browsers a layout has one for', async () => {
  const { seedImport } = await import('../src/controllers/edit.ts');
  const { layoutProblems } = await import('../src/controllers/layouts.ts');
  const mine = clone(SEED_DB);
  const guess = mine.mappings.find((m) => m.id === 'radiomaster-pocket/bluetooth/elrs-ble')!;
  Object.assign(guess, { id: 'radiomaster-pocket/bluetooth/mine', when: { axes: 10, buttons: 16 }, editedBy: 'owner' });
  const { db } = seedImport(mine, SEED_DB);
  assert.deepEqual(db.mappings.filter((m) => m.layoutId === guess.layoutId).map((m) => m.id), [guess.id]);
  assert.deepEqual(layoutProblems(db), []);
});
