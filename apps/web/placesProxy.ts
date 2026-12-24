/**
 * The dev servers' /places-dev/* -> geodata's /places/*, and nothing else of geodata: its API has
 * no login and the dev servers are open to the LAN, so a path that climbs out ("..", also as
 * %2e%2e) must not reach it.
 */
export function placesDevPath(path: string): string {
  const { pathname, search } = new URL(path.replace(/^\/places-dev/, '/places'), 'http://geodata');
  return pathname.startsWith('/places/') ? pathname + search : '/places/';
}

/**
 * The bench server's own: any device on the network may read the scenery, not only the paired ones
 * (Frank, 2026-12-24), as an unpaired browser measured bare ground. Reading only; geodata sees this
 * computer ask, and its guard still refuses other websites' requests.
 */
export const openPlaces = (port: string | number = process.env.GEODATA_PORT ?? 8790) => ({
  '/places-dev': {
    target: `http://127.0.0.1:${port}`, changeOrigin: true, rewrite: placesDevPath,
    bypass: (req: { method?: string }) => (req.method === 'GET' || req.method === 'HEAD' ? undefined : false as const),
  },
});
