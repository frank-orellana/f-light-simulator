import { runtimeFrom, type Runtime } from '@f-light/core/runtime';
import { desktop } from './desktop';

// The build the game runs in (core runtime.ts): browser, desktop app, Steam build or phone app.
// Read once; whether a WebXR session is open is not part of it (that is a moment, not a build).
let cached: Runtime | undefined;

// The Capacitor apps' native bridge puts this on the page before the game loads; a browser has none.
interface CapacitorBridge { getPlatform?: () => string }

export function runtime(): Runtime {
  cached ??= runtimeFrom(navigator.userAgent, {
    native: (globalThis as { Capacitor?: CapacitorBridge }).Capacitor?.getPlatform?.(),
    touchPoints: navigator.maxTouchPoints,
    // The desktop app's preload API says when Steam started it.
    steam: desktop()?.steam === true,
  });
  return cached;
}
