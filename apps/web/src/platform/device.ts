// The browser's side of core device.ts: reads what the browser tells and asks core.
import { formFactorFor, isHeadsetUserAgent, isIosUserAgent, memoryRoomFor, presetFor } from '@f-light/core/device';
import type { GraphicsPreset } from '@f-light/core/settings';

/** True when the main pointer is a finger. Feature detection, not user-agent sniffing. */
export const prefersTouch = () =>
  navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches;

/** A standalone VR headset's browser (Meta Quest, Pico): core isHeadsetUserAgent. */
export const isHeadset = () => isHeadsetUserAgent(navigator.userAgent);

/**
 * An iPhone or iPad browser, not added to the Home Screen: no full screen there (Safari has no
 * Fullscreen API for pages on iPhone), but a page added to the Home Screen opens without the
 * browser's bars. iPads ask for the desktop site and say Macintosh, with a touch screen.
 */
export const isIosBrowser = () => {
  const ios = isIosUserAgent(navigator.userAgent, navigator.maxTouchPoints);
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
    || matchMedia('(display-mode: standalone)').matches;
  return ios && !standalone;
};

/** Memory in GB, rounded down by the browser (Chromium only); undefined elsewhere. */
export const deviceMemory = () => (navigator as Navigator & { deviceMemory?: number }).deviceMemory;

/** How much memory there is to keep things in (core memoryRoomFor). */
export const memoryRoom = () => memoryRoomFor({ headset: isHeadset(), touch: prefersTouch(), memory: deviceMemory() });

/**
 * The graphics chip's name as WebGL gives it ("Mali-G52 MC2"), from a throwaway context;
 * undefined when it cannot be read. Firefox and Safari give a rounded name, still enough to
 * tell the family.
 */
export function gpuName(): string | undefined {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    if (!gl) return undefined;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) as unknown;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return typeof name === 'string' ? name : undefined;
  } catch {
    return undefined;
  }
}

/** A first guess at the graphics preset, before anything is measured (core presetFor). */
export function guessPreset(): GraphicsPreset {
  const headset = isHeadset(), touch = !headset && prefersTouch();
  const cores = navigator.hardwareConcurrency, memory = deviceMemory();
  // The chip's name costs a WebGL context: read it only where presetFor looks at it.
  const gpu = headset || (touch && (cores || 4) > 4) ? gpuName() : undefined;
  return presetFor({ headset, touch, cores, memory, gpu });
}

/** The layout (core formFactorFor). Short side in CSS pixels stays stable across portrait/landscape rotation. */
export const formFactor = () => formFactorFor({
  headset: isHeadset(), touch: prefersTouch(), shortSide: Math.min(screen.width, screen.height),
});
