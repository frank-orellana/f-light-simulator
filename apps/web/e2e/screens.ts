// The screens where a player changes things, for playthrough.ts: every setting changed, and still
// so after a reload; and the controller setup from a controller's first connection to its save, with
// what each stick does read off the screen (forward is nose down, and so on). And a flight that
// cannot be loaded: the player is told, and the menu still works.
import { TRACKS } from '@f-light/core/race/tracks';
import { testTrackHash } from '@f-light/core/editor/testRun';
import { defaultProfile, type Profile } from '@f-light/core/profile';
import { withPreset, type GraphicsPreset } from '@f-light/core/settings';
import { parseFlightRecording, RECORDING_STRIDE } from '@f-light/core/flightRecording';
import { encodeWorldWater, WATER_SIDE } from '@f-light/core/worldWater';
import { readFileSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { Locator, Page, Request } from 'playwright';
import { root } from './game.ts';

/** The longest wait for the page to answer: GitHub builds the scenery with no graphics card, which holds it. */
export const SLOW = process.env.CI ? 60_000 : 15_000;
export type Note = (text: string) => void;
const press = (page: Page, words: string | RegExp, within = 'button') =>
  page.locator(within).filter({ hasText: words, visible: true }).first().click({ timeout: SLOW });
/** What was done with the controller has been read: a slow computer's frames are longer than any fixed wait. */
const drawn = (page: Page) => page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
const stored = (page: Page) => page.evaluate(() => localStorage.getItem('f-light.profile') ?? '');

/** Every switch, choice and slider on the open settings tab: its name and what it shows. */
const readTab = (page: Page) => page.evaluate(() => {
  const name = (el: Element) => el.getAttribute('aria-label') ?? '?';
  const out: Record<string, string> = {};
  for (const el of document.querySelectorAll('.settings .main [role=switch]')) out[`switch ${name(el)}`] = el.getAttribute('aria-checked') ?? '';
  for (const el of document.querySelectorAll('.settings .main .seg')) out[`choice ${name(el)}`] = el.querySelector('[aria-pressed=true]')?.textContent?.trim() ?? '';
  for (const el of document.querySelectorAll<HTMLInputElement>('.settings .main input[type=range]')) out[`slider ${name(el)}`] = el.value;
  return out;
});

/** Changes each control on the open tab; says which did not move, or did not reach the profile. */
async function changeTab(page: Page, tab: string, note: Note) {
  const names = Object.keys(await readTab(page));
  if (!names.length) note(`settings, ${tab}: nothing to change on it`);
  for (const name of names) {
    const before = { shown: (await readTab(page))[name], stored: await stored(page) };
    await page.evaluate((wanted) => {
      const [, kind, label] = /^(\w+) (.*)$/.exec(wanted)!;
      const named = (selector: string) => [...document.querySelectorAll<HTMLElement>(`.settings .main ${selector}`)].find((el) => el.getAttribute('aria-label') === label);
      if (kind === 'switch') named('[role=switch]')?.click();
      else if (kind === 'choice') {
        const others = [...named('.seg')!.querySelectorAll<HTMLButtonElement>('button[aria-pressed=false]:not(:disabled)')];
        others.at(-1)?.click();
      } else {
        const slider = named('input[type=range]') as HTMLInputElement;
        slider.value = String(Number(slider.value) + Number(slider.step) * (slider.value === slider.max ? -2 : 1));
        slider.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }, name);
    for (let tries = 0; tries < 50 && ((await readTab(page))[name] === before.shown || await stored(page) === before.stored); tries++) await page.waitForTimeout(60);
    if ((await readTab(page))[name] === before.shown) note(`settings, ${tab}: "${name}" does not change`);
    else if (await stored(page) === before.stored) note(`settings, ${tab}: "${name}" changes but is not saved`);
  }
  return readTab(page);
}

const TABS = ['General', 'Controls', 'Graphics'];
export async function settings(page: Page, note: Note) {
  const openTab = async (tab: string) => {
    await page.locator('.settings[role=dialog] [role=tab]').filter({ hasText: tab }).first().click();
    await page.waitForTimeout(150);
  };
  await press(page, 'Settings');
  const wanted: Record<string, Record<string, string>> = {};
  for (const tab of TABS) {
    await openTab(tab);
    wanted[tab] = await changeTab(page, tab, note);
  }
  await page.addInitScript(() => {
    new MutationObserver((_, all) => { if (document.querySelector('.welcome')) { Object.assign(globalThis, { __welcomed: true }); all.disconnect(); } }).observe(document, { childList: true, subtree: true });
  });
  await page.reload();
  // The welcome, which this turned on. It goes by itself after 3 s (WelcomeScreen.vue), before a slow computer has pressed its button.
  await page.waitForFunction(() => '__welcomed' in globalThis, undefined, { timeout: SLOW }).catch(() => note('settings: no welcome, though it was turned on'));
  await Promise.race([page.locator('.welcome .continue').click({ timeout: SLOW }).catch(() => { /* gone by itself */ }), page.locator('.welcome').waitFor({ state: 'detached', timeout: SLOW })]);
  await press(page, 'Settings');
  for (const tab of TABS) {
    await openTab(tab);
    const now = await readTab(page);
    for (const [name, value] of Object.entries(wanted[tab])) {
      if (now[name] !== value) note(`settings, ${tab}: "${name}" was ${value}, and ${now[name]} after a reload`);
    }
  }
}

/** Mode 2, an Xbox-style pad's axes: where each stick is put, and which control must read which way. */
const STICKS: { does: string; axes: number[]; control: string; way: 1 | -1 }[] = [
  { does: 'left stick forward is more power', axes: [0, -1, 0, 0], control: 'Power', way: 1 },
  { does: 'left stick right is yaw right', axes: [1, 0, 0, 0], control: 'Yaw', way: 1 },
  { does: 'right stick right is roll right', axes: [0, 0, 1, 0], control: 'Roll', way: 1 },
  { does: 'right stick forward is nose down', axes: [0, 0, 0, -1], control: 'Pitch', way: -1 },
  { does: 'right stick back is nose up', axes: [0, 0, 0, 1], control: 'Pitch', way: 1 },
];
const row = (page: Page, control: string) => page.locator('.cs .row').filter({ hasText: control }).first();
/** What a control reads, once it is past 0.8 the way asked; as it is after 5 s if it never is (GitHub draws
 *  a few frames a second). */
async function reads(page: Page, control: string, way: 1 | -1) {
  const until = Date.now() + SLOW;
  for (;;) {
    const value = Number(await row(page, control).locator('.value').innerText());
    if (value * way > 0.8 || Date.now() > until) return value;
    await page.waitForTimeout(100);
  }
}
async function sticksRight(page: Page, note: Note, when: string) {
  for (const { does, axes, control, way } of STICKS) {
    await page.evaluate((a) => { Object.assign(globalThis, { __axes: a }); }, axes);
    const value = await reads(page, control, way);
    if (!(value * way > 0.8)) note(`controller setup, ${when}: ${does}, but ${control} reads ${value}`);
  }
  await page.evaluate(() => { Object.assign(globalThis, { __axes: [0, 0, 0, 0] }); });
}

export async function setup(page: Page, note: Note) {
  const dialog = page.locator('.cs');
  const open = async () => {
    await press(page, 'Settings');
    await page.locator('.settings[role=dialog] [role=tab]').filter({ hasText: 'Controls' }).first().click();
    await press(page, 'Controller config');
    await dialog.waitFor();
  };
  // The usual controls are the default settings: the note says so, and offers nothing to load.
  const defaults = dialog.getByText('you are using the default settings');
  const loadUsual = dialog.getByRole('button', { name: 'Load its usual controls' });
  await open();
  await sticksRight(page, note, 'first connected');
  await defaults.waitFor({ timeout: SLOW }).catch(() => note('controller setup: the default settings are not said'));
  if (await loadUsual.count()) note('controller setup: the default settings still offer to load the usual controls');
  // Esc closes the setup and no more.
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  if (!await page.locator('.settings[role=dialog]').isVisible()) note('controller setup: Esc closed the settings behind it too');
  // Turned round, and back with the usual controls.
  await press(page, 'Controller config');
  await row(page, 'Pitch').getByRole('button', { name: 'Edit' }).click();
  await press(page, 'Invert', '.cs button');
  await page.evaluate(() => { Object.assign(globalThis, { __axes: [0, 0, 0, 1] }); });
  const turned = await reads(page, 'Pitch', -1);
  if (!(turned < -0.8)) note(`controller setup: Pitch reads ${turned} after Invert`);
  await page.evaluate(() => { Object.assign(globalThis, { __axes: [0, 0, 0, 0] }); });
  // Changed: the note says its usual controls are known, and offers to load them.
  await dialog.getByText('its usual controls are known').waitFor({ timeout: SLOW }).catch(() => note('controller setup: a changed control does not say its usual controls are known'));
  await loadUsual.waitFor({ timeout: SLOW }).catch(() => note('controller setup: a changed control does not offer to load the usual controls'));
  await press(page, 'Load its usual controls', '.cs button');
  await defaults.waitFor({ timeout: SLOW }).catch(() => note('controller setup: loaded, but the default settings are not said again'));
  await sticksRight(page, note, 'its usual controls loaded');
  // Centring the sticks is calibration, not a change: still the default settings, nothing to load.
  await page.evaluate(() => { Object.assign(globalThis, { __axes: [0.06, 0, 0, 0] }); }); // a stick resting off its centre
  await press(page, 'Centre the sticks', '.cs button');
  await page.evaluate(() => { Object.assign(globalThis, { __axes: [0, 0, 0, 0] }); });
  if (await loadUsual.count()) note('controller setup: centring the sticks counts as a change');
  await page.locator('.cs .ft .primary').click();
  await dialog.waitFor({ state: 'detached' });
  if (!/"mapping":\{/.test(await stored(page))) note('controller setup: saved, but the profile has no controller');
  await page.reload();
  await open();
  await sticksRight(page, note, 'saved and reloaded');
  await defaults.waitFor({ timeout: SLOW }).catch(() => note('controller setup: saved and reopened, the default settings are not said'));
}

/** Power put on two buttons, then on a trigger: a button asks for the other way too, a trigger does not. */
export async function powerInputs(page: Page, note: Note) {
  await press(page, 'Settings');
  await page.locator('.settings[role=dialog] [role=tab]').filter({ hasText: 'Controls' }).first().click();
  await press(page, 'Controller config');
  await page.locator('.cs').waitFor();
  const power = row(page, 'Power'), said = power.locator('[role=status]');
  const put = (state: { __down?: number[]; __trigger?: number }) => page.evaluate((s) => { Object.assign(globalThis, s); }, state);
  const expect = async (words: string, does: string) => {
    await said.filter({ hasText: words }).waitFor({ timeout: SLOW }).catch(async () => note(`power inputs: ${does}, and it says "${await said.innerText().catch(() => 'nothing')}"`));
  };
  const reassign = async () => {
    await power.getByRole('button', { name: 'Edit' }).click();
    await power.getByRole('button', { name: 'Reassign' }).click();
  };
  const near = async (value: number, does: string) => {
    let now = NaN;
    for (const until = Date.now() + SLOW; Date.now() < until && !(Math.abs(now - value) < 0.03);) { await page.waitForTimeout(100); now = Number(await power.locator('.value').innerText()); }
    if (!(Math.abs(now - value) < 0.03)) note(`power inputs: ${does}, and Power reads ${now}, not ${value}`);
  };
  const press1 = async (button: number) => { await put({ __down: [button] }); await page.waitForTimeout(800); await drawn(page); await put({ __down: [] }); await drawn(page); };
  // The buttons used below, off whatever the shipped controller has on them. The flight mode keeps its own.
  for (const name of ['Reset', 'Reset view', 'Fast forward', 'Flaps']) {
    const one = page.locator('.cs .row').filter({ has: page.getByText(name, { exact: true }) }).first();
    const edit = one.getByRole('button', { name: 'Edit' });
    if (!await edit.isVisible()) continue;
    await edit.click();
    await one.getByRole('button', { name: 'Clear' }).click();
  }
  const modeButton = Number(/Button (\d+)/.exec(await row(page, 'Flight mode').innerText())?.[1]) - 1;
  if (!(modeButton >= 0)) { note('power inputs: the flight mode is on no button'); return; }
  await reassign();
  await press1(modeButton);
  await expect('already used for Flight mode', 'a button of another control pressed');
  await press1(10);
  await expect('Now the other way', 'one button pressed');
  await press1(11);
  await power.getByRole('button', { name: 'Use it' }).click();
  await near(0.5, 'on two buttons, let go');
  await put({ __down: [10] });
  await near(1, 'the first button held');
  await put({ __down: [11] });
  await near(0, 'the second button held');
  await put({ __down: [] });
  await reassign();
  if (await power.locator('.middle').isVisible()) note('power inputs: buttons ask what the middle of a stick means');
  for (const v of [0.3, 0.7, 1, 0.5, 0]) { await put({ __trigger: v }); await page.waitForTimeout(v === 1 ? 1200 : 300); await drawn(page); }
  await power.getByRole('button', { name: 'Use it' }).click({ timeout: SLOW }).catch(() => note('power inputs: a trigger pulled is not taken'));
  await near(0, 'on a trigger, let go');
  await put({ __trigger: 0.4 });
  await near(0.4, 'the trigger part way');
  await put({ __trigger: 0 });
  // A switch: the button of another control is not taken either, and says so.
  const flaps = row(page, 'Flaps');
  await flaps.getByRole('button', { name: 'Assign' }).click();
  await press1(modeButton);
  await flaps.getByText('already used for Flight mode').waitFor({ timeout: SLOW }).catch(() => note('power inputs: flaps on the flight mode\'s button say nothing'));
}

/** The d-pad looks around, as four buttons (a gamepad's) and as a hat (a flight stick's one axis with a
 *  value for each way); and it is not taken for another control while in use. */
export async function dPad(page: Page, note: Note) {
  const set = (state: { __axes?: number[]; __down?: number[]; __pad?: object }) => page.evaluate((s) => { Object.assign(globalThis, s); }, state);
  const open = async () => {
    if (!await page.locator('.settings[role=dialog]').isVisible()) await press(page, 'Settings');
    await page.locator('.settings[role=dialog] [role=tab]').filter({ hasText: 'Controls' }).first().click();
    await press(page, 'Controller config');
    await page.locator('.cs').waitFor();
  };
  const shows = async (control: string, words: string, does: string) => {
    const value = row(page, control).locator('.value');
    await value.filter({ hasText: words }).waitFor({ timeout: SLOW }).catch(async () => note(`d-pad, ${does}: ${control} reads "${await value.innerText().catch(() => 'nothing')}", not "${words}"`));
  };
  const LOOKS = [['up', 'Look up and down', 'Up'], ['right', 'Look left and right', 'Right'], ['down', 'Look up and down', 'Down'], ['left', 'Look left and right', 'Left']] as const;
  const looks = async (as: string, put: (way: number | null) => Promise<void>) => {
    for (const [i, [way, control, words]] of LOOKS.entries()) {
      await put(i);
      await shows(control, words, `${as}, ${way}`);
      await put(null);
      await shows(control, 'Ahead', `${as}, let go of ${way}`);
    }
  };
  await open();
  await looks('as buttons', (way) => set({ __down: way === null ? [] : [[12, 15, 13, 14][way]] }));
  // A HOTAS One in Chrome on Windows: its hat is the tenth axis, up at -1, each quarter turn 4/7 on, 9/7 let go.
  const hat = (value: number) => { const axes = Array<number>(10).fill(0); axes[9] = value; return axes; };
  const turn = (way: number | null) => set({ __axes: hat(way === null ? 9 / 7 : -1 + way * 4 / 7) });
  await set({ __down: [], __axes: hat(9 / 7), __pad: { id: 'T.Flight Hotas One (Vendor: 044f Product: b68d)', mapping: '', buttons: 15 } });
  await page.locator('.cs').waitFor({ state: 'detached', timeout: SLOW }).catch(() => note('d-pad: another controller, and the setup of the one unplugged stays open'));
  await open();
  await looks('as a hat', turn);
  const rescue = row(page, 'Rescue');
  await rescue.getByRole('button', { name: 'Assign' }).click();
  await turn(0);
  await rescue.getByText('already used for Look up and down').waitFor({ timeout: SLOW }).catch(() => note('d-pad: a hat in use, given to the rescue, says nothing'));
  await turn(null);
}

/** A window in front is the one the keyboard and a gamepad work (ui/windows.ts): the settings, and the bug report over them. */
export async function windows(page: Page, note: Note) {
  const tap = async (button: number) => {
    for (const down of [[button], []]) {
      await page.evaluate((d) => { Object.assign(globalThis, { __down: d }); }, down);
      await drawn(page);
    }
  };
  const inside = (window: string, does: string) => page.waitForFunction((w) => document.activeElement?.closest('[aria-modal]')?.matches(w), window, { timeout: SLOW })
    .catch(() => note(`windows: ${does}, and the focus is not in ${window}`));
  const opener = page.locator('.start button').filter({ hasText: 'Settings', visible: true }).first();
  await opener.focus();
  await page.keyboard.press('Enter');
  await inside('.settings', 'the settings opened');
  await page.keyboard.press('Shift+Tab');
  await inside('.settings', 'Shift+Tab before its first control');
  await page.keyboard.press('Tab');
  await inside('.settings', 'Tab after its last control');
  await page.keyboard.press('F9');
  await inside('.bug .dlg', 'the bug report opened');
  for (const button of [13, 13, 12, 15]) await tap(button);
  await inside('.bug .dlg', 'the d-pad used');
  await tap(1);
  await page.locator('.bug .dlg').waitFor({ state: 'detached', timeout: SLOW }).catch(() => note('windows: B does not close the bug report'));
  await inside('.settings', 'the bug report closed');
  await tap(1);
  await page.locator('.settings[role=dialog]').waitFor({ state: 'detached', timeout: SLOW }).catch(() => note('windows: B does not close the settings'));
  if (!await opener.evaluate((el) => el === document.activeElement)) note('windows: the settings closed, and the focus is not back on their button');
}

/** In flight, the ? beside the controller icon: an Xbox-style pad drawn, a flight stick as a list, and the
 *  keys; the flight waits, and Esc closes the card and no more. */
export async function controlsCard(page: Page, note: Note) {
  const card = page.getByRole('dialog').filter({ has: page.locator('#controls-card-title') });
  const says = (words: string, does: string) => card.getByText(words).filter({ visible: true }).first().waitFor({ timeout: SLOW })
    .catch(() => note(`controls card, ${does}: no "${words}"`));
  const open = () => page.getByRole('button', { name: 'What each control does' }).click({ timeout: SLOW });
  await page.locator('button.fly').first().click();
  await page.locator('button.fly').waitFor({ state: 'detached' });
  // A stick moved: the controller flies, and its icon shows.
  const move = async (axes: number[]) => {
    await drawn(page); // where it was has been read: a new flight's first frame takes the stick there as let go
    await page.evaluate((a) => { Object.assign(globalThis, { __axes: a }); }, axes);
    await page.locator('button.pad').waitFor({ timeout: SLOW });
  };
  await move([0, 0, 1, 0]);
  await open();
  if (!await card.locator('.pad-drawing').isVisible()) note('controls card: an Xbox-style controller is not drawn');
  await press(page, 'Keyboard', '[role=dialog] [role=tab]');
  await says('Flaps down', 'the keys');
  await page.keyboard.press('Escape');
  await card.waitFor({ state: 'detached', timeout: SLOW }).catch(() => note('controls card: Esc does not close it'));
  if (await page.locator('button.fly').isVisible()) note('controls card: Esc opened the menu too');
  await page.evaluate(() => { Object.assign(globalThis, { __axes: Array<number>(10).fill(0), __pad: { id: 'T.Flight Hotas One (Vendor: 044f Product: b68d)', mapping: '', buttons: 15 } }); });
  await page.waitForTimeout(500);
  await move([1, 0, 0, 0, 0, 0, 0, 0, 0, 9 / 7]);
  await open();
  await says('Pitch', 'a flight stick');
  if (await card.locator('.pad-drawing').isVisible()) note('controls card: a flight stick is drawn as a gamepad');
  if (!await card.locator('.hotas-drawing').isVisible()) note('controls card: a T.Flight HOTAS One is not drawn');
  await page.keyboard.press('Escape');
  await card.waitFor({ state: 'detached', timeout: SLOW }).catch(() => note('controls card: Esc does not close it (HOTAS)'));
  await page.evaluate(() => {
    Object.assign(globalThis, {
      __axes: [0, 0, 0, 0],
      __pad: { id: 'Nintendo Switch Joy-Con (L/R) (STANDARD GAMEPAD Vendor: 057e Product: 200e)', mapping: 'standard', buttons: 18 },
    });
  });
  await page.waitForTimeout(500);
  await move([0, 0, 1, 0]);
  await open();
  if (await card.locator('.pad-drawing').isVisible()) note('controls card: a Joy-Con pair is drawn as an Xbox gamepad');
  if (await card.locator('.hotas-drawing').isVisible()) note('controls card: a Joy-Con pair is drawn as a HOTAS');
  if (!await card.locator('.joycon-drawing').isVisible()) note('controls card: a Joy-Con pair is not drawn');
  await page.keyboard.press('Escape');
  await card.waitFor({ state: 'detached', timeout: SLOW }).catch(() => note('controls card: Esc does not close it (Joy-Con)'));
  await page.evaluate(() => {
    Object.assign(globalThis, {
      __axes: [0, 0, 0, 0],
      __pad: { id: 'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)', mapping: 'standard', buttons: 18 },
    });
  });
  await page.waitForTimeout(500);
  await move([0, 0, 1, 0]);
  await open();
  if (await card.locator('.pad-drawing').isVisible()) note('controls card: a Switch Pro is drawn as an Xbox gamepad');
  if (await card.locator('.hotas-drawing').isVisible()) note('controls card: a Switch Pro is drawn as a HOTAS');
  if (await card.locator('.joycon-drawing').isVisible()) note('controls card: a Switch Pro is drawn as a Joy-Con');
  if (!await card.locator('.switch-pro-drawing').isVisible()) note('controls card: a Switch Pro is not drawn');
  await page.keyboard.press('Escape');
  await card.waitFor({ state: 'detached', timeout: SLOW }).catch(() => note('controls card: Esc does not close it (Switch Pro)'));
  await page.evaluate(() => {
    Object.assign(globalThis, {
      __axes: [0, 0, -1, 0, 1, -1, -1, -1],
      __pad: { id: 'Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)', mapping: '', buttons: 24 },
    });
  });
  await page.waitForTimeout(500);
  await move([1, 0, -1, 0, 1, -1, -1, -1]);
  await open();
  if (await card.locator('.pad-drawing').isVisible()) note('controls card: a RadioMaster Pocket is drawn as an Xbox gamepad');
  if (await card.locator('.hotas-drawing').isVisible()) note('controls card: a RadioMaster Pocket is drawn as a HOTAS');
  if (await card.locator('.joycon-drawing').isVisible()) note('controls card: a RadioMaster Pocket is drawn as a Joy-Con');
  if (await card.locator('.switch-pro-drawing').isVisible()) note('controls card: a RadioMaster Pocket is drawn as a Switch Pro');
  if (!await card.locator('.pocket-drawing').isVisible()) note('controls card: a RadioMaster Pocket is not drawn');
}

/** Clicks `what` (saying `words`, if given) in the frame that `when` shows. The guided calibration moves on by
 *  itself 3 s after it finds something: Playwright's own click, sent from outside, came too late on GitHub,
 *  and waited for a button that was gone. */
const clickOnce = (page: Page, when: string, what = when, words = '') => page.waitForFunction(([shown, target, text]) => {
  const it = document.querySelector(shown) && [...document.querySelectorAll<HTMLElement>(target)].find((el) => !text || el.textContent?.trim() === text);
  if (it) { it.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); it.click(); }
  return !!it;
}, [when, what, words] as const, { timeout: SLOW, polling: 'raf' });

/** Next, until the calibration's title is no longer `was`: pressed here, or gone on by itself. */
const goOn = (page: Page, was: string) => page.waitForFunction((title) => {
  if (document.querySelector('.gc h1')?.textContent?.trim() !== title) return true;
  document.querySelector<HTMLButtonElement>('.gc .ft .primary:not(:disabled)')?.click();
  return false;
}, was, { timeout: SLOW, polling: 'raf' });
/** All the sticks to both ends and back, each long enough for the page to read it, however slowly it draws. */
async function sweep(page: Page, rest: number[]) {
  for (const axes of [[-1, -1, -1, -1], [1, 1, 1, 1], rest]) {
    await page.evaluate((a) => { Object.assign(globalThis, { __axes: a }); }, axes);
    await page.waitForTimeout(250);
    await drawn(page);
  }
}

/** The guided calibration, start to save, on a pad with the browsers' standard layout: each control
 *  found where it was moved, and read the right way after. */
export async function guided(page: Page, note: Note) {
  const gc = page.locator('.gc'), next = gc.locator('.ft .primary'), title = gc.locator('h1');
  const set = (axes: number[], down: number[] = []) => page.evaluate(([a, d]) => { Object.assign(globalThis, { __axes: a, __down: d }); }, [axes, down] as const);
  const REST = [0, 0, 0, 0];
  const past = async (was: string) => { while (await title.innerText() === was) await page.waitForTimeout(50); };
  /** Moves one thing, and goes on once it is found. */
  const give = async (what: string, axes: number[], down: number[] = [], pick?: string) => {
    const was = await title.innerText();
    await set(axes, down);
    // Found, or gone on already.
    const found = await (pick ? clickOnce(page, '.gc .status .got', '.gc .status .alts button', pick)
      : page.waitForFunction((title) => document.querySelector('.gc .status .got') || document.querySelector('.gc h1')?.textContent?.trim() !== title, was, { timeout: SLOW, polling: 'raf' }))
      .then(() => true, () => false);
    if (!found) { note(`guided calibration: ${what} is not found`); return; }
    await set(REST);
    await goOn(page, was);
  };
  await press(page, 'Settings');
  await page.locator('.settings[role=dialog] [role=tab]').filter({ hasText: 'Controls' }).first().click();
  await press(page, 'Controller config');
  await press(page, 'Guided calibration', '.cs button');
  if (!await gc.locator('.card').isVisible()) note('guided calibration: it does not start by asking for the controller');
  await next.click();
  if (!await gc.locator('.pad-drawing svg').isVisible()) note('guided calibration: the Xbox controller is not drawn');
  const range = await title.innerText(); // before: it may go on by itself
  await sweep(page, REST);
  await goOn(page, range);
  await title.filter({ hasText: 'Give it full power' }).waitFor({ timeout: SLOW }); // the rest, read by itself
  await give('power', [0, -1, 0, 0], [], 'Holds (full-size airplanes)');
  // The stick just used, moved again: not taken, and it says for what it is used.
  const used = gc.locator('.status .warn');
  await set([0, -1, 0, 0]);
  await used.filter({ hasText: 'already used for Power' }).waitFor({ timeout: SLOW }).catch(() => note('guided calibration: the power stick moved for yaw says nothing'));
  await set(REST);
  await give('yaw', [1, 0, 0, 0]);
  await give('pitch', [0, 0, 0, 1]);
  // Held until it goes on by itself, then let go: a stick on its way back is no try.
  const roll = await title.innerText();
  await set([0, 0, 1, 0]);
  await past(roll);
  // A page to read: it moves on by itself, until the ✕ or a click anywhere.
  await clickOnce(page, '.gc .auto', '.gc .stay').catch(() => note('guided calibration: the actions do not count down'));
  await set([0, 0, 0.5, 0]);
  await page.waitForTimeout(200);
  await set(REST);
  await page.waitForTimeout(300);
  if (await used.isVisible()) note('guided calibration: a stick let go counts as moved for the next step');
  if (await gc.locator('.auto').isVisible()) note('guided calibration: the ✕ does not stop the countdown');
  const mode = gc.locator('.card .line').filter({ hasText: 'Flight mode' });
  if (!await mode.getByRole('button', { name: 'Remove' }).isVisible()) note('guided calibration: the flight mode the controller already had is not shown');
  await mode.getByRole('button', { name: 'Remove' }).click();
  // The flaps too, whatever the shipped controller has them on: RB, A and the guide button are then free.
  const flaps = gc.locator('.card .line').filter({ hasText: 'Flaps' });
  if (await flaps.getByRole('button', { name: 'Remove' }).isVisible()) await flaps.getByRole('button', { name: 'Remove' }).click();
  await mode.getByRole('button', { name: 'Add', exact: true }).click();
  await set(REST, [5]);
  await mode.locator('.warn').filter({ hasText: 'Got it' }).waitFor({ timeout: SLOW }).catch(() => note('guided calibration: the flight mode finds no button'));
  await set(REST);
  await mode.getByRole('button', { name: 'Remove' }).waitFor({ timeout: SLOW });
  // More actions: the flaps, down on one button and up on another.
  for (const [does, button] of [['Add', 0], ['Add step back', 16]] as const) {
    await flaps.getByRole('button', { name: does, exact: true }).click();
    await set(REST, [button]);
    await flaps.locator('.warn').filter({ hasText: 'Got it' }).waitFor({ timeout: SLOW }).catch(() => note(`guided calibration: ${does} finds no button`));
    await set(REST);
    await flaps.getByRole('button', { name: 'Remove' }).waitFor({ timeout: SLOW });
  }
  await next.click();
  await next.click(); // save
  await gc.waitFor({ state: 'detached' });
  if (!await page.locator('.cs').isVisible()) note('guided calibration: opened from the setup, it does not go back there');
  if (!/"throttle":\{[^}]*"stays":true/.test(await stored(page))) note('guided calibration: the power is not kept with the stick let go');
  if (!/"flightMode":\{/.test(await stored(page))) note('guided calibration: saved without the flight mode');
  if (!/"flaps":\{[^}]*"channel":4[^}]*"opposite":\{[^}]*"channel":20\b/.test(await stored(page))) note('guided calibration: the flaps are not on the two buttons');
  await page.reload();
  await press(page, 'Settings');
  await page.locator('.settings[role=dialog] [role=tab]').filter({ hasText: 'Controls' }).first().click();
  await press(page, 'Controller config');
  await sticksRight(page, note, 'calibrated');
  await again(page, note);
}

/** The guided calibration on a controller already set up, whose left stick is worn: it rests at 0.64 up and
 *  down (an Xbox One pad's, measured). Its power is half there, and its buttons stay as they were. */
async function again(page: Page, note: Note) {
  const REST = [-0.05, 0.64, 0, 0];
  const gc = page.locator('.gc'), next = gc.locator('.ft .primary'), title = gc.locator('h1');
  const set = (axes: number[]) => page.evaluate((a) => { Object.assign(globalThis, { __axes: a }); }, axes);
  const power = page.locator('.cs .row').filter({ hasText: 'Power (throttle)' });
  const half = async (when: string) => {
    await page.waitForTimeout(300);
    const now = await power.locator('.value').innerText();
    if (now !== '0.50') note(`worn stick: ${when} it rests at ${now} power, not half`);
  };
  await set(REST);
  if (!await power.getByText('Let go of the stick').isVisible()) note('controller setup: what letting go of the power stick does is not on its page');
  await page.locator('.cs').getByRole('button', { name: 'Centre the sticks' }).click();
  const middle = power.locator('.middle select');
  if (await middle.count()) await middle.selectOption({ label: 'Goes to half' });
  await half('centred,');
  await page.locator('.cs').getByRole('button', { name: 'Guided calibration' }).click();
  await gc.locator('h1').click(); // reading: it stays
  await next.click();
  const range = await title.innerText(); // before: it may go on by itself
  await sweep(page, REST);
  await goOn(page, range);
  for (const axes of [[-0.05, -1, 0, 0], [1, 0.64, 0, 0], [-0.05, 0.64, 0, 1], [-0.05, 0.64, 1, 0]]) {
    await gc.locator('.status .links').waitFor({ timeout: SLOW });
    const was = await title.innerText();
    await set(axes);
    await clickOnce(page, '.gc .status .got', '.gc h1');
    await set(REST);
    await page.waitForTimeout(200);
    if (await gc.locator('.auto').isVisible()) note('worn stick: a click does not stop the countdown');
    await goOn(page, was);
  }
  for (const name of ['Flight mode', 'Flaps']) {
    if (!await gc.locator('.card .line').filter({ hasText: name }).getByRole('button', { name: 'Remove' }).isVisible()) note(`guided calibration again: ${name} is gone`);
  }
  await next.click();
  await next.click();
  await gc.waitFor({ state: 'detached' });
  await half('calibrated,');
  const kept = await stored(page);
  if (!/"flightMode":\{/.test(kept) || !/"flaps":\{[^}]*"channel":4\b/.test(kept)) note('guided calibration again: the buttons are not saved');
}

/** The report a flight that cannot start leaves in the console (App.vue, fly). */
export const FAILS_AS = 'flight_start';
export async function failedFlight(page: Page, note: Note) {
  // A race in a place that is not there, as the track builder sends its tests.
  await page.evaluate((hash) => { location.hash = hash; }, testTrackHash({ ...TRACKS[0], id: 'nowhere', map: 'nowhere' }));
  await page.locator('.hint').filter({ hasText: /could not be loaded|isn't downloaded/ }).waitFor({ timeout: SLOW })
    .catch(() => note('a flight that cannot be loaded says nothing'));
  const fly = page.locator('button.fly').first();
  if (!await fly.isVisible()) await press(page, /Free flight/);
  await fly.click();
  await page.locator('button.fly').waitFor({ state: 'detached', timeout: SLOW }).catch(() => note('no flight starts after one that failed'));
}

/** A flight's code is all there once the menu has been up for a moment (flightCode.ts): after Fly no file of it is asked for. */
const flightCode = (preset: GraphicsPreset) => Object.assign(async (page: Page, note: Note) => {
  let asked = Date.now();
  const late = new Set<string>();
  const code = (request: Request) => { if (/\.[jt]s(\?|$)/.test(request.url())) { asked = Date.now(); if (flying) late.add(new URL(request.url()).pathname.split('/').pop()!); } };
  let flying = false;
  page.on('request', code);
  await page.locator('.stage .drag').waitFor({ timeout: SLOW });
  do await page.waitForTimeout(500); while (Date.now() - asked < 3000);
  flying = true;
  await page.locator('button.fly').first().click();
  await page.locator('button.fly').waitFor({ state: 'detached', timeout: SLOW });
  await page.locator('.race-loading').waitFor({ state: 'detached', timeout: SLOW });
  for (let i = 0; i < 5; i++) { await page.keyboard.press('v'); await page.waitForTimeout(600); } // every view
  if (late.size) note(`flight code, ${preset}: asked for only after Fly, and not loaded by flightCode.ts: ${[...late].join(', ')}`);
}, {
  before: (page: Page) => page.addInitScript((graphics) => {
    const profile = JSON.parse(localStorage.getItem('f-light.profile')!);
    localStorage.setItem('f-light.profile', JSON.stringify({ ...profile, graphics }));
  }, withPreset(defaultProfile().graphics, preset, false)),
});
export const flightCodeLow = flightCode('low'), flightCodeUltra = flightCode('ultra');

/** The places index each silent-server page holds back until let go; over: it is not asked any more. */
const heldIndex = new WeakMap<Page, { letGo(): void; over(): void }>();
/** A server that never answers does not hold up a flight to a place that is here; and a start that takes long can be called off. */
export async function silentServer(page: Page, note: Note) {
  const fly = page.locator('button.fly').first(), cancel = page.getByRole('button', { name: 'Cancel', exact: true });
  await fly.click();
  await cancel.waitFor({ timeout: SLOW }).catch(() => note('a start that takes long cannot be called off'));
  if (!await page.locator('[inert] button.fly').count()) note('the menu can be used while a flight loads');
  await cancel.click();
  if (await page.locator('[inert]').count()) note('the menu does not come back after Cancel');
  heldIndex.get(page)?.letGo();
  await fly.click();
  // The game waits 3 s for the server (PATIENCE_MS, platform/places.ts), then loads the place itself, which on CI's
  // software graphics can take longer than 10 s even when nothing holds it up; a server that does hold it still fails.
  await fly.waitFor({ state: 'detached', timeout: process.env.CI ? SLOW : 10_000 })
    .catch(() => note('a silent places server holds up a flight to a packed place'));
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  heldIndex.get(page)?.over();
}
/**
 * Before the game opens: its places server never answers, and the place index waits. Set before, not by a reload
 * while the menu still loads its shaders: Firefox reports each file a reload stops, and the page being left the
 * shaders it then cannot build (6 of 7 Firefox failures in December, the retry on a fresh page too).
 * The index begins to answer at once and its end waits: the game gives up on an answer that does not begin in 15 s
 * (platform/fetchAnswer.ts) and reports it, and on a slow computer Cancel was pressed later than that.
 */
silentServer.before = async (page: Page) => {
  await page.route('**/places-dev/**', () => undefined);
  const index = readFileSync(join(root, 'public/places/index.json')), waiting = new Set<ServerResponse>();
  let gone = false;
  const server = createServer((_, answer) => {
    answer.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    if (gone) answer.end(index);
    else { answer.write(' '); waiting.add(answer); } // a space before JSON is nothing
  });
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done); });
  const { port } = server.address() as AddressInfo;
  await page.route('**/places/index.json', (route) => route.continue({ url: `http://127.0.0.1:${port}/` }));
  heldIndex.set(page, {
    letGo() { gone = true; for (const answer of waiting) answer.end(index); },
    over() { server.close(); server.closeAllConnections(); },
  });
};

/** FPV goggles on a computer: what lies over the flight once for each eye, no buttons until a tap, and the menu as ever. */
export async function goggles(page: Page, note: Note) {
  const eyes = page.locator('.eye'), buttons = page.locator('nav.qb'), fly = page.locator('button.fly').first();
  await fly.waitFor();
  // As a player does: a page opened again while a slow computer still fetches the shaders fails.
  await press(page, 'Settings');
  await page.locator('.settings[role=dialog] [role=tab]').filter({ hasText: 'Graphics' }).first().click();
  await page.getByRole('group', { name: 'FPV goggles' }).getByRole('button', { name: 'Same image twice' }).click();
  await page.locator('.settings[role=dialog]').getByRole('button', { name: 'Done' }).click(); // Esc would leave the full screen first
  await fly.click();
  await fly.waitFor({ state: 'detached', timeout: SLOW });
  const later = page.locator('.strip button').last();
  if (await later.isVisible()) await later.click(); // the new controller's note comes first, for some seconds
  await eyes.nth(1).waitFor({ state: 'attached', timeout: SLOW }).catch(() => note('goggles: the flight is not shown once for each eye'));
  const each = await eyes.locator('.osd').count();
  if (each !== 2) note(`goggles: the readouts are there ${each} times, not once for each eye`);
  await buttons.waitFor({ state: 'detached', timeout: SLOW }).catch(() => note('goggles: the buttons stay over the view'));
  await page.mouse.click(450, 200);
  await buttons.waitFor({ timeout: SLOW }).catch(() => note('goggles: a tap does not bring the buttons'));
  await page.keyboard.press('Escape');
  await fly.waitFor({ timeout: SLOW });
  if (await eyes.count()) note('goggles: the menu is split too');
}

/** A new flight from the menu, not Resume, and it is up. */
async function flyNow(page: Page) {
  await page.locator('button.fly').last().click({ timeout: SLOW });
  await page.locator('button.fly').first().waitFor({ state: 'detached', timeout: SLOW });
  await page.locator('.race-loading').waitFor({ state: 'detached', timeout: SLOW });
}
/** The next flight takes the last one's view and flight mode, unless a lesson had set them (bug report 1231-STTWZ). */
export async function remembered(page: Page, note: Note) {
  const view = page.locator('button[aria-label^="Change view"]').first();
  const views = async () => (JSON.parse(await stored(page)) as Profile).views;
  const sees = async (name: string, when: string) => {
    const now = await view.getAttribute('aria-label', { timeout: SLOW });
    if (!now?.includes(name)) note(`remembered: ${when} is in "${now}", not ${name}`);
  };
  const again = async () => {
    await page.keyboard.press('Escape');
    await page.locator('button.fly').first().waitFor({ timeout: SLOW });
    await flyNow(page);
  };
  await flyNow(page);
  await sees('Ground', 'the first flight ever');
  if (Object.keys(await views()).length) note('remembered: a view nobody chose is kept');
  for (let i = 0; i < 3; i++) await page.keyboard.press('KeyV');
  await sees('Chase', 'after three views on');
  await again();
  await sees('Chase', 'the flight after one flown in chase');

  // A lesson flies its own view and mode, and leaves the pilot's: Sport, as no lesson of an airplane's first track has.
  const mode = async () => (JSON.parse(await stored(page)) as Profile).flight.assist;
  await page.keyboard.press('KeyM');
  if (await mode() !== 'sport') note(`remembered: the flight mode key picks ${await mode()}, not sport`);
  const toMode = async (words: RegExp) => {
    await page.keyboard.press('Escape');
    await page.locator('button.fly').first().waitFor({ timeout: SLOW });
    await page.locator('button[aria-label="Back"]').click({ timeout: SLOW });
    await press(page, words);
  };
  await toMode(/Guided lessons/);
  await flyNow(page);
  await page.locator('.training-hud').waitFor({ timeout: SLOW });
  if (await mode() !== 'sport') note(`remembered: a lesson leaves the pilot's flight mode at ${await mode()}, not sport`);
  if ((await views()).cadet !== 'chase') note('remembered: a view of a lesson is kept');
  await toMode(/Free flight/);
  await flyNow(page);
  await page.locator('button[aria-label="Change flight mode, now Sport"]').waitFor({ timeout: SLOW }).catch(() => note('remembered: the flight after a lesson is not in the mode chosen before it'));
  await sees('Chase', 'the flight after a lesson');

  // The controller's flight mode button picks another, for the flights after it too, until one is tapped in the menu.
  const bySwitch = async (is: boolean, when: string) => {
    await page.locator('.osd .flightData dd').filter({ hasText: is ? '(switch)' : /^Sport$/ }).waitFor({ timeout: SLOW }).catch(() => note(`remembered: ${when} the controller's flight mode is ${is ? 'forgotten' : 'still flown'}`));
  };
  const button = (down: number[]) => page.evaluate((buttons) => { Object.assign(globalThis, { __down: buttons }); }, down);
  await button([0]); // A, in its usual setup
  await page.waitForTimeout(300);
  await drawn(page);
  await button([]);
  await bySwitch(true, 'as its button is pressed');
  await page.keyboard.press('Escape');
  await page.locator('button.fly').first().click({ timeout: SLOW }); // Resume
  await bySwitch(true, 'after Resume');
  await again();
  await bySwitch(true, 'in the next flight');
  await page.keyboard.press('Escape');
  await page.locator('.assists button[aria-pressed=true]').first().click({ timeout: SLOW });
  await page.locator('button.fly').first().click({ timeout: SLOW });
  await bySwitch(false, 'with a mode tapped in the menu');
}

/** Where to start: RC aircraft by a tap on the map, not on water; a full-size airplane only at the named places. */
export async function starts(page: Page, note: Note) {
  const place = page.locator('.start-place'), fly = page.locator('button.fly').first(), said = page.locator('.starts .say');
  const state = () => page.evaluate(() => JSON.stringify({ w: innerWidth, h: innerHeight, els: ['.start', '.starts', '.map', '.starts canvas', '.list', '.tip', 'section.strip'].map((q) => { const e = document.querySelector(q === '.map' ? '.starts .map' : q === '.list' ? '.starts .list' : q); if (!e) return [q]; const r = e.getBoundingClientRect(); return [q, r.x, r.y, r.width, r.height, e.scrollLeft, e.scrollTop, e.scrollWidth, e.scrollHeight]; }) }));
  const onMap = async (x: number, y: number) => {
    console.log('STARTS click', x, y, await state());
    await page.locator('.starts canvas').click({ position: { x, y }, timeout: 15000 }).catch(async (err: unknown) => { console.log('STARTS failed', x, y, await state()); throw err; });
  };
  const chosen = () => page.evaluate(() => (JSON.parse(localStorage.getItem('f-light.profile')!) as { flight: { start?: { at?: number[]; id?: string } } }).flight.start);
  await place.waitFor({ timeout: SLOW });
  await place.click();
  await said.waitFor({ state: 'detached', timeout: SLOW });
  console.log('STARTS before', await state());
  const box = (await page.locator('.starts canvas').boundingBox())!;
  console.log('STARTS box', JSON.stringify(box), await state());
  await slowWater(page, note, box, onMap);
  await place.click();
  await page.locator('.starts .names button').first().click(); // the usual place, round which the map opens again
  await page.locator('.starts .done').click();
  await place.click();
  await said.waitFor({ state: 'detached', timeout: SLOW });
  await onMap(box.width - 12, 12); // the sea north-east of Marshfield
  await said.waitFor({ timeout: SLOW }).catch(() => note('starts: the sea was taken as a place to start'));
  await onMap(box.width * 0.3, box.height * 0.45);
  await page.locator('.facing').waitFor({ timeout: SLOW }).catch(() => note('starts: a tap on land picks no place'));
  await page.locator('.starts .done').click();
  await fly.click();
  await fly.waitFor({ state: 'detached', timeout: SLOW });
  await page.locator('.race-loading').waitFor({ state: 'detached', timeout: SLOW }).catch(() => note('starts: the flight stays held'));
  if (!(await chosen())?.at) note('starts: the flight is not from the place tapped');
}

/** Far from the airport, where the world's water file is still on its way: "Start here" waits for it. Water keeps the map open; land, or no file, starts there. */
async function slowWater(page: Page, note: Note, box: { width: number; height: number }, onMap: (x: number, y: number) => Promise<void>) {
  const done = page.locator('.starts .done'), files = /\/water\/12\/.*\.bin/;
  let answer = () => {};
  const held = (body?: Buffer) => {
    // Also open for a request that comes after answer(): on a busy computer the button waits before the file is asked for.
    const open = new Promise<void>((go) => { answer = go; });
    return page.route(files, async (route) => {
      await open;
      await route.fulfill(body ? { body, contentType: 'application/octet-stream' } : { status: 404, body: '' });
    });
  };
  const tapped = async (x: number) => {
    await onMap(box.width * x, box.height * 0.45);
    await page.locator('.facing').waitFor({ timeout: SLOW }).catch(() => note('starts: a place tapped is not shown before its water is known'));
    // Looked for from before the press: the game waits 3 s for the file at most (StartPicker.vue), and on a busy computer the press itself can take that long to return.
    const waits = page.locator('.starts .done[aria-busy=true]').waitFor({ timeout: SLOW }).catch(() => note('starts: "Start here" does not say that it waits')).then(() => { answer(); });
    await done.click();
    await waits;
  };
  for (let i = 0; i < 4; i++) await page.locator('.starts .zoom button').last().click();
  await held(Buffer.from(encodeWorldWater(new Uint8Array(WATER_SIDE ** 2).fill(1))));
  await tapped(0.2);
  await page.locator('.starts .say').waitFor({ timeout: SLOW }).catch(() => note('starts: started from water, as its file came late'));
  if (await page.locator('.facing').count()) note('starts: a place found to be water stays picked');
  await page.unroute(files);
  await held();
  await tapped(0.8);
  await done.waitFor({ state: 'detached', timeout: SLOW }).catch(() => note('starts: "Start here" waits for ever'));
  if (!/own/i.test(await page.locator('.start-place').innerText())) note('starts: a place tapped just before "Start here" is lost');
  await page.unroute(files);
}

/** A flight saved with F8 and from the menu, for a bug report, and opened again: it plays with its bar, where and with what it was flown. */
export async function flightRecording(page: Page, note: Note) {
  await page.locator('button.fly').first().click();
  await page.locator('button.fly').waitFor({ state: 'detached' });
  // The flight is held under it, and F8 then has nothing to save (no download, only a hint).
  await page.locator('.race-loading').waitFor({ state: 'detached' });
  await page.evaluate(() => { Object.assign(globalThis, { __axes: [0, -1, 0, 0] }); });
  const saved = async (save: () => Promise<void>) => {
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: SLOW }), save()]);
    const path = await file.path(), recording = parseFlightRecording(JSON.parse(readFileSync(path, 'utf8')));
    if (!recording) note(`flight recording: ${file.suggestedFilename()} cannot be read back`);
    return { path, recording };
  };
  // Its seconds are the flight's, and a slow computer flies fewer than went by (GitHub: 1.2 in 4).
  let path = '', recording: ReturnType<typeof parseFlightRecording>, seconds = 0;
  for (const until = Date.now() + SLOW; seconds < 2 && Date.now() < until;) {
    await page.waitForTimeout(3000);
    ({ path, recording } = await saved(() => page.keyboard.press('F8')));
    if (!recording) return;
    seconds = recording.samples.at(-RECORDING_STRIDE)! - recording.samples[0];
  }
  if (seconds < 2) note(`flight recording: only ${seconds.toFixed(1)} s kept`);
  for (const [name, is] of Object.entries({ map: 'marshfield', aircraft: 'cadet', restartInPlace: undefined, scenery: undefined, view: undefined, build: undefined })) {
    const has = recording?.meta[name];
    if (is ? has !== is : has === undefined) note(`flight recording: its ${name} is ${has}`);
  }
  await page.keyboard.press('Escape');
  const paused = await saved(() => page.getByRole('button', { name: /^Save flight/ }).click({ timeout: SLOW }));
  await page.waitForTimeout(700);
  const later = await saved(() => page.getByRole('button', { name: /^Save flight/ }).click({ timeout: SLOW }));
  if (later.recording?.samples.length !== paused.recording?.samples.length) note('flight recording: it goes on while paused');

  const open = async (file: string | { name: string; mimeType: string; buffer: Buffer }) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: SLOW }), page.getByRole('button', { name: /^Play a saved flight/ }).click({ timeout: SLOW })]);
    await chooser.setFiles(file);
  };
  await open({ name: 'other.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await page.locator('.hint').filter({ hasText: 'no flight recording' }).waitFor({ timeout: SLOW }).catch(() => note('flight recording: another file is not refused'));
  await page.evaluate(() => { Object.assign(globalThis, { __axes: [0, 0, 0, 0] }); });
  await open(path);
  await page.locator('.start').waitFor({ state: 'detached', timeout: SLOW }).catch(() => note('flight recording: opened, no flight starts'));
  await page.locator('.replay').waitFor({ timeout: SLOW }).catch(() => note('flight recording: opened, its bar does not show'));
  // A page error while it plays would show, and so would a page that renders with every frame (the guard needs 3 s, and what is chosen is short).
  for (const until = Date.now() + 4500; Date.now() < until;) {
    await page.keyboard.press('r'); // from the start again
    await page.waitForTimeout(500);
  }
}

/** Picks each option of the first dropdown on the page in turn, and leaves each open a moment. */
async function openEach(page: Page) {
  // The races come last: before them there are only the empty one the page starts with, and maps.
  await page.locator('.builder:not([inert]) .bar label:first-of-type select optgroup option:not([value^="map/"])').first().waitFor({ state: 'attached' });
  const list = page.locator('.bar select').first();
  const values = await list.locator('optgroup option').evaluateAll((all) => all.map((o) => (o as HTMLOptionElement).value));
  for (const value of values) {
    if (!await list.locator(`option[value="${value}"]`).count()) continue;
    await list.selectOption(value);
    await page.waitForTimeout(150);
    await page.locator('.builder:not([inert])').waitFor();
  }
  if (values.length) await list.selectOption(values[0]); // the last is a map's scenery alone
  await page.locator('.builder:not([inert])').waitFor();
  return values.length;
}
const editing = (page: Page) => page.locator('.dirty, .state.unsaved').first().waitFor({ timeout: SLOW }).then(() => true, () => false);
/** The track builder: every race and map's scenery opened, a gate added and undone. Nothing is saved (playthrough.ts refuses it). */
export async function trackBuilder(page: Page, note: Note) {
  await page.locator('.left .steps li').first().waitFor();
  if (!await openEach(page)) note('track builder: no races');
  await press(page, /^(Square|Gate|Ring|Hoop|Pylon|Arch)/i, '.bar button');
  if (!await editing(page)) note('track builder: adding a gate changes nothing');
  await press(page, 'Undo');
}
/** The model editor with its catalogue open. */
async function catalogueOf(page: Page) {
  await page.setViewportSize({ width: 1280, height: 720 }); // wider than its view for phones (compact.css)
  await page.locator('.left .steps li').first().waitFor();
  const open = page.locator('.bar button.which'), cards = page.locator('.catalogue .card');
  await open.click();
  await cards.first().waitFor();
  return { open, cards };
}

/** The model editor's catalogue: every model's picture drawn. */
export async function modelPictures(page: Page, note: Note) {
  const { cards } = await catalogueOf(page);
  // A picture is drawn when its card comes into sight, from the same meshes and paint as the editor.
  for (const card of await cards.all()) {
    await card.scrollIntoViewIfNeeded();
    if (!await card.locator('img').waitFor({ timeout: SLOW }).then(() => true, () => false)) {
      note(`model editor: no picture of ${await card.getAttribute('data-id')}`);
    }
  }
}

/** The model editor: one model of each category opened, a box added and undone; then the same box on a phone. */
export async function modelEditor(page: Page, note: Note) {
  const { open, cards } = await catalogueOf(page);
  const kinds = page.locator('.catalogue .kinds button:not(:first-child)');
  const count = await kinds.count();
  if (!count) note('model editor: no categories');
  for (let i = 0; i < count; i++) {
    if (i) await open.click();
    // The catalogue comes back with the category looked at last, and a second press would clear it.
    await kinds.nth(i).click();
    const card = cards.last(), id = await card.getAttribute('data-id');
    await card.click();
    await page.locator('.catalogue').waitFor({ state: 'detached' });
    if (new URL(page.url()).searchParams.get('model') !== id) note(`model editor: ${id} was picked, but does not open`);
  }
  await press(page, /^Box/i, '.bar button');
  if (!await editing(page)) note('model editor: adding a box changes nothing');
  await press(page, 'Undo');
  // On a phone the tools and the parts open from the row at the bottom, one at a time.
  await page.setViewportSize({ width: 412, height: 780 });
  const rows = page.locator('.left .steps li'), undo = page.getByRole('button', { name: 'Undo' });
  await press(page, 'Parts', '.sheets button');
  await rows.first().waitFor();
  const before = await rows.count();
  await press(page, 'Tools', '.sheets button');
  await rows.first().waitFor({ state: 'hidden' });
  await press(page, /^Box/i, '.toolbox button');
  await press(page, 'Parts', '.sheets button');
  await rows.nth(before).waitFor({ timeout: SLOW }).catch(() => note('model editor, on a phone: adding a box does not list it'));
  await undo.click();
  await rows.nth(before).waitFor({ state: 'detached', timeout: SLOW }).catch(() => note('model editor, on a phone: undo leaves the box'));
}

/**
 * A bug reported in flight: the game waits, typing does not fly it, and the picture, the log and the flight go to the API. One
 * the server does not take waits on the device and goes once it is online, or at the next start.
 */
export async function bugReport(page: Page, note: Note) {
  const sent: string[] = [];
  let answer = 503;
  await page.route('**/v1/bugs', async (route) => {
    sent.push(route.request().postDataBuffer()?.toString('latin1') ?? '');
    await route.fulfill({ status: answer, contentType: 'application/json', body: '{}' });
  });
  await page.locator('button.fly').first().click();
  await page.locator('button.fly').waitFor({ state: 'detached' });
  await page.locator('.race-loading').waitFor({ state: 'detached' });
  await page.waitForTimeout(1500);
  await drawn(page); // flown at least a frame: before that there is no flight to send
  await page.keyboard.press('F9');
  await page.locator('.dlg .sheet:not(.waits)').waitFor({ timeout: SLOW }).catch(() => note('bug report: no picture of the screen'));
  await page.keyboard.type('rmv The wing');
  await page.locator('.dlg input[type=file]').setInputFiles([
    { name: 'my flight.json', mimeType: '', buffer: Buffer.from('{"mine":1}') }, { name: 'program.exe', mimeType: 'application/x-msdownload', buffer: Buffer.from('no') },
  ]);
  await page.locator('.dlg .refused').filter({ hasText: 'program.exe' }).waitFor({ timeout: SLOW }).catch(() => note('bug report: a file it cannot take is not named'));
  // Closed to look at something: what was written and added is still there.
  await page.keyboard.press('Escape');
  await page.keyboard.press('F9');
  await page.locator('.dlg .sheet:not(.waits)').waitFor({ timeout: SLOW });
  if (await page.locator('#bug-text').inputValue() !== 'rmv The wing' || await page.locator('.dlg .added li').count() !== 1) note('bug report: closing it loses the draft');
  const refused = page.waitForResponse((r) => r.url().endsWith('/v1/bugs'), { timeout: SLOW }).catch(() => note('bug report: not sent at once'));
  await page.keyboard.press('Control+Enter');
  await page.locator('.dlg .number').waitFor({ timeout: SLOW }).catch(() => note('bug report: not said to be kept'));
  const number = await page.locator('.dlg .number b').textContent({ timeout: SLOW }).catch(() => '') ?? '';
  await page.keyboard.press('Escape');
  if (await page.locator('.dlg').count()) note('bug report: Esc does not close it');
  if (await page.locator('button.fly').count()) note('bug report: a key typed in it, or its Esc, reached the game');
  await refused;
  answer = 201;
  const arrives = (when: string) => page.waitForResponse((r) => r.url().endsWith('/v1/bugs'), { timeout: SLOW }).catch(() => note(`bug report: one kept is not sent ${when}`));
  const again = arrives('once online');
  await page.context().setOffline(true);
  await page.context().setOffline(false);
  await again;
  // One the server does not answer keeps nobody waiting, and is not lost as the page goes.
  let held = true;
  await page.route('**/v1/bugs', (route) => (held ? undefined : route.fallback()));
  await page.keyboard.press('F9');
  await page.locator('.dlg .sheet:not(.waits)').waitFor({ timeout: SLOW });
  await page.keyboard.type('Gone meanwhile');
  for (const box of await page.locator('.dlg .along input').all()) await box.uncheck();
  await page.keyboard.press('Control+Enter');
  await page.locator('.dlg .number').waitFor({ timeout: SLOW }).catch(() => note('bug report: its number waits for the server'));
  await page.waitForTimeout(500);
  held = false;
  const next = arrives('at the next start');
  await page.reload();
  await next;
  if (!sent[2]?.includes('Gone meanwhile')) note('bug report: one on its way as the page went is lost');
  for (const part of ['flight', 'log']) if (sent[2]?.includes(` name="${part}"; filename`)) note(`bug report: the ${part} is sent though left out`);
  for (const [what, body] of [['at once', sent[0]], ['once online', sent[1]]] as const) {
    for (const part of ['rmv The wing', number, 'name="screenshot"', 'name="log"', 'name="flight"', '"map":"marshfield"', '{"mine":1}', '"added1":"my flight.json"']) if (!body?.includes(part)) note(`bug report, ${what}: no ${part}`);
  }
  await page.unroute('**/v1/bugs');
}

/**
 * Reports begun in flight and sent later: two pictures in one, drawn on, over a reload; opened, changed, deleted and sent from the
 * list. Nothing leaves the device before that.
 */
export async function bugDrafts(page: Page, note: Note) {
  const sent: string[] = [];
  let answer = 201;
  await page.route('**/v1/bugs', async (route) => {
    sent.push(route.request().postDataBuffer()?.toString('latin1') ?? '');
    await route.fulfill({ status: answer, contentType: 'application/json', body: '{}' });
  });
  const dialog = page.locator('.dlg'), small = dialog.locator('.strip button.small'), rows = dialog.locator('.drafts li');
  const button = (name: string | RegExp, within: Locator = dialog) => within.getByRole('button', { name, exact: typeof name === 'string' });
  const gone = (what: Locator, why: string) => what.waitFor({ state: 'detached', timeout: SLOW }).catch(() => note(`bug drafts: ${why}`));
  const start = async () => {
    await page.locator('button.fly').first().click();
    await page.locator('button.fly').waitFor({ state: 'detached' });
    await page.locator('.race-loading').waitFor({ state: 'detached' });
    await page.waitForTimeout(1500);
    await drawn(page);
  };
  const begin = async (words: string) => {
    await page.keyboard.press('F9');
    await dialog.locator('.sheet:not(.waits)').waitFor({ timeout: SLOW });
    await page.keyboard.type(words);
  };
  const keep = async (words: string) => {
    await begin(words);
    await button('Save draft').click();
    await gone(dialog, `"${words}" does not become a draft`);
  };
  /** Where the dialog's buttons are, from the moment it opens until its picture is there: one that moves under a finger is not pressed. */
  const still = async (when: string) => {
    const moved = await page.evaluate((slow) => new Promise<string[]>((resolve) => {
      const places = new Map<string, Set<number>>(), end = performance.now() + slow;
      const look = () => {
        const taken = document.querySelector('.dlg .under input') && !document.querySelector('.dlg .waits');
        for (const b of document.querySelectorAll('.dlg .head button, .dlg .acts button')) places.set(b.textContent, (places.get(b.textContent) ?? new Set()).add(Math.round(b.getBoundingClientRect().top)));
        if (!taken && performance.now() < end) return void requestAnimationFrame(look);
        requestAnimationFrame(() => {
          for (const b of document.querySelectorAll('.dlg .head button, .dlg .acts button')) places.get(b.textContent)?.add(Math.round(b.getBoundingClientRect().top));
          resolve([...places].filter(([, tops]) => tops.size > 1).map(([name, tops]) => `${name}: ${[...tops].join(', ')}`));
        });
      };
      dispatchEvent(new KeyboardEvent('keydown', { code: 'F9' }));
      requestAnimationFrame(look);
    }), SLOW);
    if (moved.length) note(`bug drafts: the dialog's buttons move as ${when} comes: ${moved.join('; ')}`);
  };
  const list = async (count: number) => {
    await still('the picture');
    await button(/^Drafts/).click({ timeout: SLOW });
    await rows.nth(count - 1).waitFor({ timeout: SLOW }).catch(() => note(`bug drafts: not ${count} in the list`));
  };

  await start();
  await begin('First');
  const box = (await dialog.locator('canvas').boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 90, box.y + 60);
  await page.mouse.up();
  await button('+ Picture from the game').click();
  await gone(dialog, 'the game is not there for the next picture');
  await page.waitForTimeout(1500);
  await still('the second picture');
  await small.nth(1).waitFor({ timeout: SLOW }).catch(() => note('bug drafts: no second picture'));
  if (await page.locator('#bug-text').inputValue() !== 'First') note('bug drafts: the words are gone after the second picture');
  await button('Save draft').click();
  await gone(dialog, 'it does not close once saved');
  await keep('Second');
  await page.reload();
  await start();
  await list(2);
  await button('Delete', rows.filter({ hasText: 'Second' })).click();
  await button('Really delete?').click();
  await gone(rows.nth(1), 'one deleted stays');
  await button('Open', rows).click();
  await small.nth(1).waitFor({ timeout: SLOW }).catch(() => note('bug drafts: its pictures are not there after a reload'));
  await button('Undo line').waitFor({ timeout: SLOW }).catch(() => note('bug drafts: what was drawn is gone after a reload'));
  await small.nth(1).click();
  await button('Remove').click();
  await page.locator('#bug-text').fill('First, changed');
  await page.locator('#bug-text').press('Escape');
  await gone(dialog, 'Esc does not close a draft');
  await list(1);
  if (!await rows.filter({ hasText: 'First, changed' }).filter({ hasText: '1 picture ' }).count()) note('bug drafts: what was changed in one is not kept');
  if (sent.length) note('bug drafts: one was sent before Send');
  await button('Send', rows).click();
  await dialog.locator('.went').filter({ hasText: 'Sent: 1' }).waitFor({ timeout: SLOW }).catch(() => note('bug drafts: not said to be sent'));
  await gone(rows, 'one sent stays a draft');
  // By its parts: on a dev server the code not committed goes along, this file too.
  const parts = [...(sent[0] ?? '').matchAll(/form-data; name="(\w+)"/g)].map((m) => m[1]);
  const report = JSON.parse(/name="report"\r\n\r\n(.*)\r\n/.exec(sent[0] ?? '')?.[1] ?? '{}') as { at?: number; description?: string; contact?: boolean };
  if (report.description !== 'First, changed' || report.contact !== undefined) note(`bug drafts: sent as ${JSON.stringify({ ...report, info: undefined })}`);
  for (const part of ['screenshot', 'log', 'flight']) if (!parts.includes(part)) note(`bug drafts: sent without its ${part}`);
  if (parts.includes('screenshot2')) note('bug drafts: a picture taken out is sent');
  if (!(report.at! < await page.evaluate(() => performance.timeOrigin))) note('bug drafts: it is of the moment it was sent, not begun');
  await page.keyboard.press('Escape');

  // All at once, to a server that does not take them now.
  await keep('Third');
  await keep('Fourth');
  answer = 503;
  await list(2);
  await button(/^Send all/).click();
  await dialog.locator('.went').filter({ hasText: '2 will go later' }).waitFor({ timeout: SLOW }).catch(() => note('bug drafts: all at once are not said to wait'));
  answer = 201;
  sent.length = 0;
  await page.context().setOffline(true);
  await page.context().setOffline(false);
  for (let i = 0; i < 40 && sent.length < 2; i++) await page.waitForTimeout(250);
  for (const words of ['Third', 'Fourth']) if (!sent.some((body) => body.includes(words))) note(`bug drafts: "${words}" does not go once online`);

  // A browser that keeps nothing: it says so, and what was written stays in the dialog, to be sent.
  await page.keyboard.press('Escape');
  await page.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await begin('Fifth');
  await button('Save draft').click();
  await dialog.locator('.refused').filter({ hasText: 'could not keep the draft' }).waitFor({ timeout: SLOW }).catch(() => note('bug drafts: one that cannot be kept is not said'));
  sent.length = 0;
  await button('Send').click();
  await dialog.locator('.number').waitFor({ timeout: SLOW }).catch(() => note('bug drafts: one that cannot be kept cannot be sent'));
  if (!sent[0]?.includes('Fifth')) note('bug drafts: one that could not be kept is not sent');
  await page.unroute('**/v1/bugs');
}

/** With a thumb held on a stick, the other's tap on a button counts: once, and not when slid off it. */
export async function secondThumb(page: Page, note: Note) {
  const profile = JSON.parse(await stored(page));
  profile.touch = 'on';
  profile.flight = { aircraft: 'tourer', mode: 'freeflight', map: 'town', assist: 'easy' };
  await page.evaluate((text) => localStorage.setItem('f-light.profile', text), JSON.stringify(profile));
  await page.reload();
  const start = page.locator('button.fly').first();
  await page.locator('button').filter({ visible: true }).first().waitFor();
  await page.waitForTimeout(800);
  if (!await start.isVisible()) await press(page, /Free flight/);
  await start.click();
  await start.waitFor({ state: 'detached' });
  await page.locator('.stick').nth(1).waitFor({ timeout: SLOW });
  await page.locator('.race-loading').waitFor({ state: 'detached' }); // it covers the sticks
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...touchPoints: { x: number; y: number; id: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const middle = async (selector: string, id: number) => {
    const box = (await page.locator(selector).last().boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, id };
  };
  const mode = page.locator('.qb button .mode'), flaps = page.locator('.flaps-lever .now');
  // On a phone on its side the flaps' buttons lie just above the right stick: a finger that misses them does not take it.
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 780, height: 360 });
  await drawn(page);
  const lever = (await page.locator('.flaps-lever').boundingBox())!, right = page.locator('.stick').last();
  const under = { x: lever.x + lever.width / 2, y: lever.y + lever.height + 12, id: 1 }, above = (await right.boundingBox())!.y - under.y;
  if (above < 0 || above > 30) note(`second thumb: under the flaps is not just above the stick (${Math.round(above)} px), so a miss is not tried`);
  await touch('touchStart', under);
  await drawn(page);
  const knobs = (await right.locator('.knob').boundingBox())!, frame = (await right.boundingBox())!;
  if (Math.abs(knobs.y + knobs.height / 2 - frame.y - frame.height / 2) > 5) note('second thumb: a finger that misses the flaps takes the stick');
  await touch('touchEnd', under);
  await page.setViewportSize(size);
  await drawn(page);
  const stick = await middle('.stick', 0);
  await touch('touchStart', stick);
  const tap = async (selector: string, slide = 0) => {
    const at = await middle(selector, 1), to = { ...at, y: at.y + slide };
    await touch('touchStart', stick, at);
    if (slide) await touch('touchMove', stick, to);
    await touch('touchEnd', to);
    await drawn(page);
  };
  await tap('.qb button:has(.mode)');
  if (await mode.innerText() !== 'Trainer') note(`second thumb: a tap on the flight mode in Easy gives ${await mode.innerText()}, not Trainer`);
  await tap('.qb button:has(.mode)', 150);
  if (await mode.innerText() !== 'Trainer') note(`second thumb: slid off the flight mode, it still changes to ${await mode.innerText()}`);
  await tap('.flaps-lever button');
  await flaps.filter({ hasText: /[1-9]\d*°/ }).waitFor({ timeout: SLOW }).catch(() => note('second thumb: a tap on the flaps does nothing'));
  // Set down just beside the other stick, it takes that one and goes on with it; farther off it takes none.
  const knob = page.locator('.stick').first().locator('.knob'), left = (await page.locator('.stick').first().boundingBox())!;
  const knobAt = async () => { await drawn(page); const box = (await knob.boundingBox())!; return (box.x + box.width / 2 - left.x) / left.width; };
  const beside = (x: number) => ({ x: left.x + left.width + x, y: left.y + left.height / 2, id: 1 });
  await touch('touchStart', stick, beside(12));
  if (await knobAt() < 0.9) note('second thumb: set down 12 px beside a stick, it does not take it');
  await touch('touchMove', stick, beside(-left.width * 0.75));
  if (Math.abs(await knobAt() - 0.25) > 0.05) note(`second thumb: from beside a stick, the stick does not follow it: ${(await knobAt()).toFixed(2)}`);
  await touch('touchEnd', beside(-left.width * 0.75));
  await touch('touchStart', stick, beside(50));
  if (Math.abs(await knobAt() - 0.5) > 0.05) note('second thumb: set down 50 px from a stick, it takes it');
  await touch('touchEnd', beside(50));
  await tap('.qb button:first-child');
  await start.waitFor({ timeout: SLOW }).catch(() => note('second thumb: a tap on Menu does nothing'));
  await touch('touchEnd', stick);
}

