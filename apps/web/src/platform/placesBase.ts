/**
 * Where a page streams its places and the world's tiles from; '': nowhere. built: the address the build was made with
 * (VITE_PLACES_BASE_URL). A page of a bench build (pnpm bench) that measures (?bench) has no streamed scenery, to be the
 * same everywhere, unless its run names a map (?map); opened to be played, it has what it was made with (--serve).
 */
export function placesBase(built: string | undefined, mode: string, dev: boolean, search: string): string {
  const asked = new URLSearchParams(search), map = mode === 'bench' && asked.has('map');
  if (mode === 'bench' && asked.has('bench') && !map) return '';
  return built?.trim() ?? (dev || map ? 'places-dev' : '');
}
