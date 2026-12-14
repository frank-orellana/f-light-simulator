import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { apiError, type AllowRequest } from './http.ts';
import { controllerRoutes, type ControllerAccess } from './routes/controllers.ts';
import { eventRoutes } from './routes/events.ts';
import type { Stores } from './stores/index.ts';

/** Everything the routes depend on: built from platform bindings in index.ts, or by tests. */
export interface AppDeps {
  stores: Stores;
  allowedOrigins: string[];
  now: () => number;
  /** Platform rate limit (e.g. per IP); see rateLimit() in http.ts. */
  allowRequest?: AllowRequest;
  /** Who may change the controller database (local dev, or the admin token). */
  controllerAccess?: ControllerAccess;
}

/** What createApp takes: the deps, with the clock optional. */
export type AppOptions = Omit<AppDeps, 'now'> & { now?: () => number };

/**
 * Runtime-independent HTTP app: runs on Workers today and on Node unchanged. Each area of the
 * API is a router in routes/, mounted under /v1 here.
 */
export function createApp({ now = Date.now, ...rest }: AppOptions) {
  const deps: AppDeps = { ...rest, now };
  const app = new Hono();

  app.use('/v1/*', cors({
    origin: (origin) => (deps.allowedOrigins.includes(origin) ? origin : null),
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE'],
    maxAge: 86400,
  }));

  // skippedEvents: types of events sent by clients newer than this server, not stored.
  app.get('/v1/health', async (c) => c.json({ ok: true, skippedEvents: await deps.stores.events.skipped() }));
  app.route('/v1/events', eventRoutes(deps));
  app.route('/v1/controllers', controllerRoutes(deps));

  app.notFound((c) => apiError(c, 404, 'not_found'));
  app.onError((err, c) => {
    console.error(err); // shows in the platform's logs; the client only gets the code
    return apiError(c, 500, 'internal');
  });
  return app;
}