const OPENINGS = 20;
/** Counts every graphics context the page makes, and what the game's own (on the page, not the turntable's) holds. */
export function countGraphics() {
  interface Held { gl: WebGL2RenderingContext; buffers: Set<object>; textures: Set<object> }
  const contexts = new Map<object, Held>();
  const getContext = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, ...args: unknown[]) => object | null;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
    const gl = getContext.apply(this, args) as WebGL2RenderingContext | null;
    if (!gl || !String(args[0]).startsWith('webgl') || contexts.has(gl)) return gl;
    const held: Held = { gl, buffers: new Set(), textures: new Set() };
    contexts.set(gl, held);
    this.addEventListener('webglcontextlost', () => { held.buffers.clear(); held.textures.clear(); }); // gone with it
    for (const [what, make, free] of [['buffers', 'createBuffer', 'deleteBuffer'], ['textures', 'createTexture', 'deleteTexture']] as const) {
      const made = gl[make].bind(gl) as () => object | null, freed = gl[free].bind(gl) as (it: object | null) => void;
      Object.assign(gl, { [make]: () => { const it = made(); if (it) held[what].add(it); return it; }, [free]: (it: object | null) => { if (it) held[what].delete(it); freed(it); } });
    }
    return gl;
  } as typeof HTMLCanvasElement.prototype.getContext;
  Object.assign(globalThis, { __graphics: () => {
    const all = [...contexts.values()], live = all.filter(({ gl }) => !gl.isContextLost());
    const game = all.find(({ gl }) => (gl.canvas as HTMLCanvasElement).isConnected && !(gl.canvas as HTMLCanvasElement).closest('.holder'));
    return { made: all.length, live: live.length, lost: !game || game.gl.isContextLost(), buffers: game?.buffers.size ?? 0, textures: game?.textures.size ?? 0 };
  }, __takeGraphics: (away: number) => {
    for (const { gl } of contexts.values()) {
      const taker = gl.isContextLost() ? null : gl.getExtension('WEBGL_lose_context');
      taker?.loseContext();
      // Not one whose canvas the game has taken off the page meanwhile, as the menu's aircraft after Fly: the browser warns that it may not come back.
      if (taker) setTimeout(() => { if ((gl.canvas as HTMLCanvasElement).isConnected) taker.restoreContext(); }, away);
    }
  } });
}
export interface Graphics { made: number; live: number; lost: boolean; buffers: number; textures: number }
/**
 * __graphics() once all the scenery is in: no buffer more or fewer for 3 s, 40 s at most. The loading screen goes after
 * 12 s (App.vue, START_WAIT), and on a slow computer the rest, up to 1900 buffers, comes in while the game is flown.
 */
