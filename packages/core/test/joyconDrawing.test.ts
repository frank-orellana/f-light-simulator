import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inputsOf } from '../src/controllers/db.ts';
import { knownSetup } from '../src/controllers/defaults.ts';
import { joyconKind, joyconKindFromPad, joyconPartLabel, joyconParts, joyconPartsByChannel, type JoyConPart } from '../src/controllers/joyconParts.ts';
import { joyconSvg } from '../src/controllers/joyconSvg.ts';
import { controlsFromMapping } from '../src/controllers/match.ts';
import { SEED_DB } from '../src/controllers/seed.ts';
import { SHIPPED_DB } from '../src/controllers/shipped.ts';
import { systemFromUserAgent } from '../src/controllers/system.ts';

const LEFT = 'nintendo-joy-con-l';
const RIGHT = 'nintendo-joy-con-r';
const PAIR = 'nintendo-joy-con-pair';

test('joyconKind matches only Joy-Con models and live ids, never Switch Pro or other pads', () => {
  assert.equal(joyconKind(SEED_DB, LEFT), 'left');
  assert.equal(joyconKind(SEED_DB, RIGHT), 'right');
  assert.equal(joyconKind(SEED_DB, PAIR), 'pair');
  for (const id of ['nintendo-switch-pro', 'xinput-gamepad', 'thrustmaster-tflight-hotas-one', 'radiomaster-pocket']) {
    assert.equal(joyconKind(SEED_DB, id), null, id);
  }
  assert.equal(joyconKindFromPad({ id: 'Joy-Con (L)', info: { vendorId: '057e', productId: '2006' } }), 'left');
  assert.equal(joyconKindFromPad({ id: 'Joy-Con (R)', info: { vendorId: '057e', productId: '2007' } }), 'right');
  assert.equal(joyconKindFromPad({ id: 'Joy-Con (L/R)', info: { vendorId: '057e', productId: '2008' } }), 'pair');
  assert.equal(joyconKindFromPad({ id: 'Joy-Con (L/R)', info: { vendorId: '057e', productId: '200e' } }), 'pair');
  assert.equal(joyconKindFromPad({ id: 'Pro Controller', info: { vendorId: '057e', productId: '2009' } }), null);
  assert.equal(joyconKindFromPad({ id: 'Nintendo Switch Joy-Con (L and R together)', info: {} }), 'pair');
  assert.equal(joyconKindFromPad({ id: 'Wireless Gamepad Joy-Con (L)', info: {} }), 'left');
  assert.equal(joyconKindFromPad({ id: 'Wireless Gamepad Joy-Con (R)', info: {} }), 'right');
});

test('every input of all three Joy-Con models maps to a unique part of its drawing', () => {
  for (const modelId of [LEFT, RIGHT, PAIR]) {
    const inputs = inputsOf(SEED_DB, modelId);
    const parts = joyconParts(SEED_DB, modelId);
    assert.equal(parts.size, inputs.length, `${modelId}: none left over`);
    const values = [...parts.values()];
    assert.deepEqual(values.filter((p, i) => values.indexOf(p) !== i), [], `${modelId}: no duplicates`);
  }
  const left = joyconParts(SEED_DB, LEFT);
  assert.equal(left.get(`${LEFT}/stick-x`), 'left-x');
  assert.equal(left.get(`${LEFT}/stick-y`), 'left-y');
  assert.equal(left.get(`${LEFT}/stick-press`), 'ls');
  assert.equal(left.get(`${LEFT}/sl`), 'left-sl');
  assert.equal(left.get(`${LEFT}/sr`), 'left-sr');
  assert.equal(left.get(`${LEFT}/minus`), 'minus');
  assert.equal(left.get(`${LEFT}/up`), 'up');
  assert.equal(left.get(`${LEFT}/capture`), 'capture');

  const right = joyconParts(SEED_DB, RIGHT);
  assert.equal(right.get(`${RIGHT}/stick-x`), 'right-x');
  assert.equal(right.get(`${RIGHT}/stick-y`), 'right-y');
  assert.equal(right.get(`${RIGHT}/stick-press`), 'rs');
  assert.equal(right.get(`${RIGHT}/sl`), 'right-sl');
  assert.equal(right.get(`${RIGHT}/sr`), 'right-sr');
  assert.equal(right.get(`${RIGHT}/plus`), 'plus');
  assert.equal(right.get(`${RIGHT}/home`), 'home');

  const pair = joyconParts(SEED_DB, PAIR);
  assert.equal(pair.get(`${PAIR}/b`), 'b');
  assert.equal(pair.get(`${PAIR}/a`), 'a');
  assert.equal(pair.get(`${PAIR}/y`), 'y');
  assert.equal(pair.get(`${PAIR}/x`), 'x');
});

