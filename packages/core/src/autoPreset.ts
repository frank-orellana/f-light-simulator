// When an automatic graphics preset may step up, and when a step up failed. Pure rules, fed one
// value a second (web app/useFrameTelemetry.ts); the step down of a slow game is settings.ts frameRateVerdict.
import { GRAPHICS_PRESETS, presetOf, PRESETS, type GraphicsPreset, type GraphicsSettings, type RenderScale } from './settings.ts';

/** What this device learned of its presets. Kept on the device, never synced: another one of the player's differs. */
export interface PresetTrials {
  /** The lowest preset that was too slow here: it and those above are not tried again. */
  failed?: GraphicsPreset;
  /** The game raised the preset from this one, and lowers it again under `keep` fps. */
  from?: GraphicsPreset;
  keep?: number;
}

/** One second's cost, ms a frame: script, and the graphics card's where the browser can time it. */
export interface FrameWork { cpu: number; gpu?: number }

/** Seconds of flight looked at before stepping up. A minute: a phone's first seconds are its coolest and quickest. */
export const RAISE_SECONDS = 60;
/** Seconds of flight a raised preset is judged on. Longer than for a slow game: it can still be flown, so there is no hurry. */
export const TRIAL_SECONDS = 30;
/** No step up under this rate, and a raised preset keeps at least it: well over the 40 fps at which any preset is lowered. */
const GOOD_FPS = 55;
/** Share of a faster screen's rate that a raised preset keeps: 72 of 120 fps. */
const KEEP_SHARE = 0.6;
/** Share of a frame's time, at the rate to keep, that script may take before the step: the next preset's costs about 1.2 to 1.5 times as much. */
const CPU_ROOM = 0.5;
/** The same for the graphics card, its time already multiplied by the pixels the next preset adds; its scenery and shadows come on top. */
const GPU_ROOM = 0.4;

/**
 * The rate the last `seconds` held, or undefined when they did not: 95 % of them within 5 % of the middle one, none
 * under 80 % of it. A game at its screen's rate is that even, one held back by its own work goes up and down with the
 * view; and one frame of 80 ms at 60 fps already puts its second outside.
 */
export function steadyRate(recent: readonly number[], seconds: number): number | undefined {
  if (recent.length < seconds) return undefined;
  const last = recent.slice(-seconds).sort((a, b) => a - b);
  const rate = last[Math.floor(seconds / 2)]!;
  const off = last.filter((fps) => Math.abs(fps - rate) > rate * 0.05).length;
  return off <= seconds * 0.05 && last[0]! >= rate * 0.8 ? rate : undefined;
}

/** The rate a preset must keep after a step up from this one: 54 fps of 60, 55 of 90, 72 of 120. */
export const rateToKeep = (rate: number) => Math.min(0.9 * rate, Math.max(GOOD_FPS, KEEP_SHARE * rate));

const average = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const pixelsPerPoint = (scale: RenderScale, devicePixelRatio: number) => (scale === 'auto' ? 1 : scale * devicePixelRatio);

/**
 * The preset to step up to, and what to remember of it; undefined to stay. From the frame rate and work of the last
 * RAISE_SECONDS (newest last, one a second):
 * - the rate was steady, at 55 fps or more;
 * - script, and the graphics card where every second has its time, leave clear room for the next preset;
 * - with no such time (Firefox, Safari, phones) a steady rate allows a try, as raiseFailed judges it, but not of
 *   Ultra, which needs a strong card;
 * - the next preset has not failed on this device.
 */
export function raisedPreset(
  g: GraphicsSettings, recent: readonly number[], work: readonly FrameWork[], trials: PresetTrials, devicePixelRatio: number,
): { preset: GraphicsPreset; trials: PresetTrials } | undefined {
  const now = presetOf(g);
  const preset = now === 'custom' ? undefined : GRAPHICS_PRESETS[GRAPHICS_PRESETS.indexOf(now) + 1];
  if (now === 'custom' || !preset) return undefined;
  if (trials.failed && GRAPHICS_PRESETS.indexOf(preset) >= GRAPHICS_PRESETS.indexOf(trials.failed)) return undefined;
  const rate = steadyRate(recent, RAISE_SECONDS);
  if (!rate || rate < GOOD_FPS || work.length < RAISE_SECONDS) return undefined;
  const keep = rateToKeep(rate), budget = 1000 / keep;
  const last = work.slice(-RAISE_SECONDS);
  if (average(last.map(({ cpu }) => cpu)) > CPU_ROOM * budget) return undefined;
  if (last.every(({ gpu }) => gpu)) {
    const more = (pixelsPerPoint(PRESETS[preset].renderScale, devicePixelRatio) / pixelsPerPoint(g.renderScale, devicePixelRatio)) ** 2;
    if (average(last.map(({ gpu }) => gpu!)) * Math.max(1, more) > GPU_ROOM * budget) return undefined;
  } else if (preset === 'ultra') return undefined;
  // A second step keeps the first one's promise: the same rate, from the preset it all began on.
  return { preset, trials: { ...trials, from: trials.from ?? now, keep: trials.keep ?? keep } };
}

/**
 * Whether a preset the game raised is too slow to keep: the last TRIAL_SECONDS averaged under the rate to keep. Not
 * when they were steady at 55 or more, which is a screen now at a lower rate (a phone that saves power, another monitor).
 */
export function raiseFailed(g: GraphicsSettings, recent: readonly number[], { from, keep }: PresetTrials): boolean {
  const now = presetOf(g);
  if (!from || !keep || now === 'custom' || GRAPHICS_PRESETS.indexOf(now) <= GRAPHICS_PRESETS.indexOf(from)) return false;
  if (recent.length < TRIAL_SECONDS || average(recent.slice(-TRIAL_SECONDS)) >= keep) return false;
  return (steadyRate(recent, TRIAL_SECONDS) ?? 0) < GOOD_FPS;
}

/** The preset to go back to from one that failed on this device; undefined when this one has not. */
export function presetBack(g: GraphicsSettings, { failed }: PresetTrials): GraphicsPreset | undefined {
  const now = presetOf(g);
  if (!failed || now === 'custom' || GRAPHICS_PRESETS.indexOf(now) < GRAPHICS_PRESETS.indexOf(failed)) return undefined;
  return GRAPHICS_PRESETS[GRAPHICS_PRESETS.indexOf(failed) - 1];
}

/** This preset was too slow here. Back at the one it began on, the next slow spell is judged as any preset's. */
export function withFailed(trials: PresetTrials, failed: GraphicsPreset): PresetTrials {
  const i = GRAPHICS_PRESETS.indexOf(failed);
  const lowest = trials.failed && GRAPHICS_PRESETS.indexOf(trials.failed) < i ? trials.failed : failed;
  return trials.from && GRAPHICS_PRESETS.indexOf(trials.from) < i - 1 ? { ...trials, failed: lowest } : { failed: lowest };
}
