import type { GraphicsPreset } from '@f-light/core/settings';

/** True when the main pointer is a finger. Feature detection, not user-agent sniffing. */
export const prefersTouch = () =>
  navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches;

/** Memory in GB, rounded down by the browser (Chromium only); undefined elsewhere. */
export const deviceMemory = () => (navigator as Navigator & { deviceMemory?: number }).deviceMemory;

/**
 * A first guess at the graphics preset, before anything is measured. Device details only
 * hint at speed, so the game also lowers an automatic preset when it runs slowly (App.vue).
 * Phones with few cores or little memory get low, other phones medium, computers high.
 */
export function guessPreset(): GraphicsPreset {
  if (!prefersTouch()) return 'high';
  const cores = navigator.hardwareConcurrency || 4;
  const memory = deviceMemory();
  return cores <= 4 || (memory !== undefined && memory <= 3) ? 'low' : 'medium';
}
