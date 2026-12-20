// GET and PUT /v1/profile: signed-in player profile sync with version and updatedAt.
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cloudProfile, migrateProfile } from '@f-light/core/profile';
import type { AppDeps } from '../app.ts';
import type { AuthInstance } from '../auth.ts';
import { apiError, rateLimit, readJson } from '../http.ts';
import { isAllowedOrigin } from './account.ts';
import { requireSession } from './auth.ts';

/** Cap profile payload at 128 KB (plenty for controller calibrations, setups, and progress). */
export const MAX_PROFILE_BYTES = 128 * 1024;
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

function isKnownProfileObject(v: unknown): v is { version: number; updatedAt?: unknown } {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const ver = (v as { version?: unknown }).version;
  return ver === 1 || ver === 2;
}

export function profileRoutes(deps: AppDeps, auth: AuthInstance | undefined) {
  return new Hono()
    .get('/', async (c) => {
      const check = await requireSession(auth, c);
      if (!check.ok) return check.response;
      if (c.req.query('owner') && c.req.query('owner') !== check.session.user.id) return apiError(c, 403, 'account_changed');
      const record = await deps.stores.profiles.get(check.session.user.id);
      if (!record) return c.json({ profile: null });
      return c.json(record);
    })
    .put(
      '/',
      rateLimit(deps.allowRequest),
      bodyLimit({ maxSize: MAX_PROFILE_BYTES, onError: (c) => apiError(c, 413, 'too_large') }),
      async (c) => {
        // Like the account writes: a browser on another site never writes the profile.
        const origin = c.req.header('origin');
        if (origin && !isAllowedOrigin(origin, c.req.url, deps.allowedOrigins)) {
          return apiError(c, 403, 'invalid_origin');
        }
        const check = await requireSession(auth, c);
        if (!check.ok) return check.response;

        if (c.req.query('owner') && c.req.query('owner') !== check.session.user.id) return apiError(c, 403, 'account_changed');
        const body = await readJson(c);
        if (body === undefined) return apiError(c, 400, 'bad_json');
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          return apiError(c, 400, 'invalid_profile');
        }

        const raw = body as { profile?: unknown; expectedUpdatedAt?: unknown };
        if (!isKnownProfileObject(raw.profile)) return apiError(c, 400, 'invalid_profile');
        if (
          raw.expectedUpdatedAt !== undefined
          && (typeof raw.expectedUpdatedAt !== 'number'
            || !Number.isSafeInteger(raw.expectedUpdatedAt)
            || raw.expectedUpdatedAt < 0
            || raw.expectedUpdatedAt >= Number.MAX_SAFE_INTEGER)
        ) {
          return apiError(c, 400, 'invalid_expected_updated_at');
        }

        const normalized = cloudProfile(migrateProfile(raw.profile));
        // Ensure updatedAt advances monotonically so optimistic concurrency detects changes.
        const now = deps.now();
        const prevExpected = raw.expectedUpdatedAt;
        const clientAt = Number.isSafeInteger(normalized.updatedAt) && normalized.updatedAt >= 0
          ? Math.min(normalized.updatedAt, now + MAX_CLOCK_SKEW_MS)
          : 0;
        const stampedAt = Math.max(
          now,
          clientAt,
          prevExpected !== undefined ? prevExpected + 1 : 0,
        );
        const profile = { ...normalized, updatedAt: stampedAt };

        const result = await deps.stores.profiles.save(check.session.user.id, profile, prevExpected);
        if (!result.saved) return c.json({ error: 'conflict', current: result.current }, 409);
        return c.json(result.record);
      },
    );
}
