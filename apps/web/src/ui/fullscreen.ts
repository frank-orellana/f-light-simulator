import { reportAsyncError } from '../platform/errors';
import { computed, ref } from 'vue';

/** Full screen, where the browser allows it (not on iPhones). */
export const canFullscreen = document.fullscreenEnabled;
export const fullscreen = ref(false);
document.addEventListener('fullscreenchange', () => { fullscreen.value = document.fullscreenElement !== null; });
export function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(reportAsyncError);
  else void document.documentElement.requestFullscreen().catch(() => { /* refused: stays as it is */ });
}

// Turning the page without turning the phone, whose own rotation is often locked. Browsers allow
// it on phones and tablets in full screen only, and not on iPhones; leaving full screen undoes it.
const orientation = screen.orientation as (ScreenOrientation & { lock?: (to: 'landscape' | 'portrait') => Promise<void> }) | undefined;
export const canRotateScreen = computed(() => fullscreen.value && !!orientation?.lock && matchMedia('(pointer: coarse)').matches);
export function rotateScreen() {
  const to = matchMedia('(orientation: portrait)').matches ? 'landscape' : 'portrait';
  orientation?.lock?.(to).catch(() => { /* refused: stays as it is */ });
}
