// What the game's dev and preview servers pass on to the local API (vite.config.ts, proxy): what
// the game itself calls. Other devices on the network reach these servers (a phone playing), and
// the local API runs in dev mode for any local or private address (apps/server, DEV_WRITES), so
// it cannot tell them from this PC. The game only reads the shipped controllers and their
// pictures, and only sends bug reports; changing the controller database is the controllers app's, behind its device guard,
// and reading the reports is pnpm bug-reports', on this PC.
// (docs/todo/bugs.md, Security audit 2026-12-25.)

const CONTROLLERS = '/api/v1/controllers', BUGS = '/api/v1/bugs';
const under = (path: string, area: string) => path === area || path.startsWith(area + '/') || path.startsWith(area + '%');

/** The ways a server may read a request's path: as sent, decoded, and with dot segments resolved. */
function views(url: string | undefined): string[] {
  const raw = (url ?? '/').split(/[?#]/)[0] || '/';
  let decoded = raw;
  try { decoded = decodeURIComponent(raw); } catch { /* left as sent */ }
  const resolved = (path: string) => { try { return new URL(path, 'http://localhost').pathname; } catch { return path; } };
  return [raw, decoded, resolved(raw), resolved(decoded)].map((path) => path.toLowerCase());
}

/**
 * Whether the game's dev server passes this request on to the local API. A path that is the
 * controllers' in any reading goes on only as a plain read of the shipped list or a picture,
 * written plainly (no escapes or dot segments a server could read another way).
 */
export function gameApiAllows(method: string | undefined, url: string | undefined): boolean {
  const all = views(url);
  if (all.some((path) => under(path, BUGS))) return method === 'POST' && all.every((path) => path === BUGS);
  if (!all.some((path) => under(path, CONTROLLERS))) return true;
  if (method !== 'GET' && method !== 'HEAD') return false;
  if (new Set(all).size !== 1) return false;
  const rest = all[0].slice(CONTROLLERS.length);
  return rest === '/shipped' || /^\/images\/[\w.-]+$/.test(rest) && !rest.includes('..');
}
