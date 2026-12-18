import { isStrongHeadsetGpu, isWeakMobileGpu } from '@f-light/core/gpu';
import type { GraphicsPreset } from '@f-light/core/settings';

/** True when the main pointer is a finger. Feature detection, not user-agent sniffing. */
export const prefersTouch = () =>
  navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches;

/**
 * A standalone VR headset's browser (Meta Quest, Pico): pointed at with hand controllers,
 * no keyboard, a phone's GPU. Nothing but the user agent tells it from a computer.
 */
export const isHeadset = () => /OculusBrowser|PicoBrowser/.test(navigator.userAgent);

/**
 * An iPhone or iPad browser, not added to the Home Screen: no full screen there (Safari has no
 * Fullscreen API for pages on iPhone), but a page added to the Home Screen opens without the
 * browser's bars. iPads ask for the desktop site and say Macintosh, with a touch screen.
 */
export const isIosBrowser = () => {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
    || matchMedia('(display-mode: standalone)').matches;
  return ios && !standalone;
};

/** Memory in GB, rounded down by the browser (Chromium only); undefined elsewhere. */
export const deviceMemory = () => (navigator as Navigator & { deviceMemory?: number }).deviceMemory;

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

/**
 * A first guess at the graphics preset, before anything is measured. Device details only
 * hint at speed, so the game also lowers an automatic preset when it runs slowly (App.vue).
 * Phones with few cores or little memory get low, other phones medium, headsets high from a
 * Quest 3's chip up (84 fps on High in its flat browser) and medium below (Quest 2), computers
 * high, but medium for computers with few cores or little memory (weak laptops, often with sharp
 * screens). A phone whose browser does not tell the memory (Firefox; Chromium over plain HTTP)
 * gets low when its graphics chip is a budget one (core gpu.ts), so it does not start on medium
 * at a few frames a second.
 */
export function guessPreset(): GraphicsPreset {
  if (isHeadset()) return isStrongHeadsetGpu(gpuName()) ? 'high' : 'medium';
  const cores = navigator.hardwareConcurrency || 4;
  const memory = deviceMemory();
  if (!prefersTouch()) return cores <= 4 || (memory !== undefined && memory <= 4) ? 'medium' : 'high';
  if (cores <= 4 || (memory !== undefined && memory <= 3)) return 'low';
  return memory === undefined && isWeakMobileGpu(gpuName()) ? 'low' : 'medium';
}


/** Short side in CSS pixels stays stable across portrait/landscape rotation. */
export function formFactor() {
  if (isHeadset()) return 'xr';
  if (!prefersTouch()) return 'desktop';
  return Math.min(screen.width, screen.height) >= 600 ? 'tablet' : 'phone';
}
