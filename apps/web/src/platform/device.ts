import type { GraphicsPreset } from '@f-light/core/settings';

/** True when the main pointer is a finger. Feature detection, not user-agent sniffing. */
export const prefersTouch = () =>
  navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches;

/**
 * A standalone VR headset's browser (Meta Quest, Pico): pointed at with hand controllers,
 * no keyboard, a phone's GPU. Nothing but the user agent tells it from a computer.
 */
export const isHeadset = () => /OculusBrowser|PicoBrowser/.test(navigator.userAgent);

/** Memory in GB, rounded down by the browser (Chromium only); undefined elsewhere. */
export const deviceMemory = () => (navigator as Navigator & { deviceMemory?: number }).deviceMemory;

/**
 * A first guess at the graphics preset, before anything is measured. Device details only
 * hint at speed, so the game also lowers an automatic preset when it runs slowly (App.vue).
 * Phones with few cores or little memory get low, other phones and headsets medium (a
 * Quest 3 runs medium at its full 72 fps), computers high, but medium for computers with
 * few cores or little memory (weak laptops, often with sharp screens).
 */
export function guessPreset(): GraphicsPreset {
  if (isHeadset()) return 'medium';
  const cores = navigator.hardwareConcurrency || 4;
  const memory = deviceMemory();
  if (!prefersTouch()) return cores <= 4 || (memory !== undefined && memory <= 4) ? 'medium' : 'high';
  return cores <= 4 || (memory !== undefined && memory <= 3) ? 'low' : 'medium';
}
