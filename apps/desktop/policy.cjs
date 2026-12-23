// The desktop app's rules as plain functions, so they are tested without Electron
// (policy.test.ts): which origins the page may reach, which links open in the system browser,
// the Steam build, full screen kept across launches and the F11 key. main.cjs applies them.

/** Origins (scheme, host, port) of absolute http(s) addresses; relative ones stay on the game's origin. */
/** @param {readonly unknown[]} urls */
function originsOf(urls) {
  const origins = new Set();
  for (const url of urls) {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) continue;
    try { origins.add(new URL(url).origin); } catch { /* not an address */ }
  }
  return [...origins].sort();
}

/**
 * The origins the built game talks to besides its own: the API (sign-in, profile sync and
 * telemetry go there) and remote places, from the build's VITE_API_URL and VITE_PLACES_BASE_URL.
 */
const buildOrigins = (/** @type {Record<string, string | undefined>} */ env) => originsOf([env.VITE_API_URL, env.VITE_PLACES_BASE_URL]);

/** The content security policy: the game's own origin, and connections to those origins only. */
/** @param {readonly string[]} [origins] */
function contentSecurityPolicy(origins = []) {
  const connect = ["'self'", 'blob:', 'data:', ...originsOf(origins)].join(' ');
  return "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
    `worker-src 'self' blob:; connect-src ${connect}; object-src 'none'; base-uri 'none'`;
}

/** origins.json beside the built game ({ connect: [...] }); none or unreadable: the game's own origin only. */
/** @param {string} text */
function readOrigins(text) {
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed?.connect) ? originsOf(parsed.connect) : [];
  } catch {
    return [];
  }
}

/**
 * Whether a link the page opens goes to the system browser: plain https addresses only, with
 * no user name or password in them. Anything else (file:, custom schemes, http) does nothing.
 */
/** @param {string} url */
function opensExternally(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.username && !u.password && !!u.hostname;
  } catch {
    return false;
  }
}

/** Launched by Steam: it sets SteamAppId (or SteamGameId) for the game it starts. */
const isSteamLaunch = (/** @type {Record<string, string | undefined>} */ env) => !!(env.SteamAppId || env.SteamGameId);

/**
 * The direct download's update feed, from FLIGHT_UPDATE_URL when the installer is built: an https
 * folder (it ends in /), with no query, fragment or user. Unset or empty: no feed, no updates.
 * @param {Record<string, string | undefined>} env
 * @returns {string | undefined}
 */
function updateFeed(env) {
  const text = env.FLIGHT_UPDATE_URL?.trim();
  if (!text) return undefined;
  /** @type {URL} */
  let url;
  try { url = new URL(text); } catch { throw new Error('FLIGHT_UPDATE_URL is not an address: ' + text); }
  if (url.protocol !== 'https:' || url.search || url.hash || url.username || url.password)
    throw new Error('FLIGHT_UPDATE_URL must be a plain https folder: ' + text);
  return url.href.endsWith('/') ? url.href : url.href + '/';
}

/**
 * Whether the app checks its feed for a newer version: only the installed direct download (packaged,
 * with a feed built in), never when Steam started it, since Steam updates its own builds.
 * @param {{ packaged: boolean, steam: boolean, feed: boolean }} launch
 */
const checksForUpdates = ({ packaged, steam, feed }) => packaged && feed && !steam;

/** The window's saved state (window.json in the user data folder); anything unreadable is the default. */
/** @param {string} text */
function readWindowState(text) {
  try {
    const parsed = JSON.parse(text);
    return { fullScreen: parsed?.fullScreen === true };
  } catch {
    return { fullScreen: false };
  }
}

/** F11 pressed, alone: toggles the window's own full screen (Electron's before-input-event input). */
const isFullScreenKey = (/** @type {Partial<import('electron').Input> | undefined} */ input) =>
  input?.type === 'keyDown' && input.key === 'F11' && !input.isAutoRepeat &&
  !input.control && !input.alt && !input.meta && !input.shift;

module.exports = {
  buildOrigins, checksForUpdates, contentSecurityPolicy, isFullScreenKey, isSteamLaunch, opensExternally,
  originsOf, readOrigins, readWindowState, updateFeed,
};
