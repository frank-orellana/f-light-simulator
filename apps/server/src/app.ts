import { Hono, type MiddlewareHandler } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { createAuth, REGISTRATION_COOKIE, type AuthConfig, type AuthInstance } from './auth.ts';
import { apiError, type AllowRequest, type OwnerAccess } from './http.ts';
import { accountRoutes } from './routes/account.ts';
import { authRoutes } from './routes/auth.ts';
import { bugRoutes } from './routes/bugs.ts';
import { controllerRoutes } from './routes/controllers.ts';
import { eventRoutes } from './routes/events.ts';
import { placeRoutes } from './routes/places.ts';
import { profileRoutes } from './routes/profile.ts';
import { reportRoutes } from './routes/reports.ts';
import type { Stores } from './stores/index.ts';

/** Everything the routes depend on: built from platform bindings in index.ts, or by tests. */
export interface AppDeps {
  stores: Stores;
  allowedOrigins: string[];
  /**
   * Origins of the installed apps' own pages (Capacitor: https://localhost, the dev app
   * http://localhost). They sign in with a bearer token instead of a cookie; see appRequest.
   */
  appOrigins?: string[];
  now: () => number;
  deletionGraceMs?: number;
  /** Platform rate limit (e.g. per IP); see rateLimit() in http.ts. */
  allowRequest?: AllowRequest;
  /** Stricter rate limit for auth writes (sign-in, code requests); falls back to allowRequest. */
  allowAuthRequest?: AllowRequest;
  /** The place search's rate limit, asked as the player types; falls back to allowRequest. */
  allowSearch?: AllowRequest;
  /** The bug reports' rate limit, as each may be large; falls back to allowRequest. */
  allowBugs?: AllowRequest;
  /** Who may change the controller database and read bug reports (local dev, or the admin token). */
  ownerAccess?: OwnerAccess;
  /** Better Auth configuration. When omitted, /v1/auth/* returns 503 auth_not_configured. */
  auth?: AuthConfig;
}

/** What createApp takes: the deps, with the clock optional. */
export type AppOptions = Omit<AppDeps, 'now'> & { now?: () => number };

/** Carries the registration proof for an app, which keeps no cookies. */
const PROOF_HEADER = 'X-Registration-Proof';

/**
 * A request from an app's origin never counts by its cookies, only by the token it sends: another
 * page can be served at that origin on a player's own computer (http://localhost), and must not
 * reach, or turn into a token, the session their browser holds for the website. The one cookie
 * it gets is the registration proof, from its header.
 */
const appRequest: MiddlewareHandler = async (c, next) => {
  const headers = new Headers(c.req.raw.headers);
  const proof = headers.get(PROOF_HEADER);
  headers.delete('cookie');
  if (proof && /^[\w.%-]+$/.test(proof)) headers.set('cookie', `${REGISTRATION_COOKIE}=${proof}`);
  c.req.raw = new Request(c.req.raw, { headers });
  await next();
};

/**
 * Runtime-independent HTTP app: runs on Workers today and on Node unchanged. Each area of the
 * API is a router in routes/, mounted under /v1 here.
 */
export function createApp({ now = Date.now, appOrigins = [], ...rest }: AppOptions) {
  // The apps may do what the website may; only how they carry the session differs.
  const deps: AppDeps = { ...rest, appOrigins, allowedOrigins: [...rest.allowedOrigins, ...appOrigins], now };
  const auth: AuthInstance | undefined = deps.auth
    ? createAuth(deps.stores.auth, {
      ...deps.auth,
      trustedOrigins: deps.allowedOrigins,
      appOrigins,
    })
    : undefined;
  const app = new Hono();

  // nosniff above all: a controller model image is served with the type it was uploaded as,
  // and must never be read as a script or page. The game loads from another origin (its API
  // and its pages differ in production) and sign-in may open a window, so resources stay
  // readable cross-origin and the opener stays; the referrer rule is the browsers' default.
  app.use('/v1/*', secureHeaders({
    crossOriginResourcePolicy: false,
    crossOriginOpenerPolicy: false,
    referrerPolicy: 'strict-origin-when-cross-origin',
  }));
  const allowMethods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
  const allowHeaders = ['Content-Type', 'Authorization'];
  const webCors = cors({
    origin: (origin) => (rest.allowedOrigins.includes(origin) ? origin : null),
    allowMethods, allowHeaders, credentials: true, maxAge: 86400,
  });
  // No credentials: an app sends its token itself, and no cookie of the website's.
  const appCors = cors({
    origin: appOrigins, allowMethods, allowHeaders: [...allowHeaders, PROOF_HEADER], maxAge: 86400,
  });
  const fromApp = (origin: string | undefined) => !!origin && appOrigins.includes(origin);
  app.use('/v1/*', (c, next) => (fromApp(c.req.header('origin')) ? appCors : webCors)(c, next));
  app.use('/v1/*', (c, next) => (fromApp(c.req.header('origin')) ? appRequest(c, next) : next()));

  // Public and cheap: no database read. The event types it skipped are an owner's report
  // (/v1/controllers/reports/skipped).
  app.get('/v1/health', (c) => c.json({ ok: true }));
  app.route('/v1/events', eventRoutes(deps));
  app.route('/v1/reports', reportRoutes(deps));
  app.route('/v1/bugs', bugRoutes(deps));
  app.route('/v1/controllers', controllerRoutes(deps));
  app.route('/v1/places', placeRoutes(deps));
  app.route('/v1/auth', authRoutes(deps, auth));
  app.route('/v1/profile', profileRoutes(deps, auth));
  app.route('/v1/account', accountRoutes(deps, auth));

  app.notFound((c) => apiError(c, 404, 'not_found'));
  app.onError((err, c) => {
    console.error(err); // shows in the platform's logs; the client only gets the code
    return apiError(c, 500, 'internal');
  });
  return app;
}
