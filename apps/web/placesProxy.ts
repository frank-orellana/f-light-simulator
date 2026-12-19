/**
 * The dev servers' /places-dev/* -> geodata's /places/*, and nothing else of geodata: its API has
 * no login and the dev servers are open to the LAN, so a path that climbs out ("..", also as
 * %2e%2e) must not reach it.
 */
export function placesDevPath(path: string): string {
  const { pathname, search } = new URL(path.replace(/^\/places-dev/, '/places'), 'http://geodata');
  return pathname.startsWith('/places/') ? pathname + search : '/places/';
}
