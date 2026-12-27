// POST /v1/events: anonymous usage telemetry and error reports from the game.
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { LIMITS, validateBatch } from '@f-light/core/telemetry';
import type { AppDeps } from '../app.ts';
import { apiError, rateLimit, readJson } from '../http.ts';

/** Per install: at most this many events in the rate window. */
const MINUTE = 60 * 1000;
export const RATE = { events: 300, windowMs: 10 * MINUTE };

export function eventRoutes({ stores, now, allowRequest }: AppDeps) {
  return new Hono().post(
    '/',
    rateLimit(allowRequest),
    bodyLimit({ maxSize: LIMITS.bytes, onError: (c) => apiError(c, 413, 'too_large') }),
    async (c) => {
      const json = await readJson(c);
      if (json === undefined) return apiError(c, 400, 'bad_json');
      const result = validateBatch(json);
      if (!result.ok) return c.json({ error: 'invalid', detail: result.error }, 400);
      const { batch, skipped } = result;
      // Per-install limit on top of the per-IP one: installs behind one IP stay independent.
      // Checked first, to answer at once, and again as the batch is stored, in one step with it,
      // so batches sent at the same moment cannot pass it together.
      const t = now();
      const cap = { since: t - RATE.windowMs, events: RATE.events };
      const recent = await stores.events.countSince(batch.installId, cap.since);
      if (recent >= RATE.events || recent + batch.events.length > RATE.events) {
        return apiError(c, 429, 'rate_limited');
      }
      await stores.events.countSkipped(skipped, batch.appVersion, t);
      if (!batch.events.length) return c.body(null, 204);

      if (!(await stores.events.insert(batch, t, cap))) return apiError(c, 429, 'rate_limited');
      return c.body(null, 204);
    },
  );
}