async function wholeGraphics(page: Page) {
  const graphics = () => page.evaluate(() => (globalThis as unknown as { __graphics: () => Graphics }).__graphics());
  const until = Date.now() + 40_000;
  let now = await graphics(), still = Date.now();
  while (Date.now() < Math.min(until, still + 3000)) {
    await page.waitForTimeout(250);
    const next = await graphics();
    if (next.buffers !== now.buffers) still = Date.now();
    now = next;
  }
  return now;
}

/** On a phone held upright, what the menu's bar says stands above Resume and New flight, not in a narrow column beside them. */
async function barUpright(page: Page, note: Note) {
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 412, height: 915 });
  await page.keyboard.press('Escape');
  await page.locator('button.fly.second').waitFor();
  const said = (await page.locator('.bar [role=status]').boundingBox())!, resume = (await page.locator('button.fly').first().boundingBox())!;
  if (said.y + said.height > resume.y) note(`upright, the menu's text is squeezed beside Resume: ${Math.round(said.width)} px wide`);
  await page.keyboard.press('Escape');
  await page.setViewportSize(size);
}

/** The pause menu opened and closed again and again: a browser takes the oldest graphics context, the game's, from a page that keeps too many. */
async function menuAgain(page: Page, note: Note, vr: boolean) {
  const graphics = () => page.evaluate(() => (globalThis as unknown as { __graphics: () => Graphics }).__graphics());
  await page.locator('button.fly').first().click();
  await page.locator('button.fly').waitFor({ state: 'detached' });
  await page.locator('.race-loading').waitFor({ state: 'detached' });
  if (vr) {
    await page.locator('.immersive').click();
    await page.waitForTimeout(3500); // the session, and the remotes' models
    await page.mouse.click(450, 280); // the remotes' guide, the first time
  }
  await page.waitForTimeout(2500);
  const before = await wholeGraphics(page);
  for (let i = 0; i < OPENINGS; i++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(700); // time to load the aircraft on the turntable
    if (vr && await page.locator('button.fly').count()) return note('in VR the flat menu is up too, where nobody sees it');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
  }
  // A closed menu gives its context back once the aircraft it was loading is in, and its lighting lookup two seconds
  // at most (render/preview.ts, dispose): with WebGL in software, after the last closing. One never given back stays.
  let after = await graphics();
  for (const until = Date.now() + 10_000; after.live > before.live && Date.now() < until; after = await graphics()) await page.waitForTimeout(250);
  if (after.lost) note('the game lost its graphics context');
  if (after.live > before.live) note(`the menu keeps graphics contexts: ${before.live} live before, ${after.live} after ${OPENINGS} openings`);
  if (vr && after.made > before.made) note(`in VR the menu made ${after.made - before.made} graphics contexts`);
  // The menu's own would be hundreds.
  if (after.buffers > before.buffers * 1.1 || after.textures > before.textures * 1.1) note(`the menu keeps what it draws: ${JSON.stringify({ before, after })}`);
  if (!vr) await barUpright(page, note);
}
export const menuAgainFlat = Object.assign((page: Page, note: Note) => menuAgain(page, note, false), { before: (page: Page) => page.addInitScript(countGraphics) });
export const menuAgainVr = Object.assign((page: Page, note: Note) => menuAgain(page, note, true), { before: (page: Page) => page.addInitScript(countGraphics), at: '?xr=1' });

