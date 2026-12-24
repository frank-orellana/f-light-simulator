import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ControllerDb, ControllerModel } from '@f-light/core/controllers/db';
import type { SystemInfo } from '@f-light/core/controllers/system';
import type { Seen } from '../src/api.ts';
import {
  appSource, fromTelemetry, hasMapping, layoutIdHere, matchHere, newConnection, newLayout, newModel, ownerSource,
  similarModels, telemetryLayout, testedHere,
} from '../src/records.ts';

const today = new Date().toISOString().slice(0, 10);
const sys = { browser: 'chrome', engine: 'chromium', version: 131, os: 'windows', platform: 'desktop' } as SystemInfo;
const emptyDb = (): ControllerDb => ({ models: [], inputs: [], connections: [], layouts: [], issues: [] });

test('sources and "tested": who and when, stamped today', () => {
  assert.deepEqual(appSource('from the app'), { kind: 'app', at: today, note: 'from the app' });
  assert.deepEqual(ownerSource(), { kind: 'owner', at: today });
  assert.deepEqual(ownerSource('checked'), { kind: 'owner', at: today, note: 'checked' });
  assert.deepEqual(testedHere(sys), { by: 'owner', browser: 'chrome 131', os: 'windows', platform: 'desktop', at: today });
  assert.equal(testedHere({ ...sys, version: 0 }).browser, 'chrome');
});

test('matchHere and layoutIdHere: a layout made here matches this engine, OS and platform', () => {
  const pad = { key: '045e:028e', id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', standard: true, axes: 4, buttons: 17 };
  assert.deepEqual(matchHere(pad, sys), {
    key: '045e:028e', ids: [pad.id], standard: true, axes: 4, buttons: 17, browser: 'chromium', os: 'windows', platform: 'desktop',
  });
  assert.equal(matchHere({ ...pad, id: 'x'.repeat(300) }, sys).ids![0].length, 200);
  assert.equal(matchHere(pad, { ...sys, engine: 'other', browser: 'quest' }).browser, 'quest');
  assert.equal(layoutIdHere('pad-abc123/usb', sys), 'pad-abc123/usb/chromium-windows-desktop');
});

test('newModel, newConnection and newLayout: guessed records with their source', () => {
  const src = ownerSource();
  const model = newModel('Pocket Radio', 'radio', 'Maker', src);
  assert.match(model.id, /^pocket-radio-[0-9a-z]{6}$/);
  assert.deepEqual({ ...model, id: '' }, {
    id: '', name: 'Pocket Radio', maker: 'Maker', type: 'radio', status: 'guessed', sources: [src], editedBy: 'owner', updatedAt: 0,
  });
  assert.equal('maker' in newModel('Pad', 'gamepad', undefined, src), false);
  assert.equal(newModel('n'.repeat(300), 'gamepad', undefined, src).name.length, 200);
  const usb = newConnection(model.id, 'usb', undefined, src);
  assert.equal(usb.id, `${model.id}/usb`);
  assert.equal('via' in usb, false);
  const bt = newConnection(model.id, 'bluetooth', 'ELRS BLE', src);
  assert.deepEqual([bt.id, bt.via], [`${model.id}/bluetooth-elrs-ble`, 'ELRS BLE']);
  const layout = newLayout(bt.id, { key: 'k' }, `${bt.id}/here`, src);
  assert.deepEqual([layout.connectionId, layout.channels, layout.status], [bt.id, [], 'guessed']);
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
  const { model, connection, inputs, layout } = fromTelemetry(seen(), 'usb', undefined);
  assert.equal(model.name, 'Pocket Radio Joystick');
  assert.equal(model.type, 'radio');
  assert.equal(connection.id, `${model.id}/usb`);
  assert.deepEqual(inputs.map((i) => [i.label, i.kind, i.actions.map((a) => a.name)]), [
    ['Axis 1', 'stick', ['roll']],
    ['Axis 2', 'stick', ['pitch']],
    ['Axis 3', 'trigger', ['throttle']],
    ['Axis 4', 'stick', ['yaw']],
    ['Button 2', 'button', ['reset']], // channel 9 with 8 axes
  ]);
  assert.deepEqual(layout.match, {
    key: '1209:4f54', ids: ['Pocket Radio Joystick (Vendor: 1209 Product: 4f54)'], standard: false, axes: 8, buttons: 2,
    browser: 'chromium', os: 'windows',
  });
  assert.equal(layout.id, `${connection.id}/telemetry`);
  const pitch = layout.channels.find((c) => c.input === inputs[1].id)!;
  assert.deepEqual([pitch.channel, pitch.sign], [1, -1]);
  assert.equal(layout.channels.length, 5);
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

test('telemetryLayout: each action players set up goes on the known input that has it', () => {
  const { model, connection, inputs } = fromTelemetry(seen(), 'usb', undefined);
  const db = { ...emptyDb(), models: [model], connections: [connection], inputs };
  db.layouts = [newLayout(connection.id, { key: 'k' }, `${connection.id}/telemetry`, ownerSource())];
  const layout = telemetryLayout(db, model.id, connection.id, seen());
  assert.equal(layout.id, `${connection.id}/telemetry-2`); // the first id was taken
  assert.equal(layout.channels.length, 5);
  assert.deepEqual(
    layout.channels.map((c) => [inputs.find((i) => i.id === c.input)!.actions[0].name, c.channel]).sort(),
    [['pitch', 1], ['reset', 9], ['roll', 0], ['throttle', 2], ['yaw', 3]],
  );
});

test('similarModels: known models whose maker or name the device says, best first, generic words ignored', () => {
  const model = (id: string, name: string, maker?: string) => ({ id, name, maker }) as ControllerModel;
  const db = { ...emptyDb(), models: [model('a', 'Pocket Radio', 'Radiomaker'), model('b', 'Wireless Gamepad'), model('c', 'Pocket Stick')] };
  assert.deepEqual(similarModels(db, ['Radiomaker Pocket Joystick']).map((m) => m.id), ['a', 'c']);
  assert.deepEqual(similarModels(db, ['Wireless Gamepad']), []);
});
