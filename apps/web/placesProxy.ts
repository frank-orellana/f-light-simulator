/**
 * The dev servers' /places-dev/* -> geodata's /places/*, and nothing else of geodata: its API has
 * no login and the dev servers are open to the LAN, so a path that climbs out ("..", also as
 * %2e%2e) must not reach it.
 */
export function placesDevPath(path: string): string {
  const { pathname, search } = new URL(path.replace(/^\/places-dev/, '/places'), 'http://geodata');
  return pathname.startsWith('/places/') ? pathname + search : '/places/';
}

/** The page of the Android dev app (capacitor.config.ts), to which this computer is another site. */
const DEV_APP = 'http://localhost';
interface Asked { method?: string; headers: Record<string, string | string[] | undefined> }

/**
 * The scenery, for any device on the network and not only the paired ones (Frank: the bench 2026-12-24, as an unpaired
 * browser measured bare ground; dev, preview and the Android dev app 2026-12-25, to try them without a cable). Reading
 * only; geodata sees this computer ask, and its guard still refuses other websites' requests, all but the dev app's.
 */
export const openPlaces = (port: string | number = process.env.GEODATA_PORT ?? 8790) => ({
  '/places-dev': {
    target: `http://127.0.0.1:${port}`, changeOrigin: true, rewrite: placesDevPath,
    bypass: (req: Asked) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return false as const;
      if (req.headers.origin === DEV_APP) for (const name of ['origin', 'sec-fetch-site']) delete req.headers[name];
      return undefined;
    },
  },
});
