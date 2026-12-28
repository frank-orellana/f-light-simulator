import { Hono, type Context } from 'hono';
import type { AppDeps } from '../app.ts';
import type { AuthInstance } from '../auth.ts';
import { apiError, rateLimit } from '../http.ts';

/**
 * Resolves the signed-in session from the request's cookies/headers, or null when anonymous
 * or when auth is not configured on this server.
 */
export async function readSession(auth: AuthInstance | undefined, headers: Headers) {
  if (!auth) return null;
  const result = await auth.api.getSession({ headers });
  if (!result) return null;
  return result;
}

/** Ensures a request has a signed-in session; returns the session or a 401 JSON response. */
export async function requireSession(auth: AuthInstance | undefined, c: Context) {
  if (!auth) return { ok: false as const, response: apiError(c, 503, 'auth_not_configured') };
  const session = await readSession(auth, c.req.raw.headers);
  if (!session) return { ok: false as const, response: apiError(c, 401, 'unauthorized') };
  return { ok: true as const, session };
}

/**
 * Auth routes mounted under /v1/auth/* (in dev Vite strips /api so /api/v1/auth/* reaches here).
 * Mutating requests (sign-in, code requests, linking, deletion) pass through the rate limiter.
 */
export function authRoutes(deps: AppDeps, auth: AuthInstance | undefined) {
  const app = new Hono();
  const limit = rateLimit(deps.allowAuthRequest ?? deps.allowRequest);

  app.get('/providers', (c) => c.json({
    configured: !!auth,
    emailOtp: !!deps.auth?.sendEmail,
    emailPassword: !!auth && deps.auth?.emailPassword !== false,
    google: !!deps.auth?.google,
    steam: !!deps.auth?.steam,
  }));

  app.post('/*', limit);
  app.get('/steam/*', limit);
  app.get('/app/*', limit);
  app.post('/email-otp/*', (c, next) => {
    if (!auth) return apiError(c, 503, 'auth_not_configured');
    if (!deps.auth?.sendEmail) return apiError(c, 503, 'email_delivery_not_configured');
    return next();
  });
  app.all('/*', (c) => {
    if (!auth) return apiError(c, 503, 'auth_not_configured');
    return auth.handler(c.req.raw);
  });

  return app;
}
