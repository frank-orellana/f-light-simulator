// Where the game runs, as plain data, from the user agent the web app passes in. Coarse on
// purpose: a family, a major version and an OS. The user agent itself is never stored or sent.
import type { Platform } from './db.ts';

export interface SystemInfo {
  /** chrome, edge, opera, firefox, safari, quest (Meta's Quest browser, Chromium based), other. */
  browser: string;
  /** chromium, gecko, webkit or other: browsers of one engine usually report controllers alike. */
  engine: string;
  version: number; // major; 0 when unknown
  os: string; // windows, android, macos, ios, linux, chromeos, horizon (Quest), other
  platform: Platform;
}

const BROWSERS: [RegExp, string, string][] = [
  [/OculusBrowser\/(\d+)/, 'quest', 'chromium'],
  [/Edg(?:A|iOS)?\/(\d+)/, 'edge', 'chromium'],
  [/OPR\/(\d+)/, 'opera', 'chromium'],
  [/(?:Firefox|FxiOS)\/(\d+)/, 'firefox', 'gecko'],
  [/Electron\/(\d+)/, 'electron', 'chromium'],
  [/(?:Chrome|CriOS)\/(\d+)/, 'chrome', 'chromium'],
  [/Version\/(\d+).*Safari/, 'safari', 'webkit'],
];
const SYSTEMS: [RegExp, string][] = [
  [/OculusBrowser|Quest/, 'horizon'], [/Android/, 'android'], [/iPhone|iPad/, 'ios'], [/CrOS/, 'chromeos'],
  [/Windows/, 'windows'], [/Mac OS X/, 'macos'], [/Linux/, 'linux'],
];

/**
 * The OS a user agent names, corrected for touch: a phone's "desktop site" mode claims Linux
 * (Android) or a Mac (iPhone, and iPads by default), but desktops seldom have a touch screen.
 * touchPoints: navigator.maxTouchPoints. A Linux laptop with a touch screen reads as Android.
 */
export function osFromUserAgent(ua: string, touchPoints = 0): string {
  const os = SYSTEMS.find(([re]) => re.test(ua))?.[1] ?? 'other';
  if (touchPoints > 1 && os === 'linux') return 'android';
  if (touchPoints > 1 && os === 'macos') return 'ios';
  return os;
}

/** The system from a user agent. xr: inside an immersive WebXR session; touchPoints: see osFromUserAgent. */
export function systemFromUserAgent(ua: string, xr = false, touchPoints = 0): SystemInfo {
  let browser = 'other', engine = 'other', version = 0;
  for (const [re, name, eng] of BROWSERS) {
    const m = re.exec(ua);
    if (m) { browser = name; engine = eng; version = Number(m[1]); break; }
  }
  if (browser === 'other' && /AppleWebKit/.test(ua)) engine = 'webkit';
  const os = osFromUserAgent(ua, touchPoints);
  // iOS browsers are all WebKit inside, whatever they call themselves.
  if (os === 'ios') engine = 'webkit';
  const platform: Platform = xr ? 'webxr' : browser === 'electron' ? 'electron' : browser === 'quest' ? 'quest-browser' : 'web';
  return { browser, engine, version, os, platform };
}

/**
 * The engine and OS in the short text a saved setup carries ("Firefox 146 Windows", the web
 * app's browserSummary), as a layout's match names them; null when either is not known.
 */
export function systemFromSummary(summary: string | undefined): { browser: string; os: string } | null {
  const s = (summary ?? '').toLowerCase();
  const os = ['windows', 'android', 'macos', 'ios', 'linux', 'chromeos'].find((o) => s.endsWith(` ${o}`));
  const browser = os === 'ios' ? 'webkit' : /^firefox/.test(s) ? 'gecko' : /^safari/.test(s) ? 'webkit'
    : /^(edge|chrome|opera)/.test(s) ? 'chromium' : undefined;
  return os && browser ? { browser, os } : null;
}

/** In words for people: "Edge 143 on Windows (web)". */
export const describeSystem = (s: SystemInfo) =>
  `${s.browser}${s.version ? ` ${s.version}` : ''} on ${s.os} (${s.platform})`;
