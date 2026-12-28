import { reportAsyncError } from '../platform/errors';
import { inAndroidApp } from '../platform/androidApp';
import { computed, ref } from 'vue';

/** Full screen, where the browser allows it (not on iPhones). */
export const canFullscreen = document.fullscreenEnabled;
export const fullscreen = ref(false);

// Esc leaves full screen, and the browser keeps the key: the game's menu never opened. With the
// Keyboard Lock API (Chromium, Electron) a press of Esc reaches the game, and holding it leaves
// full screen (the browser says so). Everywhere, full screen left by Esc or the browser, not by
// the game's own button, opens the menu in flight (onFullscreenLeft, App.vue). DECISIONS.md, Screen.
interface KeyboardLock { lock?: (codes: string[]) => Promise<void>; unlock?: () => void }
const { keyboard } = navigator as { keyboard?: KeyboardLock };
const leftListeners = new Set<() => void>();
let leavingByButton = false;
document.addEventListener('fullscreenchange', () => {
  fullscreen.value = document.fullscreenElement !== null;
  if (inAndroidApp) hideBars(fullscreen.value);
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
/** The Android app's page fills its window either way: the phone's own bars are what full screen takes away. */
function hideBars(hide: boolean) {
  import('@capacitor/core').then(({ SystemBars }) => (hide ? SystemBars.hide() : SystemBars.show())).catch(reportAsyncError);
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
// The Android app turns its own window (ScreenTurnPlugin.java), full screen or not, and stays
// turned until the button is pressed again.
const orientation = screen.orientation as (ScreenOrientation & { lock?: (to: 'landscape' | 'portrait') => Promise<void> }) | undefined;
export const canRotateScreen = computed(() => (inAndroidApp || (fullscreen.value && !!orientation?.lock)) && matchMedia('(pointer: coarse)').matches);
interface ScreenTurn { turn(options: { to: 'landscape' | 'portrait' }): Promise<void> }
// In an object: a promise of the plugin itself would never settle, as it answers any name, "then" too.
let screenTurn: Promise<{ plugin: ScreenTurn }> | undefined;
const isUpright = () => matchMedia('(orientation: portrait)').matches;
export const rotateScreen = () => { turnScreen(isUpright() ? 'landscape' : 'portrait'); };
/** Full screen and a phone on its side, as far as the browser lets it: it wants a tap or a key for it. */
export async function fullLandscape() {
  if (canFullscreen && !document.fullscreenElement) await document.documentElement.requestFullscreen().catch(() => { /* refused: stays as it is */ });
  if (matchMedia('(pointer: coarse)').matches && isUpright()) turnScreen('landscape');
}
function turnScreen(to: 'landscape' | 'portrait') {
  if (inAndroidApp) {
    screenTurn ??= import('@capacitor/core').then(({ registerPlugin }) => ({ plugin: registerPlugin<ScreenTurn>('ScreenTurn') }));
    screenTurn.then(({ plugin }) => plugin.turn({ to })).catch(reportAsyncError);
    return;
  }
  orientation?.lock?.(to).catch(() => { /* refused: stays as it is */ });
}
