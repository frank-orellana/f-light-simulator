// The desktop app's rules as plain functions, so they are tested without Electron
// (policy.test.ts): which origins the page may reach, which server its requests go on to, which links open in the system browser,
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

/** The content security policy: the game's own origin, and connections to and pictures (of maps) from those origins only. */
/** @param {readonly string[]} [origins] */
function contentSecurityPolicy(origins = []) {
  const from = ["'self'", 'blob:', 'data:', ...originsOf(origins)].join(' ');
  return `default-src 'self'; style-src 'self' 'unsafe-inline'; img-src ${from}; ` +
    `worker-src 'self' blob:; connect-src ${from}; object-src 'none'; base-uri 'none'`;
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
 * One of a build's servers: the API's address (its paths begin /v1/) and the maps', neither ending in /.
 * @typedef {{ api: string, places: string }} Server
 * servers: the ones a build was made for, the best first; look: they are one computer's addresses, so
 * find out which answers (servers.ts).
 * @typedef {{ servers: Server[], look: boolean }} Servers
 */

/**
 * servers.json beside a packaged app (build.ts); none, as in the players' own, or unreadable: no servers.
 * @param {string} text
 * @returns {Servers | undefined}
 */
function readServers(text) {
  try {
    const parsed = JSON.parse(text);
    const servers = parsed.servers.map((/** @type {Record<string, unknown>} */ { api, places }) => {
      for (const address of [api, places]) if (typeof address !== 'string' || !/^https?:\/\/[^?#]+[^/?#]$/.test(address)) throw new Error('Not a server');
      return { api, places };
    });
    return servers.length ? { servers, look: parsed.look === true } : undefined;
  } catch {
    return undefined;
  }
}

/** The page's paths that a server answers, not the app's own files. */
const isForwarded = (/** @type {string} */ path) => path.startsWith('/api/v1/') || path.startsWith('/places-dev/');

/**
 * Where a request of the page goes on to: /api/v1/... to the API, /places-dev/... to the maps, and nowhere
 * else on that server or any other, whatever the path says (it may try to climb out with ..).
 * @param {URL} url
 * @param {Server} server
 * @returns {string | undefined}
 */
function forwardTarget({ pathname, search }, { api, places }) {
  if (!isForwarded(pathname)) return undefined;
  const isApi = pathname.startsWith('/api/'), within = isApi ? api + '/v1/' : places + '/';
  const target = new URL(within + pathname.slice((isApi ? '/api/v1/' : '/places-dev/').length) + search);
  return target.href.startsWith(new URL(within).href) ? target.href : undefined;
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

/**
 * The developer's page to open in place of the game, on this computer only: the controller manager, for `pnpm desktop
 * --controllers`. Never in a packaged app, whatever it is started with.
 * @param {{ packaged: boolean, args: readonly string[] }} launch
 */
const toolOrigin = ({ packaged, args }) => (!packaged && args.includes('--controllers') ? 'http://localhost:5181' : undefined);

/** F11 pressed, alone: toggles the window's own full screen (Electron's before-input-event input). */
const isFullScreenKey = (/** @type {Partial<import('electron').Input> | undefined} */ input) =>
  input?.type === 'keyDown' && input.key === 'F11' && !input.isAutoRepeat &&
  !input.control && !input.alt && !input.meta && !input.shift;

/** The screen for a test's window: the one named in ~/.f-light/test-screen (part of its name, such as O34), or any but the main one. */
/** @template {{ id: number, label: string }} T @param {T[]} screens @param {number} main @param {string} named @returns {T | undefined} */
function testScreen(screens, main, named) {
  const name = named.trim().toLowerCase();
  return (name && screens.find((s) => s.label.toLowerCase().includes(name))) || screens.find((s) => s.id !== main);
}

module.exports = {
  buildOrigins, checksForUpdates, contentSecurityPolicy, forwardTarget, isForwarded, isFullScreenKey, isSteamLaunch, opensExternally,
  originsOf, readOrigins, readServers, readWindowState, testScreen, toolOrigin, updateFeed,
};
