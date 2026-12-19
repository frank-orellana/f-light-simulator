// POST /v1/reports: crash reports from Chrome and Edge (the Reporting API), sent by the browser
// itself after a page crashed: out of memory, or hung. Stored with the game's error reports.
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { crashReportsToBatch, LIMITS } from '@f-light/core/telemetry';
import type { AppDeps } from '../app.ts';
import { apiError, rateLimit, readJson } from '../http.ts';

export function reportRoutes({ stores, now, allowRequest }: AppDeps) {
  return new Hono().post(
    '/',
    rateLimit(allowRequest),
    bodyLimit({ maxSize: LIMITS.bytes, onError: (c) => apiError(c, 413, 'too_large') }),
    async (c) => {
      const batch = crashReportsToBatch(await readJson(c), now());
      if (!batch) return apiError(c, 400, 'bad_json');
      if (batch.events.length) await stores.events.insert(batch, now());
      return c.body(null, 204);
    },
  );
}
