// Signed-in account endpoints beyond Better Auth's built-ins:
// - POST /v1/account/install: link the browser's anonymous telemetry install ID to this account.
// - GET /v1/account/export: export the player's account, linked providers, profile, and installs.
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AppDeps } from '../app.ts';
import type { AuthInstance } from '../auth.ts';
import { apiError, rateLimit, readJson } from '../http.ts';
import { requireSession } from './auth.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function accountRoutes(deps: AppDeps, auth: AuthInstance | undefined) {
  return new Hono()
    .post(
      '/install',
      rateLimit(deps.allowRequest),
      bodyLimit({ maxSize: 1024, onError: (c) => apiError(c, 413, 'too_large') }),
      async (c) => {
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
    .get('/export', async (c) => {
      const check = await requireSession(auth, c);
      if (!check.ok) return check.response;

      const userId = check.session.user.id;
      const [profileRecord, installs, accounts] = await Promise.all([
        deps.stores.profiles.get(userId),
        deps.stores.profiles.listInstalls(userId),
        auth!.api.listUserAccounts({ headers: c.req.raw.headers }),
      ]);

      return c.json({
        exportedAt: new Date(deps.now()).toISOString(),
        user: {
          id: check.session.user.id,
          name: check.session.user.name,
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