test('joyconPartsByChannel uses DB mappings and standard fallback only for paired Joy-Cons', () => {
  for (const modelId of [LEFT, RIGHT, PAIR]) {
    const mapping = SEED_DB.mappings.find((m) => m.layoutId.startsWith(`${modelId}/`))!;
    const byChannel = joyconPartsByChannel({ standard: true, axes: 4 }, { db: SEED_DB, modelId, mapping });
    assert.equal(byChannel.size, mapping.channels.length, modelId);
  }
  const fallbackPair = joyconPartsByChannel({ standard: true, axes: 4, kind: 'pair' });
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 20, 21].map((c) => fallbackPair.get(c)), [
    'left-x', 'left-y', 'right-x', 'right-y', 'b', 'a', 'y', 'x', 'home', 'capture',
  ]);
  assert.equal(joyconPartsByChannel({ standard: true, axes: 4, kind: 'left' }).size, 0, 'no hard-coded sideways L layout');
  assert.equal(joyconPartsByChannel({ standard: true, axes: 4, kind: 'right' }).size, 0, 'no hard-coded sideways R layout');
});

test('joyconSvg draws every input, fixes left rail LED/Sync order, escapes text, and supports live/bare modes', () => {
  const leftInputs = inputsOf(SEED_DB, LEFT);
  const leftParts = joyconParts(SEED_DB, LEFT);
  const leftSvg = joyconSvg('left', leftInputs, leftParts, (i) => (i.id.endsWith('/l') ? 'arm & <reset>' : i.actions.map((a) => a.name).join(', ')), {
    highlight: new Set([`${LEFT}/up`]),
    live: new Map([[`${LEFT}/stick-x`, 1], [`${LEFT}/stick-y`, -0.5]]),
    titles: { leftFront: 'Joy-Con (L), front', leftSide: 'Joy-Con (L), rail' },
    dpad: 'Arrows',
  });
  assert.match(leftSvg, /^<svg /);
  assert.ok(leftSvg.includes('id="view-joycon-l-front"') && leftSvg.includes('id="view-joycon-l-side"'));
  assert.ok(!leftSvg.includes('id="view-joycon-r-front"'));
  for (const i of leftInputs) assert.ok(leftSvg.includes(`data-input="${i.id}"`), i.id);
  assert.ok(leftSvg.includes('arm &amp; &lt;reset&gt;'), 'XML entities escaped');
  assert.ok(leftSvg.includes('>Arrows<'), 'localized d-pad label');
  assert.ok(leftSvg.includes('url(#joycon-glow)'), 'highlighted button glows');
  assert.ok(leftSvg.includes('polygon fill="#0f172a" points="2,3 -2.5,11 6.5,11"'), 'lit triangle inverts to dark ink');
  assert.ok(leftSvg.includes('transform="translate(8.0 -4.0)"'), 'live stick translates');
  assert.ok(!/&(?!amp;|lt;|gt;|quot;|#\d+;)/.test(leftSvg), 'no bare unescaped ampersands');

  // Hardware fix: on leftSide, LEDs are above Sync (same as rightSide).
  const leftLedY = Number(/id="joycon-l-side-leds"[^>]*><rect[^>]*y="(-?\d+)"/.exec(leftSvg)?.[1]);
  const leftSyncY = Number(/id="joycon-l-side-sync"[^>]*cy="(-?\d+)"/.exec(leftSvg)?.[1]);
  assert.ok(Number.isFinite(leftLedY) && Number.isFinite(leftSyncY) && leftLedY < leftSyncY, 'left rail LEDs sit above Sync');

  const rightInputs = inputsOf(SEED_DB, RIGHT);
  const rightParts = joyconParts(SEED_DB, RIGHT);
  const rightSvg = joyconSvg('right', rightInputs, rightParts, (i) => i.actions.map((a) => a.name).join(', '), {
    highlight: new Set([`${RIGHT}/a`, `${RIGHT}/stick-press`]),
  });
  assert.ok(rightSvg.includes('id="view-joycon-r-front"') && rightSvg.includes('id="view-joycon-r-side"'));
  for (const i of rightInputs) assert.ok(rightSvg.includes(`data-input="${i.id}"`), i.id);
  assert.ok(rightSvg.includes('fill="#0f172a" pointer-events="none">A</text>'), 'lit A letter inverts to dark ink');
  assert.ok(rightSvg.includes('id="joycon-r-front-rstick-press"'), 'stick press is independent');

  const pairInputs = inputsOf(SEED_DB, PAIR);
  const pairParts = joyconParts(SEED_DB, PAIR);
  const pairSvg = joyconSvg('pair', pairInputs, pairParts, (i) => i.actions.map((a) => a.name).join(', '), { columns: 1 });
  assert.match(pairSvg, /viewBox="0 0 620 /);
  for (const v of ['view-joycon-l-front', 'view-joycon-r-front', 'view-joycon-l-side', 'view-joycon-r-side']) {
    assert.ok(pairSvg.includes(`id="${v}"`), v);
  }
  for (const i of pairInputs) assert.ok(pairSvg.includes(`data-input="${i.id}"`), i.id);

  const bare = joyconSvg('left', leftInputs, leftParts, () => '', { bare: ['leftFront'] });
  assert.ok(!bare.includes('<polyline'), 'bare mode omits callout lines');
  assert.ok(bare.includes('id="view-joycon-l-front"') && !bare.includes('id="view-joycon-l-side"'));
});

test('joyconPartLabel covers every part and knownSetup names Joy-Con Pair with Nintendo labels', () => {
  const allParts: JoyConPart[] = [
    'left-x', 'left-y', 'ls', 'right-x', 'right-y', 'rs',
    'up', 'down', 'left', 'right', 'a', 'b', 'x', 'y',
    'l', 'zl', 'minus', 'capture', 'r', 'zr', 'plus', 'home',
    'left-sl', 'left-sr', 'right-sl', 'right-sr',
  ];
  for (const p of allParts) assert.ok(joyconPartLabel(p).length > 0, p);

  const edge = systemFromUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0');
  const k = knownSetup(SHIPPED_DB, {
    key: '057e:200e',
    id: 'Nintendo Switch Joy-Con (L/R) (STANDARD GAMEPAD Vendor: 057e Product: 200e)',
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

test('all three Joy-Con seed models map complete default actions (including two-button throttle)', () => {
  const mappingOf = (modelId: string) => SEED_DB.mappings.find((m) => m.layoutId.startsWith(`${modelId}/`))!;

  const pair = controlsFromMapping(SEED_DB, mappingOf(PAIR), 2);
  for (const key of [
    'yaw', 'throttle', 'roll', 'pitch', 'flightMode', 'rescue', 'gear', 'arm',
    'throttleHold', 'parkingBrake', 'flaps', 'brake', 'fastForward', 'view', 'menu', 'reset',
    'resetView', 'lookUp', 'lookSide', 'outsideView',
  ] as const) {
    assert.ok(pair[key], `pair missing ${key}`);
  }
  assert.ok(inputsOf(SEED_DB, PAIR).find((i) => i.id === `${PAIR}/left-y`)!.actions.some((a) => a.name === 'collective'), 'left-y still lists collective');
  assert.equal(pair.flaps?.channel, 9, 'pair R extends flaps');
  assert.equal(pair.flaps?.opposite?.channel, 8, 'pair L retracts flaps');

  const left = controlsFromMapping(SEED_DB, mappingOf(LEFT), 2);
  const right = controlsFromMapping(SEED_DB, mappingOf(RIGHT), 2);
  for (const [name, m] of [['left', left], ['right', right]] as const) {
    for (const key of [
      'roll', 'pitch', 'yaw', 'throttle', 'flightMode', 'gear', 'arm',
      'throttleHold', 'menu', 'view', 'flaps', 'turtle', 'brake', 'reset',
    ] as const) {
      assert.ok(m[key], `${name} missing ${key}`);
    }
    assert.ok(m.yaw?.opposite, `${name} yaw uses SL/SR pair`);
    assert.ok(m.throttle?.opposite, `${name} throttle uses top/bottom thumb button pair`);
  }
  // Verify physical rotation: L uses right(7)/left(4) for power; R uses y(7)/a(4).
  assert.equal(left.throttle?.channel, 7);
  assert.equal(left.throttle?.opposite?.channel, 4);
  assert.equal(right.throttle?.channel, 7);
  assert.equal(right.throttle?.opposite?.channel, 4);

  // Regression: Quest 3 trigger with { name: 'throttle' } (no way) still maps as a single analog trigger.
  const questLeft = mappingOf('meta-quest-3-touch-plus-left');
  const quest = controlsFromMapping(SEED_DB, questLeft, 2);
  assert.ok(quest.throttle && !quest.throttle.opposite, 'Quest trigger stays a single analog throttle');
});
