import { desktopBridgeFrom, type DesktopBridge } from '@f-light/core/runtime';

// The desktop app's preload API (apps/desktop/preload.cjs), where the game runs in it; in a
// browser or the phone apps there is none, and the game works as before (todo/platforms.md).
let cached: DesktopBridge | null | undefined;

export function desktop(): DesktopBridge | undefined {
  if (cached === undefined) cached = desktopBridgeFrom((globalThis as { fLightDesktop?: unknown }).fLightDesktop) ?? null;
  return cached ?? undefined;
}

/**
 * The desktop app's page is never hidden to the browser, which keeps the controllers read: its frames go on with the window
 * minimised. So the window's word becomes the page's, and whoever asks or listens (the pause, reports, sound) hears it as in a browser.
 */
export function followWindow(): void {
  desktop()?.window.onHidden((hidden) => {
    if (hidden === document.hidden) return;
    if (hidden) Object.defineProperties(document, { hidden: { configurable: true, value: true }, visibilityState: { configurable: true, value: 'hidden' } });
    else for (const name of ['hidden', 'visibilityState']) Reflect.deleteProperty(document, name); // the page's own again
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  });
}
