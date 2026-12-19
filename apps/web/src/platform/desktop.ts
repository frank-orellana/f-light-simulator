import { desktopBridgeFrom, type DesktopBridge } from '@f-light/core/runtime';

// The desktop app's preload API (apps/desktop/preload.cjs), where the game runs in it; in a
// browser or the phone apps there is none, and the game works as before (todo/platforms.md).
let cached: DesktopBridge | null | undefined;

export function desktop(): DesktopBridge | undefined {
  if (cached === undefined) cached = desktopBridgeFrom((globalThis as { fLightDesktop?: unknown }).fLightDesktop) ?? null;
  return cached ?? undefined;
}
