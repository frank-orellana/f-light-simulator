import { test } from 'node:test';
import assert from 'node:assert/strict';
import { presetBack, raisedPreset, raiseFailed, rateToKeep, steadyRate, withFailed, type FrameWork, type PresetTrials } from '../src/autoPreset.ts';
import { defaultGraphics, withPreset, type GraphicsPreset } from '../src/settings.ts';

const on = (preset: GraphicsPreset) => withPreset(defaultGraphics(), preset, true);
const seconds = <T>(n: number, value: T) => Array<T>(n).fill(value);
/** Raised after a minute at this rate and work? To which preset. */
const raise = (from: GraphicsPreset, fps: number | number[], work: FrameWork, trials: PresetTrials = {}, dpr = 1) =>
  raisedPreset(on(from), typeof fps === 'number' ? seconds(60, fps) : fps, seconds(60, work), trials, dpr)?.preset;

test('steps up at the screen\'s rate with room, at 60, 90 and 120 Hz', () => {
  for (const fps of [60, 90, 120]) assert.equal(raise('medium', fps, { cpu: 3, gpu: 2 }), 'high', `${fps} Hz`);
  assert.equal(raise('high', 60, { cpu: 5, gpu: 2 }), 'ultra');
  assert.equal(raise('low', 60, { cpu: 5 }), 'medium');
  assert.equal(raise('ultra', 60, { cpu: 1, gpu: 1 }), undefined, 'nothing above');
  assert.equal(raisedPreset({ ...on('medium'), renderScale: 0.5 }, seconds(60, 60), seconds(60, { cpu: 1 }), {}, 1), undefined, 'custom settings');
});

test('stays at the screen\'s rate without room', () => {
  assert.equal(raise('medium', 60, { cpu: 3, gpu: 9 }), undefined, 'graphics card');
  assert.equal(raise('medium', 60, { cpu: 10, gpu: 2 }), undefined, 'script');
  assert.equal(raise('medium', 60, { cpu: 10 }), undefined, 'script, graphics card not timed');
  assert.equal(raise('medium', 120, { cpu: 8 }), undefined, 'script enough for 60 Hz, not for 120');
  // High draws every pixel of a sharp screen, Medium a quarter of them at 200 %; Ultra 2.25 times High's.
  assert.equal(raise('medium', 60, { cpu: 3, gpu: 3 }, {}, 1), 'high');
  assert.equal(raise('medium', 60, { cpu: 3, gpu: 3 }, {}, 2), undefined);
  assert.equal(raise('high', 60, { cpu: 3, gpu: 4 }), undefined);
});

test('without the graphics card\'s time a steady rate allows a try, never of Ultra', () => {
  assert.equal(raise('medium', 59, { cpu: 5 }, {}, 3.75), 'high');
  assert.equal(raise('high', 120, { cpu: 2 }), undefined);
});

test('waits for a steady minute at a good rate', () => {
  assert.equal(raise('medium', seconds(59, 60), { cpu: 2 }), undefined, 'too short');
  assert.equal(raise('medium', 45, { cpu: 2 }), undefined, 'steady, but slow');
  assert.equal(raise('medium', 30, { cpu: 2 }), undefined, 'held at 30');
  assert.equal(raise('medium', seconds(60, 0).map((_, i) => 70 + 20 * Math.sin(i)), { cpu: 2 }), undefined, 'goes with the view');
  // Hitches: up to three seconds with a small one, none with a long one.
  assert.equal(raise('medium', [...seconds(57, 60), ...seconds(3, 55)], { cpu: 2 }), 'high');
  assert.equal(raise('medium', [...seconds(56, 60), ...seconds(4, 55)], { cpu: 2 }), undefined);
  assert.equal(raise('medium', [...seconds(59, 60), 40], { cpu: 2 }), undefined);
  // Warmed up within the minute.
  assert.equal(raise('medium', [...seconds(50, 60), ...seconds(10, 52)], { cpu: 2 }), undefined);
  assert.equal(steadyRate(seconds(30, 119), 30), 119);
});

test('a raised preset keeps most of the rate, or the step is undone and not tried again', () => {
  assert.deepEqual([60, 72, 90, 120, 144].map((r) => Math.round(rateToKeep(r))), [54, 55, 55, 72, 86]);
  for (const [fps, bad, good] of [[60, 50, 57], [90, 52, 60], [120, 65, 80]] as const) {
    const { preset, trials } = raisedPreset(on('medium'), seconds(60, fps), seconds(60, { cpu: 3 }), {}, 1)!;
    const uneven = (rate: number) => seconds(30, rate).map((r, i) => r + (i % 2 ? 4 : -4));
    assert.equal(raiseFailed(on(preset), uneven(good), trials), false, `${fps} Hz at ${good}`);
    assert.equal(raiseFailed(on(preset), uneven(bad), trials), true, `${fps} Hz at ${bad}`);
    assert.equal(raiseFailed(on(preset), uneven(bad).slice(1), trials), false, 'too early to say');
    const after = withFailed(trials, preset);
    assert.deepEqual(after, { failed: 'high' });
    assert.equal(raise('medium', fps, { cpu: 1, gpu: 1 }, after), undefined, 'never again');
    assert.equal(raiseFailed(on('medium'), uneven(bad), after), false, 'the old preset is judged as before');
  }
});

test('warmed up later: a raised preset that held for minutes is lowered all the same', () => {
  const trials: PresetTrials = { from: 'medium', keep: 54 };
  assert.equal(raiseFailed(on('high'), seconds(60, 60), trials), false);
  assert.equal(raiseFailed(on('high'), [...seconds(30, 60), ...seconds(30, 48)], trials), true);
});

test('a screen now at a lower rate is not a slow game', () => {
  assert.equal(raiseFailed(on('high'), seconds(30, 60), { from: 'medium', keep: 72 }), false);
  assert.equal(raiseFailed(on('high'), seconds(30, 45), { from: 'medium', keep: 72 }), true);
});

test('two steps up keep the first one\'s rate, and come down one at a time', () => {
  const second = raisedPreset(on('high'), seconds(60, 60), seconds(60, { cpu: 2, gpu: 1 }), { from: 'medium', keep: 54 }, 1)!;
  assert.deepEqual(second, { preset: 'ultra', trials: { from: 'medium', keep: 54 } });
  const back = withFailed(second.trials, 'ultra');
  assert.deepEqual(back, { from: 'medium', keep: 54, failed: 'ultra' });
  assert.equal(raiseFailed(on('high'), seconds(30, 48), back), true);
  assert.deepEqual(withFailed(back, 'high'), { failed: 'high' });
  assert.deepEqual(withFailed({ failed: 'medium' }, 'high'), { failed: 'medium' });
});

test('goes back below a preset that failed here, also in a later visit', () => {
  assert.equal(presetBack(on('high'), { failed: 'high' }), 'medium');
  assert.equal(presetBack(on('ultra'), { failed: 'high' }), 'medium');
  assert.equal(presetBack(on('medium'), { failed: 'high' }), undefined);
  assert.equal(presetBack(on('high'), { from: 'medium', keep: 54 }), undefined);
});
