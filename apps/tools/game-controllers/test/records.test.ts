import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ChannelFact, ControllerDb, ControllerModel } from '@f-light/core/controllers/db';
import type { SystemInfo } from '@f-light/core/controllers/system';
import type { Seen } from '../src/api.ts';
import {
  appSource, copiedChannels, fromTelemetry, hasMapping, namesOf, newLayout, newMapping, newModel, ownerSource,
  similarModels, telemetryMapping, testedHere, whenAny, whenHere, withFacts, withNames,
} from '../src/records.ts';

const today = new Date().toISOString().slice(0, 10);
const sys = { browser: 'chrome', engine: 'chromium', version: 131, os: 'windows', platform: 'desktop' } as SystemInfo;
const emptyDb = (): ControllerDb => ({ models: [], inputs: [], layouts: [], mappings: [], issues: [] });

test('sources and "tested": who and when, stamped today', () => {
  assert.deepEqual(appSource('from the app'), { kind: 'app', at: today, note: 'from the app' });
  assert.deepEqual(ownerSource(), { kind: 'owner', at: today });
  assert.deepEqual(ownerSource('checked'), { kind: 'owner', at: today, note: 'checked' });
  assert.deepEqual(testedHere(sys), { by: 'owner', browser: 'chrome 131', os: 'windows', platform: 'desktop', at: today });
  assert.equal(testedHere({ ...sys, version: 0 }).browser, 'chrome');
});