/**
 * The headset says only after Fly was pressed that it can do VR: the question still comes while that flight starts
 * or has just begun, once; over a flight long under way (late) it does not, and the Enter VR button is there instead.
 */
async function vrQuestion(page: Page, note: Note, late: boolean) {
  const question = page.locator('.immersive');
  await page.locator('button.fly').first().click();
  if (late) {
    await page.locator('button.fly').waitFor({ state: 'detached' });
    await page.locator('.race-loading').waitFor({ state: 'detached' });
    await page.waitForTimeout(7000); // past App.vue's LATE_ASK_MS
  }
  if (await question.count()) note('asks about VR before the headset said it can');
  held.get(page)!();
  if (!late) {
    await question.waitFor({ timeout: SLOW }).catch(() => note('Fly pressed before the headset answered: never asks about VR'));
    if (await question.count()) await page.locator('.cards .card:not(.immersive)').click();
  }
  await page.locator('.vr-enter').waitFor();
  await page.waitForTimeout(1500);
  if (await question.count()) note(late ? 'asks about VR over a flight long under way' : 'asks about VR again after 2D was chosen');
}
/** Lets a page's emulated headset load, which its answer about VR waits for. */
const held = new WeakMap<Page, () => void>();
const holdHeadset = async (page: Page) => {
  const free = new Promise<void>((done) => { held.set(page, done); });
  await page.route('**/render/xrEmulator.ts*', async (route) => { await free; await route.continue(); });
};
export const vrQuestionStarting = Object.assign((page: Page, note: Note) => vrQuestion(page, note, false), { before: holdHeadset, at: '?xr=1' });
export const vrQuestionLate = Object.assign((page: Page, note: Note) => vrQuestion(page, note, true), { before: holdHeadset, at: '?xr=1' });

