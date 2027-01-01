// Which build of the game is running: the one place that tells a browser page from the desktop
// app, the phone apps and the Steam build, so telemetry can tell them apart. Plain data, from
// the user agent and what the shell says about itself; the user agent itself is never sent.
import type { AppSignInStart } from './appSignIn.ts';
import { systemFromUserAgent } from './controllers/system.ts';

/**
 * web: a browser page (computer, phone, tablet). quest-browser: the Quest's flat browser.
 * webxr: inside an immersive WebXR session. electron: the desktop app (its direct download).
 * steam: the desktop app's Steam build. android-app, ios-app: the Capacitor apps.
 */
export const RUNTIMES = ['web', 'quest-browser', 'webxr', 'electron', 'steam', 'android-app', 'ios-app'] as const;
export type Runtime = typeof RUNTIMES[number];

export const isRuntime = (value: unknown): value is Runtime =>
  typeof value === 'string' && (RUNTIMES as readonly string[]).includes(value);

export interface RuntimeHints {
  /** Capacitor's own answer (`Capacitor.getPlatform()`): 'android', 'ios' or 'web'. */
  native?: string;
  /** The desktop app says it is the Steam build (its preload API: desktopBridgeFrom). */
  steam?: boolean;
  /** Inside an immersive WebXR session. */
  xr?: boolean;
  /** navigator.maxTouchPoints (see osFromUserAgent). */
  touchPoints?: number;
}

/** The build the game runs in. The app shells come first: their WebViews look like browsers. */
export function runtimeFrom(ua: string, hints: RuntimeHints = {}): Runtime {
  if (hints.native === 'android') return 'android-app';
  if (hints.native === 'ios') return 'ios-app';
  const { platform } = systemFromUserAgent(ua, hints.xr, hints.touchPoints);
  if (platform === 'electron') return hints.steam ? 'steam' : 'electron';
  return platform;
}

/** What the desktop app's preload API tells the page (window.fLightDesktop, apps/desktop/preload.cjs). */
export interface DesktopBridge {
  version: 1;
  /** Steam started the app: the Steam build. */
  steam: boolean;
  /** The session's token, encrypted by the system. */
  session: { load(): Promise<string | null>; save(token: string): Promise<void>; clear(): Promise<void> };
  signIn: {
    /** Opens the server's sign-in page in the system's browser. The app decides which server and which app it is. */
    open(start: AppSignInStart): Promise<void>;
    /** Hears each address the browser comes back with, one that opened the app included. */
    onReturn(heard: (url: string) => void): void;
  };
  window: {
    /** Hears each time the window is minimised or hidden (true), and is back (false). */
    onHidden(heard: (hidden: boolean) => void): void;
  };
}

const hasFunctions = (value: unknown, names: readonly string[]) =>
  typeof value === 'object' && value !== null && names.every((name) => typeof (value as Record<string, unknown>)[name] === 'function');

/** The desktop app's preload API, checked; undefined in a browser or for anything unexpected. */
export function desktopBridgeFrom(value: unknown): DesktopBridge | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const v = value as Record<string, unknown>;
  if (v.version !== 1 || typeof v.steam !== 'boolean') return undefined;
  if (!hasFunctions(v.session, ['load', 'save', 'clear']) || !hasFunctions(v.signIn, ['open', 'onReturn']) || !hasFunctions(v.window, ['onHidden'])) return undefined;
  const { session, signIn, window } = value as DesktopBridge;
  return { version: 1, steam: v.steam, session, signIn, window };
}
