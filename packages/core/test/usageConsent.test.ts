import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mustAskFirst, usageState, type UsageFacts } from '../src/usageConsent.ts';

test('the EU, Iceland, Liechtenstein, Norway and the UK are asked, elsewhere not', () => {
  const eu = 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE'.split(' ');
  assert.equal(eu.length, 27);
  for (const code of [...eu, 'IS', 'LI', 'NO', 'GB', 'de', ' FR ']) assert.equal(mustAskFirst(code), true, code);
  for (const code of ['RE', 'GP', 'MQ', 'GF', 'YT', 'MF', 'AX', 'SJ']) assert.equal(mustAskFirst(code), true, code);
  for (const code of ['US', 'CH', 'CA', 'BR', 'MX', 'TR', 'UA', 'RS', 'JP', 'AU']) assert.equal(mustAskFirst(code), false, code);
});

test('no country, or a code that names none, is unknown', () => {
  for (const code of [undefined, '', 'XX', 'xx', 'T1', 'EU', 'AP', 'USA', '12', 'D']) assert.equal(mustAskFirst(code), null, String(code));
});

test('what the player chose comes before where they are', () => {
  const never: UsageFacts = { profile: true, choice: null, under13: false, mustAsk: undefined };
  assert.equal(usageState(never), 'waiting');
  assert.equal(usageState({ ...never, mustAsk: null }), 'unknown');
  assert.equal(usageState({ ...never, mustAsk: true }), 'ask');
  assert.equal(usageState({ ...never, mustAsk: false }), 'on');
  for (const mustAsk of [undefined, null, true, false]) {
    assert.equal(usageState({ ...never, mustAsk, choice: 'yes' }), 'on');
    assert.equal(usageState({ ...never, mustAsk, choice: 'no' }), 'off');
    assert.equal(usageState({ ...never, mustAsk, profile: false }), 'off', 'turned off before, or on another device');
    assert.equal(usageState({ ...never, mustAsk, under13: true }), 'off');
    assert.equal(usageState({ ...never, mustAsk, profile: false, choice: 'yes' }), 'off');
  }
});
