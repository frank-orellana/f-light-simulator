// Cloudflare Workers entry point: with src/d1/, the only code that knows the platform.
import { createApp } from './app.ts';
import type { AuthConfig } from './auth.ts';
import { d1Stores, r2Files, type D1Like, type R2Like } from './d1/index.ts';
import { emailSender, type MailConfig } from './email.ts';
import { isLocalHost } from './http.ts';

interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

interface Env extends MailConfig {
  DB: D1Like;
  /** The files of the place search (stores/places.ts); without it the search answers 503. */
  PLACES?: R2Like;
  ALLOWED_ORIGINS: string; // comma-separated
  RATE_LIMITER: RateLimiter;
  AUTH_RATE_LIMITER?: RateLimiter;
  SEARCH_RATE_LIMITER?: RateLimiter;
  /**
   * "1" on a local dev server (scripts/dev.ts): anyone may edit the controller database, and
   * auth runs without AUTH_SECRET. Honoured only for requests to a local host (isLocalHost),
   * so a deployed Worker with it set by mistake stays closed.
   */
  DEV_WRITES?: string;
  /** A secret (wrangler secret put ADMIN_TOKEN): who may edit it on a deployed server. */
  ADMIN_TOKEN?: string;
  /** Better Auth signing secret (>= 32 chars). Set via `wrangler secret put AUTH_SECRET`. */
  AUTH_SECRET?: string;
  /** Public base URL of the API (origin, e.g. https://api.example.com). */
  AUTH_BASE_URL?: string;
  /** Google OAuth client id & secret (optional; enables Google sign-in when both are set). */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Steam Web API key (Worker secret) and App ID (for persona/avatar and Steamworks tickets). */
  STEAM_WEB_API_KEY?: string;
  STEAM_APP_ID?: string;
}

/** Local-dev-only fallback secret so `pnpm dev` runs auth without needing .dev.vars first. */
const DEV_AUTH_SECRET = 'f-light-local-dev-auth-secret-do-not-use-in-prod';

/** Raw events are kept this long; aggregate before then if needed. */
const RETENTION_MS = 180 * 24 * 60 * 60 * 1000;

function authConfigFor(env: Env, allowedOrigins: string[], dev: boolean): AuthConfig | undefined {
  const secret = env.AUTH_SECRET || (dev ? DEV_AUTH_SECRET : undefined);
  if (!secret) return undefined;
  return {
    secret,
    baseURL: env.AUTH_BASE_URL || undefined,
    trustedOrigins: allowedOrigins,
    google: env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET }
      : undefined,
    steam: {
      webApiKey: env.STEAM_WEB_API_KEY || undefined,
      appId: env.STEAM_APP_ID || undefined,
    },
    // Local dev uses the terminal unless a live sender is explicitly configured.
    sendEmail: emailSender(env, dev),
  };
}

const ipLimiter = (limiter: RateLimiter) => async (req: Request) =>
  (await limiter.limit({ key: req.headers.get('cf-connecting-ip') ?? 'unknown' })).success;

/** Dev mode for this request: DEV_WRITES set, and the request made to this PC or its network. */
function devMode(env: Env, request: Request): boolean {
  if (env.DEV_WRITES !== '1') return false;
  if (isLocalHost(new URL(request.url).hostname)) return true;
  if (!warned) {
    warned = true;
    console.error('DEV_WRITES is set, but this request is not to a local host: dev mode is off. Never set DEV_WRITES on a deployed Worker.');
  }
  return false;
}
let warned = false;

type App = ReturnType<typeof createApp>;
/** The app per env, one built for dev requests and one for the rest. */
let cached: { env: Env; apps: { dev?: App; live?: App } } | undefined;
function appFor(env: Env, dev: boolean) {
  if (cached?.env !== env) cached = { env, apps: {} };
  const key = dev ? 'dev' : 'live';
  return cached.apps[key] ??= buildApp(env, dev);
}

function buildApp(env: Env, dev: boolean): App {
  const allowedOrigins = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
  return createApp({
    stores: d1Stores(env.DB, env.PLACES && r2Files(env.PLACES)),
    allowedOrigins,
    controllerAccess: { devWrites: dev, adminToken: env.ADMIN_TOKEN || undefined },
    auth: authConfigFor(env, allowedOrigins, dev),
    // Per-IP limit (see "ratelimits" in wrangler.jsonc). The IP is only the limiter's
    // in-memory key: it is never stored or logged.
    allowRequest: ipLimiter(env.RATE_LIMITER),
    allowAuthRequest: ipLimiter(env.AUTH_RATE_LIMITER ?? env.RATE_LIMITER),
    allowSearch: ipLimiter(env.SEARCH_RATE_LIMITER ?? env.RATE_LIMITER),
  });
}

export default {
  fetch: (request: Request, env: Env) => appFor(env, devMode(env, request)).fetch(request),
  // Daily cron (see wrangler.jsonc): purge due deletions, prune expired auth rows, and drop old events.
  async scheduled(_event: unknown, env: Env) {
    const stores = d1Stores(env.DB);
    const now = Date.now();
    await Promise.all([
      stores.auth.purgeDue(now),
      stores.auth.pruneExpired(now),
      stores.events.deleteOlderThan(now - RETENTION_MS),
    ]);
  },
};