/** The GPU taken away and given back (a phone that slept, a driver that restarted): in the menu, while a flight loads, twice in flight and once paused. */
export const lostContext = Object.assign(async (page: Page, note: Note) => {
  const graphics = () => page.evaluate(() => (globalThis as unknown as { __graphics: () => Graphics }).__graphics());
  const lose = (away = 500) => page.evaluate((ms) => (globalThis as unknown as { __takeGraphics: (away: number) => void }).__takeGraphics(ms), away);
  const loud = () => page.evaluate(() => (globalThis as unknown as { __loud: () => number }).__loud());
  /** Whether sound plays at all: in Firefox it never starts on a computer with no sound device. */
  const audio = () => page.evaluate(() => (globalThis as unknown as { __audio: () => string }).__audio());
  const reload = page.locator('.graphics-error'), bugBar = page.locator('.bug .alert');
  const fly = page.locator('button.fly'), loading = page.locator('.race-loading');
  let stayedAway = false;
  const drawn = async (when: string) => {
    await page.waitForTimeout(1000);
    for (const until = Date.now() + SLOW; (await graphics()).lost && Date.now() < until;) await page.waitForTimeout(250);
    if ((await graphics()).lost) note(`lost context, ${when}: the game never draws again`);
    await loading.waitFor({ state: 'detached', timeout: SLOW });
    if (!stayedAway && await bugBar.count()) note(`lost context, ${when}: asks for a bug report though it repaired itself`);
  };
  /** The flight's own time and place, from its recording. */
  const flight = async () => {
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: SLOW }), page.keyboard.press('F8')]);
    const samples = parseFlightRecording(JSON.parse(readFileSync(await file.path(), 'utf8')))!.samples;
    return { from: samples[0], to: samples.at(-RECORDING_STRIDE)! };
  };
  await page.locator('.stage .drag').waitFor({ timeout: SLOW }); // the menu's aircraft: there is no view of the game yet
  await lose();
  await page.waitForTimeout(1000);
  for (const until = Date.now() + SLOW; !(await graphics()).live && Date.now() < until;) await page.waitForTimeout(250);
  if (!(await graphics()).live) note('lost context, in the menu: its aircraft is never drawn again');
  // Taken by the page itself as the loading screen comes: on a busy computer it can be gone again before this script looks.
  const taken = page.evaluate((limit) => new Promise<void>((done, fail) => {
    const late = setTimeout(() => fail(new Error('no loading screen after Fly')), limit);
    const look = new MutationObserver(() => {
      if (!document.querySelector('.race-loading')) return;
      look.disconnect();
      clearTimeout(late);
      (globalThis as unknown as { __takeGraphics: (away: number) => void }).__takeGraphics(500);
      done();
    });
    look.observe(document.body, { childList: true, subtree: true });
  }), SLOW);
  await Promise.all([fly.first().click(), taken]);
  await fly.waitFor({ state: 'detached', timeout: SLOW });
  await drawn('while a flight loads');
  await page.evaluate(() => { Object.assign(globalThis, { __axes: [0, -1, 0, 0] }); });
  await page.waitForTimeout(3000);
  const before = await wholeGraphics(page);
  let last = await flight();
  const goesOn = async (when: string) => {
    await page.waitForTimeout(2500);
    const now = await flight();
    if (now.from !== last.from || now.to <= last.to) note(`lost context, ${when}: the flight did not go on (${JSON.stringify({ last, now })})`);
    last = now;
  };
  for (const when of ['in flight', 'in flight again']) {
    await lose();
    await drawn(when);
    await goesOn(when);
  }
  // Not given back for long: the engine is quiet, the player is told to reload, and no more once it is back.
  const flying = await loud();
  await lose(13_000);
  await page.waitForTimeout(3000);
  const still = await loud();
  if (!(flying > 0.001) || still > flying / 20) note(`lost context: heard at ${flying} in flight, ${still} while it stands still (${await audio()})`);
  if (await reload.count()) note('lost context: told to reload after 3 s');
  await reload.waitFor({ timeout: 9000 }).catch(() => note('lost context: not told to reload after 12 s'));
  stayedAway = true;
  if (!await bugBar.count()) note('lost context: does not ask for a bug report once it stays away');
  await page.waitForTimeout(3000);
  await drawn('given back late');
  if (await reload.count()) note('lost context: still told to reload once it is back');
  await goesOn('given back late');
  await page.keyboard.press('Escape');
  await fly.first().waitFor();
  await page.waitForTimeout(700); // the turntable's too
  await lose();
  await drawn('paused');
  await page.keyboard.press('Escape');
  await fly.first().waitFor({ state: 'detached' });
  await drawn('paused, then resumed');
  await goesOn('paused');
  const after = await wholeGraphics(page);
  if (after.buffers > before.buffers * 1.1 || after.textures > before.textures * 1.1) note(`lost context: what was drawn is kept: ${JSON.stringify({ before, after })}`);
  if (after.buffers < before.buffers * 0.8 || after.textures < before.textures * 0.8) note(`lost context: not all is drawn again: ${JSON.stringify({ before, after })}`);
}, { before: async (page: Page) => { for (const script of [countGraphics, hearSound, keepPreset]) await page.addInitScript(script); } });

