// Signed-in account endpoints beyond Better Auth's built-ins:
// - GET /v1/account/handle-available?handle=...: validate & check availability of a @handle.
// - PATCH /v1/account/identity: update free displayName and/or unique @handle.
// - POST /v1/account/password: optionally set an initial password for an OTP/OAuth/Steam account.
// - POST /v1/account/install: link the browser's anonymous telemetry install ID to this account.
// - GET /v1/account/export: export the player's account, linked providers, profile, and installs.
import { validateDisplayName, validateHandle } from '@f-light/core/account';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AppDeps } from '../app.ts';
import type { AuthInstance } from '../auth.ts';
import { apiError, rateLimit, readJson } from '../http.ts';
import { readSession, requireSession } from './auth.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

/** A browser Origin header the API accepts writes from: an allowed game origin, or its own. */
export const isAllowedOrigin = (origin: string, reqUrl: string, allowed: readonly string[]) =>
  allowed.includes(origin) || origin === new URL(reqUrl).origin;

export function accountRoutes(deps: AppDeps, auth: AuthInstance | undefined) {
  return new Hono()
    .get('/handle-available', rateLimit(deps.allowRequest), async (c) => {
      const raw = c.req.query('handle') ?? '';
      const checked = validateHandle(raw);
      if (!checked.ok) return c.json({ available: false, reason: checked.error });

      const claim = await deps.stores.auth.handleClaim(checked.handle, deps.now());
      if (!claim) return c.json({ available: true, handle: checked.handle });
      const current = await readSession(auth, c.req.raw.headers);
      const available = current?.user.id === claim.ownerId;
      return c.json({ available, handle: checked.handle, ...(available ? {} : { reason: 'taken' }) });
    })
    .patch(
      '/identity',
      rateLimit(deps.allowAuthRequest ?? deps.allowRequest),
      bodyLimit({ maxSize: 2048, onError: (c) => apiError(c, 413, 'too_large') }),
      async (c) => {
        const origin = c.req.header('origin');
        if (origin && !isAllowedOrigin(origin, c.req.url, deps.allowedOrigins)) {
          return apiError(c, 403, 'invalid_origin');
        }
        const check = await requireSession(auth, c);
        if (!check.ok) return check.response;

        const body = await readJson(c);
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          return apiError(c, 400, 'bad_json');
        }
        const raw = body as { displayName?: unknown; handle?: unknown };
        const patch: { name?: string; handle?: string | null } = {};

        if (raw.displayName !== undefined) {
          if (typeof raw.displayName !== 'string') return apiError(c, 400, 'invalid_display_name');
          const checked = validateDisplayName(raw.displayName);
          if (!checked.ok) return c.json({ error: 'invalid_display_name', detail: checked.error }, 400);
          patch.name = checked.name;
        }

        if (raw.handle !== undefined) {
          if (raw.handle === null || (typeof raw.handle === 'string' && raw.handle.trim() === '')) {
            patch.handle = null;
          } else if (typeof raw.handle === 'string') {
            const checked = validateHandle(raw.handle);
            if (!checked.ok) return c.json({ error: 'invalid_handle', detail: checked.error }, 400);
            patch.handle = checked.handle;
          } else {
            return apiError(c, 400, 'invalid_handle');
          }
        }

        if (patch.name === undefined && patch.handle === undefined) {
          return apiError(c, 400, 'nothing_to_update');
        }

        const outcome = await deps.stores.auth.updateIdentity(check.session.user.id, patch, deps.now());
        if (outcome === 'handle_taken' || outcome === 'handle_cooldown') return apiError(c, 409, outcome);
        if (outcome === 'not_found') return apiError(c, 404, 'not_found');

        const currentHandle = (check.session.user as { handle?: string | null }).handle ?? null;
        return c.json({
          displayName: patch.name ?? check.session.user.name,
          handle: patch.handle !== undefined ? patch.handle : currentHandle,
        });
      },
    )
    .post(
      '/password',
      rateLimit(deps.allowAuthRequest ?? deps.allowRequest),
      bodyLimit({ maxSize: 1024, onError: (c) => apiError(c, 413, 'too_large') }),
      async (c) => {
        const origin = c.req.header('origin');
        if (origin && !isAllowedOrigin(origin, c.req.url, deps.allowedOrigins)) {
          return apiError(c, 403, 'invalid_origin');
        }
        const check = await requireSession(auth, c);
        if (!check.ok) return check.response;

        const body = await readJson(c);
        if (body === undefined) return apiError(c, 400, 'bad_json');
        const newPassword = (body as { newPassword?: unknown } | null)?.newPassword;
        if (
          typeof newPassword !== 'string'
          || newPassword.length < MIN_PASSWORD_LENGTH
          || newPassword.length > MAX_PASSWORD_LENGTH
        ) {
          return apiError(c, 400, 'invalid_password');
        }

        try {
          await auth!.api.setPassword({
            body: { newPassword },
            headers: c.req.raw.headers,
          });
          return c.json({ ok: true });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (/already has a password/i.test(msg)) return apiError(c, 409, 'password_already_set');
          throw err;
        }
      },
    )
    .post(
      '/install',
      rateLimit(deps.allowRequest),
      bodyLimit({ maxSize: 1024, onError: (c) => apiError(c, 413, 'too_large') }),
      async (c) => {
        const origin = c.req.header('origin');
        if (origin && !isAllowedOrigin(origin, c.req.url, deps.allowedOrigins)) {
          return apiError(c, 403, 'invalid_origin');
        }
        const check = await requireSession(auth, c);
        if (!check.ok) return check.response;

        const body = await readJson(c);
        if (body === undefined) return apiError(c, 400, 'bad_json');
        const installId = (body as { installId?: unknown } | null)?.installId;
        if (typeof installId !== 'string' || !UUID.test(installId)) {
          return apiError(c, 400, 'invalid_install_id');
        }

        await deps.stores.profiles.linkInstall(check.session.user.id, installId.toLowerCase(), deps.now());
        return c.body(null, 204);
      },
    )
    .get('/deletion', rateLimit(deps.allowRequest), async (c) => {
      const check = await requireSession(auth, c);
      if (!check.ok) return check.response;
      c.header('Cache-Control', 'no-store');
      return c.json({ deleteAt: await deps.stores.auth.deletionDeadline(check.session.user.id) });
    })
    .post('/deletion', rateLimit(deps.allowAuthRequest ?? deps.allowRequest),
      bodyLimit({ maxSize: 512, onError: (c) => apiError(c, 413, 'too_large') }), async (c) => {
        const check = await requireSession(auth, c);
        if (!check.ok) return check.response;
        const origin = c.req.header('origin');
        if (!origin || !isAllowedOrigin(origin, c.req.url, deps.allowedOrigins)
          || !c.req.header('content-type')?.startsWith('application/json')) return apiError(c, 403, 'invalid_origin');
        const rawBody = await readJson(c);
        if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) return apiError(c, 400, 'bad_json');
        const body = rawBody as { action?: unknown; userId?: unknown };
        const id = check.session.user.id;
        if (body.userId !== id) return apiError(c, 409, 'account_changed');
        const now = deps.now();
        if (body.action === 'cancel') {
          if (!await deps.stores.auth.cancelDeletion(id, now)) return apiError(c, 409, 'deletion_unavailable');
          return c.json({ deleteAt: null });
        }
        if (body.action !== 'schedule') return apiError(c, 400, 'invalid_action');
        if (now - check.session.session.createdAt.getTime() >= 86400000) return apiError(c, 403, 'reauth_required');
        const grace = deps.deletionGraceMs ?? 7 * 24 * 60 * 60 * 1000;
        return c.json({ deleteAt: await deps.stores.auth.scheduleDeletion(id, now + grace) });
      })
    .get('/export', rateLimit(deps.allowAuthRequest ?? deps.allowRequest), async (c) => {
      const check = await requireSession(auth, c);
      if (!check.ok) return check.response;

      const userId = check.session.user.id;
      c.header('Cache-Control', 'no-store');
      const [deleteAt, profileRecord, installs, accounts] = await Promise.all([
        deps.stores.auth.deletionDeadline(userId),
        deps.stores.profiles.get(userId),
        deps.stores.profiles.listInstalls(userId),
        auth!.api.listUserAccounts({ headers: c.req.raw.headers }),
      ]);

      return c.json({
        deleteAt,
        exportedAt: new Date(deps.now()).toISOString(),
        user: {
          id: check.session.user.id,
          name: check.session.user.name,
          handle: (check.session.user as { handle?: string | null }).handle ?? null,
          email: check.session.user.email,
          emailVerified: check.session.user.emailVerified,
          image: check.session.user.image ?? null,
          createdAt: check.session.user.createdAt,
          updatedAt: check.session.user.updatedAt,
        },
        linkedAccounts: (accounts ?? []).map((a) => ({
          providerId: a.providerId,
          accountId: a.accountId,
          createdAt: a.createdAt,
        })),
        profile: profileRecord?.profile ?? null,
        installs,
      });
    });
}
