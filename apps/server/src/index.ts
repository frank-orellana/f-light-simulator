// Cloudflare Workers entry point: with src/d1/, the only code that knows the platform.
import { createApp } from './app.ts';
import type { AuthConfig } from './auth.ts';
import { d1Stores, type D1Like } from './d1/index.ts';
import { consoleEmailSender } from './email.ts';

interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

interface Env {
  DB: D1Like;
  ALLOWED_ORIGINS: string; // comma-separated
  RATE_LIMITER: RateLimiter;
  AUTH_RATE_LIMITER?: RateLimiter;
  /** "1" on a local dev server (scripts/dev.ts): anyone may edit the controller database. */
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

function authConfigFor(env: Env, allowedOrigins: string[]): AuthConfig | undefined {
  const secret = env.AUTH_SECRET || (env.DEV_WRITES === '1' ? DEV_AUTH_SECRET : undefined);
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
    // In local dev, log OTP codes to the Worker terminal; production plugs in the chosen email service.
    sendEmail: env.DEV_WRITES === '1' ? consoleEmailSender : undefined,
  };
}

const ipLimiter = (limiter: RateLimiter) => async (req: Request) =>
  (await limiter.limit({ key: req.headers.get('cf-connecting-ip') ?? 'unknown' })).success;

let cached: { env: Env; app: ReturnType<typeof createApp> } | undefined;
function appFor(env: Env) {
  if (cached?.env !== env) {
    const allowedOrigins = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
    cached = {
      env,
      app: createApp({
        stores: d1Stores(env.DB),
        allowedOrigins,
        controllerAccess: { devWrites: env.DEV_WRITES === '1', adminToken: env.ADMIN_TOKEN || undefined },
        auth: authConfigFor(env, allowedOrigins),
        // Per-IP limit (see "ratelimits" in wrangler.jsonc). The IP is only the limiter's
        // in-memory key: it is never stored or logged.
        allowRequest: ipLimiter(env.RATE_LIMITER),
        allowAuthRequest: ipLimiter(env.AUTH_RATE_LIMITER ?? env.RATE_LIMITER),
      }),
    };
  }
  return cached.app;
}

export default {
  fetch: (request: Request, env: Env) => appFor(env).fetch(request),
  // Daily cron (see wrangler.jsonc): delete expired events.
  async scheduled(_event: unknown, env: Env) {
    const stores = d1Stores(env.DB);
    const now = Date.now();
    await Promise.all([stores.auth.purgeDue(now), stores.events.deleteOlderThan(now - RETENTION_MS)]);
  },
};
