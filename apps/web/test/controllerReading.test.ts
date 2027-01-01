// The connected controllers and a headset's remotes, read every frame: each one's mapping is made once, not with every read, and a
// change to its setup still flies from the next read on.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { ref } from 'vue';
import { defaultProfile, type ControllerProfile, type Profile } from '@f-light/core/profile';
import type { Controls } from '@f-light/core/input';

const js = (source: string) => ({ url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true });
registerHooks({ resolve: (id, context, next) => {
  if (/\/platform\/telemetry$/.test(id)) return js('export const track = () => {};');
  if (/\/platform\/api$/.test(id)) return js('export const API = undefined;');
  if (/\/ui\/controllerName$/.test(id)) return js('export const defaultControllerName = () => "", knownModelName = () => "";');
  return next(context.parentURL?.includes('/apps/web/src/') && /^\.{1,2}\/.*(?<!\.\w+)$/.test(id) ? `${id}.ts` : id, context);
}, load: (url, context, next) => {
  const out = next(url, context);
  return url.includes('/apps/web/src/') ? { ...out, source: String(out.source).replaceAll('import.meta.env', '({ DEV: false } as any)') } : out;
} });
const pad = (id: string, mapping: string, axes: number, buttons: number) => ({
  id, index: 0, mapping, axes: Array.from({ length: axes }, () => 0), buttons: Array.from({ length: buttons }, () => ({ value: 0 })),
});
const xbox = pad('Xbox 360 Controller (XInput STANDARD GAMEPAD)', 'standard', 4, 17);
Object.defineProperty(navigator, 'getGamepads', { value: () => [xbox, null], configurable: true });
const { useGamepad } = await import('../src/input/gamepad.ts');
const { createXrRemotes } = await import('../src/input/xrRemotes.ts');

const powerNow = () => ({ airplane: null, running: true, rate: 1, sprung: false });
/** A profile that counts how often it is looked at. */
function counted() {
  const saved = ref<Profile>(defaultProfile());
  let looks = 0;
  return { saved, looks: () => looks, watched: { get value() { looks++; return saved.value; } } };
}
/** roll on axis 2, as the setup saves it. */
const setup = (dead?: number): ControllerProfile => ({
  type: 'gamepad', mode: 2, mapping: { roll: { channel: 2, rest: 0, min: -1, max: 1, sign: 1, dead }, pitch: { channel: 1, rest: 0, min: -1, max: 1, sign: 1 }, reset: { channel: 5, rest: 0, min: 0, max: 1, sign: 1 } },
});

/** Each way a setup changes while it flies, at full right on axis 2: what the next read gives. */
function followsItsSetup(saved: { value: Profile }, key: string, read: () => Controls | null) {
  saved.value.controllers[key] = setup();
  assert.equal(read()!.roll, 0.5, 'saved');
  saved.value.controllers[key]!.mapping!.roll!.dead = 0.25;
  assert.equal(read()!.roll.toFixed(4), '0.3333', 'a dead zone changed in place');
  saved.value.controllers[key]!.mapping!.reset!.channel = 6;
  assert.equal(read()!.aux!.reset, 1, 'a button changed in place');
  saved.value.stickMode = 1;
  assert.equal(read()!.pitch, 0, "the pilot's mode: pitch went to the left stick, where nothing is");
  assert.notEqual(read()!.throttle, undefined);
  saved.value = { ...saved.value, stickMode: 2, controllers: { ...saved.value.controllers, [key]: setup(0.5) } };
  assert.equal(read()!.roll, 0, 'another profile');
}

test('a controller: its mapping is made once, and follows its setup', () => {
  const { saved, watched, looks } = counted();
  const { source, pad: selected } = useGamepad(watched as never, powerNow);
  xbox.axes[2] = 0.5;
  xbox.buttons[2].value = 1; // raw channel 6
  assert.ok(source.read(0.016), 'flies with its known setup');
  const before = looks();
  for (let i = 0; i < 100; i++) source.read(0.016);
  assert.equal(looks(), before, 'nothing looked up again');
  followsItsSetup(saved, selected.value!.calibration, () => source.read(0.016));
});

test("a headset's remote: its mapping is made once, and follows its setup", () => {
  const { saved, watched, looks } = counted();
  const source = createXrRemotes(() => watched.value, () => true, powerNow), gamepad = pad('', 'xr-standard', 4, 7);
  source.attach({ inputSources: [{ gamepad, handedness: 'right', profiles: ['meta-quest-touch-plus'] }] } as unknown as XRSession);
  gamepad.axes[2] = 0.5;
  gamepad.buttons[2].value = 1;
  assert.ok(source.read(0.016), 'flies with its known setup');
  const before = looks();
  for (let i = 0; i < 100; i++) source.read(0.016);
  assert.equal(looks(), before, 'nothing looked up again');
  followsItsSetup(saved, 'xr:meta-quest-touch-plus:right', () => source.read(0.016));
});
