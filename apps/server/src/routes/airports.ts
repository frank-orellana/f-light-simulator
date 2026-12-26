// GET /v1/airports?q=: the world's airports that match best, a few at a time, never the list.
import { Hono } from 'hono';
import { AIRPORT_SEARCH, searchWords } from '@f-light/core/airportSearch';
import type { AppDeps } from '../app.ts';
import { apiError, rateLimit } from '../http.ts';

/** Seconds a browser keeps an answer: the airports change about once a month. */
const MAX_AGE = 24 * 60 * 60;

export function airportRoutes({ stores, allowRequest, allowSearch = allowRequest }: AppDeps) {
  const app = new Hono();
  app.get('/', rateLimit(allowSearch), async (c) => {
    const words = searchWords(c.req.query('q') ?? '');
    if (words.join('').length < AIRPORT_SEARCH.minLength) return apiError(c, 400, 'too_short');
    const airports = await stores.airports.search(words);
    if (!airports) return apiError(c, 503, 'no_airports');
    c.header('Cache-Control', `public, max-age=${MAX_AGE}`);
    return c.json({ airports });
  });
  return app;
}
