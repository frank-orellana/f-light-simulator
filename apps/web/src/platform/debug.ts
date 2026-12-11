/** Developer diagnostics, switched on with `?debug=1` in the URL. */
const params = new URLSearchParams(location.search);
export const debug = params.get('debug') === '1';

/**
 * In debug mode, where the RC pilot stands instead of the map's spot: `&pilot=x,z` (metres in
 * the map's frame), for test spots such as one inside a wood (docs/TREES.md, Step 1).
 */
export const debugPilot = (() => {
  const at = params.get('pilot')?.split(',').map(Number);
  return debug && at?.length === 2 && at.every(Number.isFinite) ? at as [number, number] : undefined;
})();

/**
 * In debug mode, the tree lab (render/treeLab.ts): `&treelab=1` for groves of every technique
 * near the start, `&treelab=<technique>` for a wood of 400 of one.
 */
export const debugTreeLab = debug ? params.get('treelab') ?? undefined : undefined;

const STYLE = 'color:#6cf;font-weight:bold';

/** console.log with an [f-light] tag, only in debug mode. */
export function debugLog(...args: unknown[]) {
  if (debug) console.log('%c[f-light]', STYLE, ...args);
}

/** console.error with an [f-light] tag, always on: these are real failures. */
export function errorLog(...args: unknown[]) {
  console.error('%c[f-light]', STYLE, ...args);
}