/** What the game's picture is made to fail with (failFrames). */
export const MADE_TO_FAIL = 'made to fail by the playthrough';
type Fails = typeof globalThis & { __fail: 'not' | 'once' | 'this view' | 'always'; __drawn: number };
/** In the page: what draws in the game's picture throws as __fail says; __drawn: what did not. Not its clearing, which the emulated headset does too. */
function failFrames(message: string) {
  const page = globalThis as Fails, gl = WebGL2RenderingContext.prototype, game = new WeakSet<WebGL2RenderingContext>(), failed = new WeakSet<WebGL2RenderingContext>();
  page.__fail = 'not';
  page.__drawn = 0;
  const look = (context: WebGL2RenderingContext) => {
    if ((context.canvas as HTMLCanvasElement).matches?.('#app > canvas')) game.add(context); // the emulated headset moves it elsewhere
    if (!game.has(context)) return;
    const how = page.__fail;
    if (how === 'once' || how === 'this view') page.__fail = 'not';
    if (how === 'this view') failed.add(context);
    if (how === 'once' || how === 'always' || failed.has(context)) throw new Error(message);
    page.__drawn++;
  };
  const { drawElements, drawElementsInstanced } = gl;
  gl.drawElements = function (...how) { look(this); drawElements.apply(this, how); };
  gl.drawElementsInstanced = function (...how) { look(this); drawElementsInstanced.apply(this, how); };
}
/** Frames that throw: one (the next is drawn), all of a view (another is made, out of VR too), all (the player is told). Told as page errors, but not each. */
async function framesThrow(page: Page, note: Note, vr: boolean) {
  const errors: string[] = [], told = page.locator('.graphics-error'), loading = page.locator('.race-loading');
  page.on('pageerror', (err) => { if (err.message.includes(MADE_TO_FAIL)) errors.push(err.message); });
  page.on('console', (m) => { if (m.text().includes(MADE_TO_FAIL) && /source\W+frames/.test(m.text())) note('the report says it came from what caught it, not from where it was thrown'); });
  const fail = (how: Fails['__fail']) => page.evaluate((to) => { (globalThis as Fails).__fail = to; }, how);
  const drawn = () => page.evaluate(() => (globalThis as Fails).__drawn);
  const goesOn = async (when: string) => {
    const before = await drawn();
    await page.waitForFunction((n) => (globalThis as Fails).__drawn > n + 5, before, { timeout: SLOW }).catch(() => note(`${when}: no frame is drawn any more`));
    if (await told.count()) note(`${when}: told to reload though it draws`);
  };
  await page.locator('button.fly').first().click();
  await page.locator('button.fly').waitFor({ state: 'detached' });
  await loading.waitFor({ state: 'detached' });
  await page.evaluate(() => { (globalThis as { __old?: unknown }).__old = document.querySelector('#app > canvas'); });
  if (vr) {
    await page.locator('.immersive').click();
    await page.waitForTimeout(3500); // the session, and the remotes' models
  }
  await goesOn('before any fails');
  await fail('once');
  await page.waitForTimeout(1000);
  await goesOn('one frame failed');
  if (!errors.length) note('one frame failed: no page error tells of it');
  if (vr && await page.locator('.vr-enter').count()) note('one frame failed: out of VR');
  await fail('this view');
  await page.waitForFunction(() => ![null, (globalThis as { __old?: unknown }).__old].includes(document.querySelector('#app > canvas')), undefined, { timeout: SLOW })
    .catch(() => note('all frames of a view failed: no other view is made'));
  await loading.waitFor({ state: 'detached', timeout: 2 * SLOW });
  await goesOn('a new view after all failed');
  if (vr) await page.locator('.vr-enter').waitFor({ timeout: SLOW }).catch(() => note('a new view after all failed: the game still takes itself to be in VR'));
  await fail('always');
  await told.waitFor({ timeout: SLOW }).catch(() => note('all frames fail again: the player is not told'));
  if (errors.length > 6) note(`${errors.length} page errors for one fault: one a frame?`);
}
const failing = (page: Page) => page.addInitScript(failFrames, MADE_TO_FAIL);
export const framesThrowFlat = Object.assign((page: Page, note: Note) => framesThrow(page, note, false), { before: failing });
export const framesThrowVr = Object.assign((page: Page, note: Note) => framesThrow(page, note, true), { before: failing, at: '?xr=1' });

