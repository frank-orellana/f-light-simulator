// The hosted game's security headers (Cloudflare Pages reads them from _headers beside
// index.html; vite.config.ts writes it), and the Android app's content security policy, a meta
// tag in its index.html. The desktop app has its own, which this follows (apps/desktop/policy.cjs).
// Whether the game still loads under them: the smoke test, whose preview server sends _headers.

/** Origins (scheme, host, port) of absolute http(s) addresses; relative ones are the game's own. */
export function originsOf(urls: readonly (string | undefined)[]): string[] {
  const origins = new Set<string>();
  for (const url of urls) {
    if (!url || !/^https?:\/\//i.test(url)) continue;
    try { origins.add(new URL(url).origin); } catch { /* not an address */ }
  }
  return [...origins].sort();
}

/**
 * Everything from the game's own origin; pictures and connections also from `urls`' origins
 * (the API: sign-in, profile sync, telemetry; remote places: tiles, photos, courses), and from
 * blob: and data: (what the game makes itself: tile pictures, saved files, inlined assets).
 * Styles inline too (Vue's style bindings). `inlineScripts`: the Android app, where Capacitor
 * puts its bridge into the page as an inline script.
 */
export function contentSecurityPolicy(urls: readonly (string | undefined)[], { inlineScripts = false } = {}): string {
  const remote = originsOf(urls);
  return [
    "default-src 'self'",
    inlineScripts ? "script-src 'self' 'unsafe-inline'" : "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    ["img-src 'self' data: blob:", ...remote].join(' '),
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    ["connect-src 'self' blob: data:", ...remote].join(' '),
    "object-src 'none'",
    "base-uri 'none'",
  ].join('; ');
}

/**
 * Browser features the game never uses, turned off for it and anything it might load. Left on:
 * what it uses (gamepads, WebXR, full screen, the screen wake lock, the clipboard) and what is
 * planned: the microphone (voice commands) and the location (starting at the closest airport),
 * todo/controllers.md and todo/maps.md. A feature the game takes up must come off this list.
 */
export const UNUSED_FEATURES = ['camera', 'display-capture', 'hid', 'midi', 'payment', 'serial', 'usb'] as const;

/** A year, in seconds: browsers keep to https for the game's address that long after a visit. */
export const HSTS_MAX_AGE = 365 * 24 * 60 * 60;

/**
 * The hosted game's headers, on every path. Chrome and Edge send a crash report (out of memory,
 * a hung page) to the endpoint Reporting-Endpoints names, the API's /v1/reports, only over
 * https. No other site may show the game in a frame (Frank, 2026-12-28: not on itch.io either):
 * frame-ancestors for today's browsers, X-Frame-Options for old ones. The game's own pages may,
 * as the benchmark does (dev/benchRunner.ts). Not in the Android app's meta tag, where browsers
 * ignore frame-ancestors.
 */
export function hostedHeaders(api: string | undefined, places: string | undefined): [string, string][] {
  const headers: [string, string][] = [
    ['Content-Security-Policy', `${contentSecurityPolicy([api, places])}; frame-ancestors 'self'`],
    ['X-Frame-Options', 'SAMEORIGIN'],
    ['X-Content-Type-Options', 'nosniff'],
    ['Referrer-Policy', 'strict-origin-when-cross-origin'],
    // Its own host only: other names on the same domain may not have https yet.
    ['Strict-Transport-Security', `max-age=${HSTS_MAX_AGE}`],
    ['Permissions-Policy', UNUSED_FEATURES.map((f) => `${f}=()`).join(', ')],
  ];
  if (api && /^https:\/\//.test(api)) headers.push(['Reporting-Endpoints', `crash-reporting="${api.replace(/\/$/, '')}/v1/reports"`]);
  return headers;
}

/** Cloudflare Pages' _headers: the headers for every path. */
export const headersFile = (headers: readonly [string, string][]) =>
  `/*\n${headers.map(([name, value]) => `  ${name}: ${value}\n`).join('')}`;

/** The headers in a _headers file, for every path (the preview server sends them as Pages does). */
export function readHeadersFile(text: string): [string, string][] {
  const headers: [string, string][] = [];
  for (const line of text.split('\n')) {
    const [, name, value] = /^\s+([\w-]+):\s*(.+?)\s*$/.exec(line) ?? [];
    if (name && value) headers.push([name, value]);
  }
  return headers;
}
