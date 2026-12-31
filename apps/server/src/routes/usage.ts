// GET /v1/usage/ask-first: must this player be asked before the game sends usage reports? true, false, or null when their
// country is not known. The country comes with the request from Cloudflare; it is never stored, logged or sent back.
import { Hono } from 'hono';
import { mustAskFirst } from '@f-light/core/usageConsent';
import type { AppDeps } from '../app.ts';

export function usageRoutes({ localCountry }: AppDeps) {
  const app = new Hono();
  // Cheap, and no database read: no rate limit, so a full one never turns reports off.
  app.get('/ask-first', (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json({ ask: mustAskFirst(c.req.header('cf-ipcountry') ?? localCountry) });
  });
  return app;
}
