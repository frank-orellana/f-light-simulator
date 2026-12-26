// GET /v1/places?q=: the world's places that match best, a few at a time, never the list.
// GET /v1/places/airport/kbos: all that is known of one.
import { Hono } from 'hono';
import { PLACE_SEARCH, searchWords } from '@f-light/core/placeSearch';
import type { AppDeps } from '../app.ts';
import { apiError, rateLimit } from '../http.ts';

/** Browsers keep an answer for a day: the airports change about once a month. */
const KEEP = `public, max-age=${24 * 60 * 60}`;

export function placeRoutes({ stores, allowRequest, allowSearch = allowRequest }: AppDeps) {
  const app = new Hono();
  app.use('*', rateLimit(allowSearch));
  app.get('/', async (c) => {
    const words = searchWords(c.req.query('q') ?? '');
    if (words.join('').length < PLACE_SEARCH.minLength) return apiError(c, 400, 'too_short');
    const places = await stores.places.search(words);
    if (!places) return apiError(c, 503, 'no_places');
    c.header('Cache-Control', KEEP);
    return c.json({ places });
  });
  app.get('/:kind/:slug', async (c) => {
    const details = await stores.places.details(c.req.param('kind'), c.req.param('slug'));
    if (!details) return apiError(c, 404, 'not_found');
    return c.body(details, 200, { 'Content-Type': 'application/json', 'Cache-Control': KEEP });
  });
  return app;
}
