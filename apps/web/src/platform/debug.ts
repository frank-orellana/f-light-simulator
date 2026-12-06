/** Developer diagnostics, switched on with `?debug=1` in the URL. */
export const debug = new URLSearchParams(location.search).get('debug') === '1';

const STYLE = 'color:#6cf;font-weight:bold';

/** console.log with an [f-light] tag, only in debug mode. */
export function debugLog(...args: unknown[]) {
  if (debug) console.log('%c[f-light]', STYLE, ...args);
}

/** console.error with an [f-light] tag, always on: these are real failures. */
export function errorLog(...args: unknown[]) {
  console.error('%c[f-light]', STYLE, ...args);
}
