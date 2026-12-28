import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inputsOf } from '../src/controllers/db.ts';
import {
  isRadioMasterPocket, pocketPartLabel, pocketParts, pocketPartsByChannel, type PocketPart,
} from '../src/controllers/pocketParts.ts';
import { pocketSvg } from '../src/controllers/pocketSvg.ts';
import { SEED_DB } from '../src/controllers/seed.ts';
import { SHIPPED_DB } from '../src/controllers/shipped.ts';

const POCKET = 'radiomaster-pocket';

test('isRadioMasterPocket matches only RadioMaster Pocket', () => {
  assert.ok(isRadioMasterPocket(SEED_DB, POCKET));
  assert.ok(isRadioMasterPocket(SHIPPED_DB, POCKET));
  for (const id of ['xinput-gamepad', 'thrustmaster-tflight-hotas-one', 'nintendo-switch-pro', 'nintendo-joy-con-pair', 'emax-e8']) {
    assert.equal(isRadioMasterPocket(SEED_DB, id), false, id);
  }
});

test('every input of radiomaster-pocket maps to a unique part in seed and shipped DBs', () => {
  const allParts: PocketPart[] = ['left-x', 'left-y', 'right-x', 'right-y', 'sa', 'sb', 'sc', 'sd', 'se', 's1'];
  for (const p of allParts) assert.ok(pocketPartLabel(p).length > 0, p);

  for (const [name, db] of [['seed', SEED_DB], ['shipped', SHIPPED_DB]] as const) {
    const inputs = inputsOf(db, POCKET);
    const parts = pocketParts(db, POCKET);
    assert.equal(inputs.length, 10, `${name} input count`);
    assert.equal(parts.size, inputs.length, `${name}: none left over`);
    const values = [...parts.values()];
    assert.deepEqual(values.filter((p, i) => values.indexOf(p) !== i), [], `${name}: no duplicates`);
    for (const p of allParts) assert.equal(parts.get(`${POCKET}/${p}`), p, `${name}: ${p}`);
  }
});

test('pocketPartsByChannel maps shipped USB and Bluetooth layouts with signs', () => {
  const usb = SHIPPED_DB.mappings.find((m) => m.layoutId === `${POCKET}/usb`)!;
  const usbParts = pocketPartsByChannel({ db: SHIPPED_DB, modelId: POCKET, mapping: usb });
  assert.equal(usbParts.size, 10);
  assert.deepEqual(usbParts.get(1), { part: 'right-y', sign: -1 });
  assert.deepEqual(usbParts.get(2), { part: 'left-y', sign: 1 });
  assert.deepEqual(usbParts.get(4), { part: 'sa', sign: 1 });
  assert.deepEqual(usbParts.get(9), { part: 's1', sign: 1 });

  const bt = SHIPPED_DB.mappings.find((m) => m.layoutId === `${POCKET}/bluetooth`)!;
  const btParts = pocketPartsByChannel({ db: SHIPPED_DB, modelId: POCKET, mapping: bt });
  assert.equal(btParts.size, 9);
  assert.deepEqual(btParts.get(0), { part: 'right-x', sign: 1 });
  assert.deepEqual(btParts.get(1), { part: 'right-y', sign: -1 });
});

test('pocketSvg draws every input, escapes XML, inverts lit switch text and knurls, animates gimbals, and supports bare mode', () => {
  const inputs = [...inputsOf(SEED_DB, POCKET), { id: `${POCKET}/extra`, label: 'Extra & <pot>' }];
  const parts = pocketParts(SEED_DB, POCKET);
  const svg = pocketSvg(inputs, parts, (i) => (
    i.id.endsWith('/sa') ? 'arm & <gear>'
    : i.id.endsWith('/extra') ? 'custom'
    : 'actions' in i ? i.actions.map((a) => a.name).join(', ')
    : ''
  ), {
    highlight: new Set([`${POCKET}/sa`, `${POCKET}/s1`]),
    live: new Map([[`${POCKET}/left-x`, 1], [`${POCKET}/left-y`, -0.5]]),
  });
  assert.match(svg, /^<svg /);
  assert.ok(svg.includes('id="view-rm-pocket-front"') && svg.includes('id="view-rm-pocket-top"'));
  for (const i of inputs) assert.ok(svg.includes(`data-input="${i.id}"`), i.id);
  assert.ok(svg.includes('arm &amp; &lt;gear&gt;'), 'XML entities escaped');
  assert.ok(svg.includes('Extra &amp; &lt;pot&gt;: custom'), 'extra input listed underneath');
  assert.ok(svg.includes('url(#pocket-glow)'), 'lit controls glow');
  assert.ok(svg.includes('fill="#0f172a" pointer-events="none">SA</text>'), 'lit SA text inverts to dark ink');
  assert.ok(svg.includes('<line stroke="#0f172a" stroke-width="1.2" x1="94" y1="-31" x2="94" y2="-19"'), 'lit S1 knurl inverts to dark ink');
  assert.ok(svg.includes('transform="translate(14.0 -7.0)"'), 'live gimbal translates');
  assert.ok(!/&(?!amp;|lt;|gt;|quot;|#\d+;)/.test(svg), 'no unescaped ampersands');

  const bare = pocketSvg(inputs, parts, () => '', { labels: false });
  assert.ok(!bare.includes('<polyline'), 'bare mode omits callout lines');
  assert.ok(bare.includes('id="view-rm-pocket-front"') && !bare.includes('id="view-rm-pocket-top"'));
  assert.match(bare, /viewBox="-138 -116 276 212"/);
});