/** The graphics stay as they start: lowered by the game in the middle, as on GitHub's slow computers, it holds less at the end. */
function keepPreset() {
  const profile = JSON.parse(localStorage.getItem('f-light.profile')!) as { graphics: { autoPreset: boolean } };
  profile.graphics.autoPreset = false;
  localStorage.setItem('f-light.profile', JSON.stringify(profile));
}

/** How loud the page is now (rms of what goes to the speakers), and the state of its audio: __loud(), __audio(). */
function hearSound() {
  const meters: AnalyserNode[] = [];
  const connect = AudioNode.prototype.connect as (this: AudioNode, ...args: unknown[]) => unknown;
  AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
    if (args[0] instanceof AudioDestinationNode) {
      const meter = this.context.createAnalyser();
      meters.push(meter);
      connect.call(this, meter);
    }
    return connect.apply(this, args);
  } as typeof AudioNode.prototype.connect;
  Object.assign(globalThis, { __audio: () => meters.map(({ context: { state, currentTime } }) => `${state} at ${currentTime.toFixed(1)} s`).join(', ') || 'no audio made', __loud: () => Math.max(0, ...meters.map((meter) => {
    const wave = new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(wave);
    return Math.sqrt(wave.reduce((sum, v) => sum + v * v, 0) / wave.length);
  })) });
}

