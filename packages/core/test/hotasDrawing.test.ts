import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hotasParts, hotasPartsByChannel, isHotasOne } from '../src/controllers/hotasParts.ts';
import { hotasSvg } from '../src/controllers/hotasSvg.ts';
import { inputsOf } from '../src/controllers/db.ts';
import { SEED_DB } from '../src/controllers/seed.ts';
import { SHIPPED_DB } from '../src/controllers/shipped.ts';

const HOTAS = 'thrustmaster-tflight-hotas-one';

test('every input of the HOTAS One is a part of its drawing, by its label or its id', () => {
  for (const db of [SEED_DB, SHIPPED_DB]) {
    const parts = hotasParts(db, HOTAS);
    assert.equal(parts.size, inputsOf(db, HOTAS).length, 'none left over');
    assert.equal(parts.get(`${HOTAS}/b1`), 'trigger');
    assert.equal(parts.get(`${HOTAS}/b5`), 'x');
    assert.equal(parts.get(`${HOTAS}/b10`), 'b4', 'Button B4 (10) and Button 10 alike');
    assert.equal(parts.get(`${HOTAS}/twist`), 'twist');
    assert.equal(parts.get(`${HOTAS}/stick-y`), 'pitch');
    assert.equal(parts.get(`${HOTAS}/view-button`), 'view');
  }
  assert.deepEqual([...hotasParts(SHIPPED_DB, HOTAS).values()].filter((p, i, all) => all.indexOf(p) !== i), [], 'no two inputs on one part');
  assert.equal(hotasParts(SEED_DB, 'xinput').size, 0, 'only the HOTAS One');
  assert.ok(isHotasOne(SEED_DB, HOTAS) && !isHotasOne(SEED_DB, 'xinput'));
});

test('a connected HOTAS One: the part on each raw channel, as its browser mapping says', () => {
  const mapping = SHIPPED_DB.mappings.find((m) => m.id === `${HOTAS}/usb/chromium-windows-web`)!;
  const parts = hotasPartsByChannel({ db: SHIPPED_DB, modelId: HOTAS, mapping });
  assert.deepEqual([0, 1, 2, 5, 7, 9, 10, 20].map((c) => parts.get(c)?.part), ['roll', 'pitch', 'throttle', 'twist', 'rocker', 'hat', 'trigger', 'view']);
  assert.equal(parts.get(2)?.sign, -1, 'the throttle reads -1 pushed forward');
  assert.equal(parts.get(1)?.sign, 1);
});

test('the HOTAS One drawing: each input clickable, its actions written, what moves lit', () => {
  const inputs = inputsOf(SHIPPED_DB, HOTAS);
  const parts = hotasParts(SHIPPED_DB, HOTAS);
  const svg = hotasSvg(inputs, parts, (i) => i.actions.map((a) => a.name).join(', '), {
    highlight: new Set([`${HOTAS}/b6`]), live: new Map([[`${HOTAS}/hat`, { x: 0, y: -1 }]]),
    titles: { stickRear: 'Stick from behind' },
  });
  assert.match(svg, /^<svg [^>]*viewBox="0 0 1376 \d+/);
  for (const i of inputs) assert.ok(svg.includes(`data-input="${i.id}"`), i.id);
  assert.ok(svg.includes('>parkingBrake<'), 'A (6) says what it does');
  assert.ok(svg.includes('Stick from behind'));
  assert.ok((svg.match(/hotas-glow\)/g) ?? []).length >= 2, 'the A button and the hat pushed up glow');
  const glows = (highlight: string, live: number | { x: number; y: number }) => (hotasSvg(inputs, parts, () => '', {
    bare: ['throttleFront', 'stickRear', 'stickSide'], highlight: new Set([`${HOTAS}/${highlight}`]), live: new Map([[`${HOTAS}/${highlight}`, live]]),
  }).match(/hotas-glow\)/g) ?? []).length;
  assert.equal(glows('rocker', 1), 1, 'the rocker lights the side it is pushed to');
  assert.equal(glows('hat', { x: 1, y: 0 }), 3, 'the hat: one arm from behind, its cap (two shapes) from the side');
  const face = hotasSvg(inputs, parts, () => '', { bare: ['throttleThumb'] });
  assert.ok(!face.includes('polyline'), 'no labels on the views alone');
  assert.ok(!face.includes(`data-input="${HOTAS}/stick-x"`), 'and only the view asked for');
  const narrow = hotasSvg(inputs, parts, () => '', { columns: 1 });
  assert.match(narrow, /viewBox="0 0 680 /, 'one view under the other');
});
