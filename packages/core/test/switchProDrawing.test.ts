import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inputsOf } from '../src/controllers/db.ts';
import { knownSetup } from '../src/controllers/defaults.ts';
import { controlsFromMapping } from '../src/controllers/match.ts';
import { SEED_DB } from '../src/controllers/seed.ts';
import { SHIPPED_DB } from '../src/controllers/shipped.ts';
import {
  isSwitchPro, isSwitchProPad, switchProPartLabel, switchProParts, switchProPartsByChannel, type SwitchProPart,
} from '../src/controllers/switchProParts.ts';
import { switchProSvg } from '../src/controllers/switchProSvg.ts';
import { systemFromUserAgent } from '../src/controllers/system.ts';

const PRO = 'nintendo-switch-pro';

test('isSwitchPro and isSwitchProPad match only Nintendo Switch Pro Controllers', () => {
  assert.ok(isSwitchPro(SEED_DB, PRO));
  for (const id of ['nintendo-joy-con-l', 'nintendo-joy-con-r', 'nintendo-joy-con-pair', 'xinput-gamepad', 'thrustmaster-tflight-hotas-one', 'radiomaster-pocket']) {
    assert.equal(isSwitchPro(SEED_DB, id), false, id);
  }
  assert.ok(isSwitchProPad({ id: 'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)', info: { vendorId: '057e', productId: '2009' } }));
  assert.ok(isSwitchProPad({ id: 'Nintendo Switch Pro Controller', info: {} }));
  assert.equal(isSwitchProPad({ id: 'Joy-Con (L)', info: { vendorId: '057e', productId: '2006' } }), false);
  assert.equal(isSwitchProPad({ id: 'Joy-Con (L/R)', info: { vendorId: '057e', productId: '200e' } }), false);
  assert.equal(isSwitchProPad({ id: 'Xbox Wireless Controller', info: { vendorId: '045e', productId: '0b13' } }), false);
});

test('every input of nintendo-switch-pro maps to a unique part of its drawing', () => {
  const inputs = inputsOf(SEED_DB, PRO);
  const parts = switchProParts(SEED_DB, PRO);
  assert.equal(parts.size, inputs.length, 'none left over');
  const values = [...parts.values()];
  assert.deepEqual(values.filter((p, i) => values.indexOf(p) !== i), [], 'no duplicates');
  assert.equal(parts.get(`${PRO}/b`), 'b');
  assert.equal(parts.get(`${PRO}/a`), 'a');
  assert.equal(parts.get(`${PRO}/y`), 'y');
  assert.equal(parts.get(`${PRO}/x`), 'x');
  assert.equal(parts.get(`${PRO}/minus`), 'minus');
  assert.equal(parts.get(`${PRO}/plus`), 'plus');
  assert.equal(parts.get(`${PRO}/home`), 'home');
  assert.equal(parts.get(`${PRO}/capture`), 'capture');

  const allParts: SwitchProPart[] = [
    'left-x', 'left-y', 'right-x', 'right-y', 'b', 'a', 'y', 'x', 'l', 'r', 'zl', 'zr',
    'minus', 'plus', 'ls', 'rs', 'up', 'down', 'left', 'right', 'home', 'capture',
  ];
  for (const p of allParts) assert.ok(switchProPartLabel(p).length > 0, p);
});

test('switchProPartsByChannel and knownSetup populate Nintendo physical labels', () => {
  const mapping = SEED_DB.mappings.find((m) => m.layoutId === `${PRO}/bluetooth`)!;
  const byChannel = switchProPartsByChannel({ standard: true, axes: 4 }, { db: SEED_DB, modelId: PRO, mapping });
  assert.equal(byChannel.size, 22);
  const fallback = switchProPartsByChannel({ standard: true, axes: 4 });
  assert.deepEqual([4, 5, 6, 7, 20, 21].map((c) => fallback.get(c)), ['b', 'a', 'y', 'x', 'home', 'capture']);

  const edge = systemFromUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0');
  const k = knownSetup(SHIPPED_DB, {
    key: '057e:2009',
    id: 'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)',
    standard: true,
    axes: 4,
    buttons: 18,
  }, edge, 2)!;
  assert.ok(k && k.template && k.flies);
  assert.deepEqual(
    [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21].map((c) => k.names.get(c)),
    ['B', 'A', 'Y', 'X', 'L', 'R', 'ZL', 'ZR', '−', '+', 'LS', 'RS', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right', 'HOME', 'Capture'],
  );
});

test('nintendo-switch-pro seed maps complete Xbox-style physical defaults', () => {
  const mapping = SEED_DB.mappings.find((m) => m.layoutId === `${PRO}/bluetooth`)!;
  const m = controlsFromMapping(SEED_DB, mapping, 2);
  for (const key of [
    'yaw', 'throttle', 'roll', 'pitch', 'flightMode', 'rescue', 'gear', 'arm',
    'throttleHold', 'parkingBrake', 'flaps', 'brake', 'fastForward', 'view', 'menu', 'reset',
    'resetView', 'lookUp', 'lookSide', 'outsideView',
  ] as const) {
    assert.ok(m[key], `missing ${key}`);
  }
  assert.equal(m.flaps?.channel, 9, 'R extends flaps');
  assert.equal(m.flaps?.opposite?.channel, 8, 'L retracts flaps');
  assert.ok(inputsOf(SEED_DB, PRO).find((i) => i.id === `${PRO}/left-y`)!.actions.some((a) => a.name === 'collective'));
});

test('switchProSvg draws every input, escapes XML, inverts lit glyphs, animates sticks, and supports bare mode', () => {
  const inputs = inputsOf(SEED_DB, PRO);
  const parts = switchProParts(SEED_DB, PRO);
  const svg = switchProSvg(inputs, parts, (i) => (i.id.endsWith('/l') ? 'flaps & <turtle>' : i.actions.map((a) => a.name).join(', ')), {
    highlight: new Set([`${PRO}/a`, `${PRO}/ls`]),
    live: new Map([[`${PRO}/left-x`, 1], [`${PRO}/left-y`, -0.5]]),
    dpad: 'Arrows',
  });
  assert.match(svg, /^<svg /);
  assert.ok(svg.includes('id="view-switch-pro-front"') && svg.includes('id="view-switch-pro-top"'));
  for (const i of inputs) assert.ok(svg.includes(`data-input="${i.id}"`), i.id);
  assert.ok(svg.includes('flaps &amp; &lt;turtle&gt;'), 'XML entities escaped');
  assert.ok(svg.includes('>Arrows<'), 'localized d-pad label');
  assert.ok(svg.includes('url(#pro-glow)'), 'lit controls glow');
  assert.ok(svg.includes('fill="#0f172a" pointer-events="none">A</text>'), 'lit A inverts to dark ink');
  assert.ok(svg.includes('transform="translate(8.0 -4.0)"'), 'live stick translates');
  assert.ok(!/&(?!amp;|lt;|gt;|quot;|#\d+;)/.test(svg), 'no unescaped ampersands');

  const bare = switchProSvg(inputs, parts, () => '', { labels: false });
  assert.ok(!bare.includes('<polyline'), 'bare mode omits callout lines');
  assert.ok(bare.includes('id="view-switch-pro-front"') && !bare.includes('id="view-switch-pro-top"'));
  assert.match(bare, /viewBox="-130 -76 260 178"/);
});
