import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { LIMITS, validateBatch } from '@f-light/core/telemetry';
import type { EventStore } from './store.ts';

export interface AppOptions {
  store: EventStore;
  allowedOrigins: string[];
  now?: () => number;
  /** Platform rate limit (e.g. per IP), checked before the body is read. */
  allowRequest?: (req: Request) => Promise<boolean>;
}

/** Per install: at most this many events in the rate window. */
export const RATE = { events: 300, windowMs: 10 * 60 * 1000 };

/** Runtime-independent HTTP app: runs on Workers today and on Node unchanged. */
export function createApp({ store, allowedOrigins, now = Date.now, allowRequest }: AppOptions) {
  const app = new Hono();

  app.use('/v1/*', cors({
    origin: (origin) => (allowedOrigins.includes(origin) ? origin : null),
    allowMethods: ['GET', 'POST'],
    maxAge: 86400,
  }));

  app.get('/v1/health', (c) => c.json({ ok: true }));

  app.post(
    '/v1/events',
    async (c, next) => {
      if (allowRequest && !(await allowRequest(c.req.raw))) return c.text('rate limited', 429);
      await next();
    },
    bodyLimit({ maxSize: LIMITS.bytes, onError: (c) => c.text('too large', 413) }),
    async (c) => {
      // sendBeacon posts text/plain (no CORS preflight), so parse the body ourselves.
      let json: unknown;
      try { json = JSON.parse(await c.req.text()); } catch { return c.text('bad json', 400); }

      const result = validateBatch(json);
      if (!result.ok) return c.text(result.error, 400);
      const { batch } = result;

      const t = now();
      const recent = await store.countSince(batch.installId, t - RATE.windowMs);
      if (recent + batch.events.length > RATE.events) return c.text('rate limited', 429);

      await store.insert(batch, t);
      return c.body(null, 204);
    },
  );

  return app;
}
