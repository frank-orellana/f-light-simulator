import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inputsOf } from '../src/controllers/db.ts';
import {
  emaxE8PartLabel, emaxE8Parts, emaxE8PartsByChannel, isEmaxE8, type EmaxE8Part,
} from '../src/controllers/emaxE8Parts.ts';
import { emaxE8Svg } from '../src/controllers/emaxE8Svg.ts';
import { SEED_DB } from '../src/controllers/seed.ts';

const E8 = 'emax-e8';

test('isEmaxE8 matches only Emax E8', () => {
  assert.ok(isEmaxE8(SEED_DB, E8));
  for (const id of ['radiomaster-pocket', 'xinput-gamepad', 'thrustmaster-tflight-hotas-one', 'nintendo-switch-pro', 'nintendo-joy-con-pair']) {
    assert.equal(isEmaxE8(SEED_DB, id), false, id);
  }
});

test('every input of emax-e8 maps to a unique part in seed DB', () => {
  const allParts: EmaxE8Part[] = ['left-x', 'left-y', 'right-x', 'right-y', 'aux1', 'aux2', 'aux3', 'aux4'];
  for (const p of allParts) assert.ok(emaxE8PartLabel(p).length > 0, p);

  const inputs = inputsOf(SEED_DB, E8);
  const parts = emaxE8Parts(SEED_DB, E8);
  assert.equal(inputs.length, 8, 'input count');
  assert.equal(parts.size, inputs.length, 'none left over');
  const values = [...parts.values()];
  assert.deepEqual(values.filter((p, i) => values.indexOf(p) !== i), [], 'no duplicates');
  for (const p of allParts) assert.equal(parts.get(`${E8}/${p}`), p, p);
});

test('emaxE8PartsByChannel maps seeded Betaflight layout', () => {
  const bf = SEED_DB.mappings.find((m) => m.layoutId === `${E8}/betaflight`)!;
  const byCh = emaxE8PartsByChannel({ db: SEED_DB, modelId: E8, mapping: bf });
  assert.equal(byCh.size, 8);
  assert.deepEqual(byCh.get(0), { part: 'right-x', sign: 1 });
  assert.deepEqual(byCh.get(1), { part: 'right-y', sign: 1 });
  assert.deepEqual(byCh.get(2), { part: 'aux3', sign: 1 });
  assert.deepEqual(byCh.get(3), { part: 'left-x', sign: 1 });
  assert.deepEqual(byCh.get(4), { part: 'left-y', sign: 1 });
  assert.deepEqual(byCh.get(5), { part: 'aux1', sign: 1 });
  assert.deepEqual(byCh.get(6), { part: 'aux4', sign: 1 });
  assert.deepEqual(byCh.get(7), { part: 'aux2', sign: 1 });
});

test('emaxE8Svg draws every input, escapes XML, glows lit toggles, animates gimbals, and supports bare mode', () => {
  const inputs = [...inputsOf(SEED_DB, E8), { id: `${E8}/extra`, label: 'Extra & <pot>' }];
  const parts = emaxE8Parts(SEED_DB, E8);
  const svg = emaxE8Svg(inputs, parts, (i) => (
    i.id.endsWith('/aux1') ? 'arm & <turtle>'
    : i.id.endsWith('/extra') ? 'custom'
    : 'actions' in i ? i.actions.map((a) => a.name).join(', ')
    : ''
  ), {
    highlight: new Set([`${E8}/aux1`, `${E8}/aux4`]),
    live: new Map([[`${E8}/left-x`, 1], [`${E8}/left-y`, -0.5]]),
  });
  assert.match(svg, /^<svg /);
  assert.ok(svg.includes('id="view-emax-e8-front"') && svg.includes('id="view-emax-e8-top"'));
  for (const i of inputs) assert.ok(svg.includes(`data-input="${i.id}"`), i.id);
  assert.ok(svg.includes('arm &amp; &lt;turtle&gt;'), 'XML entities escaped');
  assert.ok(svg.includes('Extra &amp; &lt;pot&gt;: custom'), 'extra input listed underneath');
  assert.ok(svg.includes('url(#e8-glow)'), 'lit controls glow');
  assert.ok(svg.includes('transform="translate(14.0 -7.0)"'), 'live gimbal translates');
  assert.ok(!/&(?!amp;|lt;|gt;|quot;|#\d+;)/.test(svg), 'no unescaped ampersands');

  const bare = emaxE8Svg(inputs, parts, () => '', { labels: false });
  assert.ok(!bare.includes('<polyline'), 'bare mode omits callout lines');
  assert.ok(bare.includes('id="view-emax-e8-front"') && !bare.includes('id="view-emax-e8-top"'));
  assert.match(bare, /viewBox="-142 -140 284 252"/);
});
