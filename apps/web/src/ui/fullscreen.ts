import { reportAsyncError } from '../platform/errors';
import { computed, ref } from 'vue';

/** Full screen, where the browser allows it (not on iPhones). */
export const canFullscreen = document.fullscreenEnabled;
export const fullscreen = ref(false);

// Esc leaves full screen, and the browser keeps the key: the game's menu never opened. With the
// Keyboard Lock API (Chromium, Electron) a press of Esc reaches the game, and holding it leaves
// full screen (the browser says so). Everywhere, full screen left by Esc or the browser, not by
// the game's own button, opens the menu in flight (onFullscreenLeft, App.vue). DECISIONS.md, Screen.
type KeyboardLock = { lock?: (codes: string[]) => Promise<void>; unlock?: () => void };
const { keyboard } = navigator as { keyboard?: KeyboardLock };
const leftListeners = new Set<() => void>();
let leavingByButton = false;
document.addEventListener('fullscreenchange', () => {
  fullscreen.value = document.fullscreenElement !== null;
  if (fullscreen.value) {
    keyboard?.lock?.(['Escape']).catch(() => { /* refused: Esc leaves full screen */ });
    return;
  }
  keyboard?.unlock?.();
  if (!leavingByButton) for (const left of leftListeners) left();
  leavingByButton = false;
});
/** Calls left() when full screen ends other than by toggleFullscreen (Esc, the browser); returns its stop. */
export function onFullscreenLeft(left: () => void): () => void {
  leftListeners.add(left);
  return () => { leftListeners.delete(left); };
}
export function toggleFullscreen() {
  if (document.fullscreenElement) {
    leavingByButton = true;
    document.exitFullscreen().catch((error: unknown) => {
      leavingByButton = false;
      reportAsyncError(error);
    });
  } else void document.documentElement.requestFullscreen().catch(() => { /* refused: stays as it is */ });
}

// Turning the page without turning the phone, whose own rotation is often locked. Browsers allow
// it on phones and tablets in full screen only, and not on iPhones; leaving full screen undoes it.
const orientation = screen.orientation as (ScreenOrientation & { lock?: (to: 'landscape' | 'portrait') => Promise<void> }) | undefined;
export const canRotateScreen = computed(() => fullscreen.value && !!orientation?.lock && matchMedia('(pointer: coarse)').matches);
export function rotateScreen() {
  const to = matchMedia('(orientation: portrait)').matches ? 'landscape' : 'portrait';
  orientation?.lock?.(to).catch(() => { /* refused: stays as it is */ });
}