const pad = { key: '045e:028e', id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', standard: true, axes: 4, buttons: 17 };

test('whenHere, whenAny and namesOf: what a mapping made here is for, and what its layout goes by', () => {
  assert.deepEqual(whenHere(pad, sys), { standard: true, axes: 4, buttons: 17, browser: 'chromium', os: 'windows', platform: 'desktop' });
  assert.deepEqual(whenAny(pad), { standard: true, axes: 4, buttons: 17 });
  assert.equal(whenHere(pad, { ...sys, engine: 'other', browser: 'quest' }).browser, 'quest');
  assert.deepEqual(namesOf(pad), [pad.key, pad.id]);
  assert.equal(namesOf({ key: 'k', id: 'x'.repeat(300) })[1].length, 200);
  assert.deepEqual(namesOf({ key: 'k', ids: ['k', 'a'] }), ['k', 'a']);
});

test('newModel, newLayout and newMapping: guessed records with their source', () => {
  const src = ownerSource();
  const model = newModel('Pocket Radio', 'radio', 'Maker', src);
  assert.match(model.id, /^pocket-radio-[0-9a-z]{6}$/);
  assert.deepEqual({ ...model, id: '' }, {
    id: '', name: 'Pocket Radio', maker: 'Maker', type: 'radio', status: 'guessed', sources: [src], editedBy: 'owner', updatedAt: 0,
  });
  assert.equal('maker' in newModel('Pad', 'gamepad', undefined, src), false);
  assert.equal(newModel('n'.repeat(300), 'gamepad', undefined, src).name.length, 200);
  const usb = newLayout(model.id, 'usb', undefined, ['k'], src);
  assert.deepEqual([usb.id, usb.modelId, usb.names], [`${model.id}/usb`, model.id, ['k']]);
  assert.equal('via' in usb, false);
  assert.equal(withNames(usb, ['k']), null);
  assert.deepEqual(withNames(usb, ['k', 'b'])!.names, ['k', 'b']);
  const bt = newLayout(model.id, 'bluetooth', 'ELRS BLE', [], src);
  assert.deepEqual([bt.id, bt.via], [`${model.id}/bluetooth-elrs-ble`, 'ELRS BLE']);
  const db = emptyDb();
  const any = newMapping(db, bt.id, whenAny(pad), src);
  assert.deepEqual([any.id, any.layoutId, any.channels, any.status], [`${bt.id}/any`, bt.id, [], 'guessed']);
  const here = newMapping(db, bt.id, whenHere(pad, sys), src);
  assert.equal(here.id, `${bt.id}/chromium-windows-desktop`);
  assert.equal(newMapping({ mappings: [here] }, bt.id, here.when, src).id, `${here.id}-2`);
});

const fact = (input: string, channel: number, more: Partial<ChannelFact> = {}): ChannelFact => ({ input, channel, status: 'guessed', sources: [ownerSource()], ...more });

test('withFacts: a mapping is tested once one of its channels is, unless it is in the game', () => {
  const m = newMapping(emptyDb(), 'pad/usb', {}, ownerSource());
  const tested = testedHere(sys);
  assert.equal(withFacts(emptyDb(), m, [fact('a', 1)]).status, 'guessed');
  const next = withFacts(emptyDb(), m, [fact('a', 1), fact('b', 2, { status: 'tested', tested })]);
  assert.deepEqual([next.status, next.tested, next.channels.length], ['tested', tested, 2]);
  assert.equal(withFacts(emptyDb(), { ...m, status: 'shipped' }, [fact('a', 1, { status: 'tested', tested })]).status, 'shipped');
});

test('copiedChannels: as guesses, the buttons still buttons with another number of axes', () => {
  const from = [fact('stick', 1, { status: 'tested', tested: testedHere(sys) }), fact('knob', 7), fact('a', 8)];
  const copy = copiedChannels(from, { axes: 8 }, { axes: 6 }, ownerSource('copied'));
  assert.deepEqual(copy.map((c) => [c.input, c.channel, c.status, c.tested, c.sources.length]), [['stick', 1, 'guessed', undefined, 2], ['a', 6, 'guessed', undefined, 2]]);
  assert.deepEqual(copiedChannels(from, { axes: 8 }, {}, ownerSource()).map((c) => c.channel), [1, 7, 8]);
});

const seen = (over: Partial<Seen> = {}): Seen => ({
  key: '1209:4f54', installs: 12, lastAt: 0, ids: ['Pocket Radio Joystick (Vendor: 1209 Product: 4f54)'], detectedType: 'radio', modelId: null,
  saved: [
    { controllerType: 'radio', installs: 2, layout: {} },
    {
      controllerType: 'radio', installs: 9, browser: 'chrome 131 windows', standard: false, axes: 8, buttons: 2,
      layout: {
        roll: { channel: 0 }, pitch: { channel: 1, sign: -1 }, throttle: { channel: 2 }, yaw: { channel: 3 },
        reset: { channel: 9 },
      },
    },
  ],
  ...over,
});

test('hasMapping: a seen controller with a saved setup that maps something', () => {
  assert.equal(hasMapping(seen()), true);
  assert.equal(hasMapping(seen({ saved: [{ controllerType: 'gamepad', installs: 1 }] })), false);
});

test('fromTelemetry: a first model with an input per channel players set up', () => {
  const { model, layout, inputs, mapping } = fromTelemetry(seen(), 'usb', undefined);
  assert.equal(model.name, 'Pocket Radio Joystick');
  assert.equal(model.type, 'radio');
  assert.equal(layout.id, `${model.id}/usb`);
  assert.deepEqual(inputs.map((i) => [i.label, i.kind, i.actions.map((a) => a.name)]), [
    ['Axis 1', 'stick', ['roll']],
    ['Axis 2', 'stick', ['pitch']],
    ['Axis 3', 'trigger', ['throttle']],
    ['Axis 4', 'stick', ['yaw']],
    ['Button 2', 'button', ['reset']], // channel 9 with 8 axes
  ]);
  assert.deepEqual(layout.names, ['1209:4f54', 'Pocket Radio Joystick (Vendor: 1209 Product: 4f54)']);
  assert.deepEqual([mapping.id, mapping.layoutId, mapping.when], [`${layout.id}/any`, layout.id, { standard: false, axes: 8, buttons: 2 }]);
  const pitch = mapping.channels.find((c) => c.input === inputs[1].id)!;
  assert.deepEqual([pitch.channel, pitch.sign], [1, -1]);
  assert.equal(mapping.channels.length, 5);
});

test('fromTelemetry: a hat\'s two ways are two inputs; no name at all falls back to the key', () => {
  const row = seen({
    ids: [],
    saved: [{ controllerType: 'gamepad', installs: 1, layout: { trim: { channel: 9, hat: 'x' }, flaps: { channel: 9, hat: 'y' } } }],
  });
  const { model, inputs } = fromTelemetry(row, 'usb', undefined);
  assert.ok(model.name.length > 0);
  assert.deepEqual(inputs.map((i) => [i.label, i.kind]), [['Axis 10 (x)', 'hat'], ['Axis 10 (y)', 'hat']]);
});

test('telemetryMapping: each action players set up goes on the known input that has it', () => {
  const { model, layout, inputs, mapping } = fromTelemetry(seen(), 'usb', undefined);
  const db = { ...emptyDb(), models: [model], layouts: [layout], inputs };
  const any = telemetryMapping(db, layout, seen())!;
  assert.deepEqual([any.id, any.when], [`${layout.id}/any`, { standard: false, axes: 8, buttons: 2 }]);
  assert.deepEqual(
    any.channels.map((c) => [inputs.find((i) => i.id === c.input)!.actions[0].name, c.channel]).sort(),
    [['pitch', 1], ['reset', 9], ['roll', 0], ['throttle', 2], ['yaw', 3]],
  );
  // With a default already, only the browser it was saved in; and not twice.
  const chrome = telemetryMapping({ ...db, mappings: [mapping] }, layout, seen())!;
  assert.deepEqual([chrome.when.browser, chrome.when.os, chrome.channels.length], ['chromium', 'windows', 5]);
  assert.equal(telemetryMapping({ ...db, mappings: [mapping, chrome] }, layout, seen()), null);
});

test('similarModels: known models whose maker or name the device says, best first, generic words ignored', () => {
  const model = (id: string, name: string, maker?: string) => ({ id, name, maker }) as ControllerModel;
  const db = { ...emptyDb(), models: [model('a', 'Pocket Radio', 'Radiomaker'), model('b', 'Wireless Gamepad'), model('c', 'Pocket Stick')] };
  assert.deepEqual(similarModels(db, ['Radiomaker Pocket Joystick']).map((m) => m.id), ['a', 'c']);
  assert.deepEqual(similarModels(db, ['Wireless Gamepad']), []);
});