/** The GPU taken away in VR, by a headset that never says its session ended: the flight goes on, on the flat screen. */
export const lostContextVr = Object.assign(async (page: Page, note: Note) => {
  await page.locator('button.fly').first().click();
  await page.locator('.race-loading').waitFor({ state: 'detached' });
  await page.evaluate(() => {
    const xr = (navigator as unknown as { xr: { requestSession(...args: unknown[]): Promise<{ end(): Promise<void> }> } }).xr, ask = xr.requestSession.bind(xr);
    xr.requestSession = async (...args) => Object.assign(await ask(...args), { end: () => new Promise<void>(() => {}) });
  });
  await page.locator('.immersive').click();
  await page.waitForTimeout(3500); // the session, and the remotes' models
  if (await page.locator('.vr-enter').count()) note('lost context in VR: not in VR');
  await page.evaluate(() => (globalThis as unknown as { __takeGraphics: (away: number) => void }).__takeGraphics(3000)); // longer than the headset is waited for
  await page.waitForTimeout(6500);
  const lost = () => page.evaluate(() => (globalThis as unknown as { __graphics: () => Graphics }).__graphics().lost);
  for (const until = Date.now() + SLOW; await lost() && Date.now() < until;) await page.waitForTimeout(250);
  if (await lost()) note('lost context in VR: the game never draws again');
  await page.locator('.vr-enter').waitFor({ timeout: SLOW }).catch(() => note('lost context in VR: the game still takes itself to be in VR'));
}, { before: (page: Page) => page.addInitScript(countGraphics), at: '?xr=1' });
