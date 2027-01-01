// The window in front gets the keyboard and the controller (ui/windows.ts), and the next control a direction goes to.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { nearest, type Target } from '../src/ui/controllerFocus.ts';
import { listensToPad, padListenedTo, placeFor, tabWraps } from '../src/ui/windows.ts';

const src = fileURLToPath(new URL('../src', import.meta.url));

test('every window takes v-window: one that only says it is a dialog gets no keys and no controller', () => {
  const dialogs = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.vue'))
    .flatMap((f) => (readFileSync(join(src, f), 'utf8').match(/<[a-z]+[^<]*role="dialog"[^<]*/g) ?? []).map((tag) => ({ f, tag })));
  assert.ok(dialogs.length > 10, 'finds the windows');
  assert.deepEqual(dialogs.filter(({ tag }) => !tag.includes('v-window') || tag.includes('aria-modal')).map(({ f }) => f), []);
});

test('a window goes on top, but under those inside it, which Vue mounts first', () => {
  const part = (...inside: unknown[]) => ({ contains: (other: unknown) => inside.includes(other) });
  const settings = part(), guided = part(), setup = part(guided);
  assert.equal(placeFor([], settings), 0);
  assert.equal(placeFor([{ el: settings }], guided), 1);
  assert.equal(placeFor([{ el: settings }, { el: guided }], setup), 1);
});

test('Tab goes round inside a window, both ways', () => {
  assert.equal(tabWraps(2, 3, false), 0);
  assert.equal(tabWraps(0, 3, true), 2);
  assert.equal(tabWraps(1, 3, false), undefined);
  assert.equal(tabWraps(1, 3, true), undefined);
  assert.equal(tabWraps(-1, 3, false), 0, 'from behind the window, or the window itself');
  assert.equal(tabWraps(-1, 3, true), 2);
});

test('the controller is a setup\'s while it waits for a stick or a button', () => {
  let waiting = false;
  listensToPad(() => waiting);
  assert.equal(padListenedTo(), false);
  waiting = true;
  assert.equal(padListenedTo(), true);
});

const box = (left: number, top: number, width = 100, height = 40, along = false): Target => ({ left, top, right: left + width, bottom: top + height, along });

test('a direction goes to the nearest control that way', () => {
  const from = box(0, 0), others = [box(0, 50), box(120, 0), box(0, 300)];
  assert.equal(nearest(from, others, 0, 1), 0);
  assert.equal(nearest(from, others, 1, 0), 1);
  assert.equal(nearest(from, others, -1, 0), -1);
});

test('sideways in a strip that scrolls, its next one comes before one nearer below', () => {
  const from = box(200, 0, 150, 40, true), below = box(240, 50, 120), next = box(360, 0, 190, 40, true);
  assert.equal(nearest(from, [below, { ...next, along: false }], 1, 0), 0, 'the nearer one, where nothing scrolls');
  assert.equal(nearest(from, [below, next], 1, 0), 1);
  assert.equal(nearest(from, [next, below], 1, 0), 0);
  assert.equal(nearest(from, [below], 1, 0), 0, 'at its end, on to the others');
});

test('up in a list that scrolls goes on in the list, not to the buttons over it, until its first', () => {
  const from = box(0, 100, 100, 40, true), over = box(0, 60), before = box(60, 30, 100, 40, true);
  assert.equal(nearest(from, [over, before], 0, -1), 1);
  assert.equal(nearest(from, [over], 0, -1), 0);
});
