// Cloudflare Workers entry point: with src/d1/, the only code that knows the platform.
import { createApp } from './app.ts';
import type { AuthConfig } from './auth.ts';
import { cleanUp } from './cleanUp.ts';
import { d1Stores, r2Files, r2PrivateFiles, type D1Like, type R2Like, type R2Store } from './d1/index.ts';
import { emailSender, type MailConfig } from './email.ts';
import { isLocalHost } from './http.ts';

interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

interface Env extends MailConfig {
  DB: D1Like;
  /** The files of the place search (stores/places.ts); without it the search answers 503. */
  PLACES?: R2Like;
  /** The bug reports' files, private; without it no report is taken (503). */
  BUGS?: R2Store;
  ALLOWED_ORIGINS: string; // comma-separated
  /** The installed apps' origins, comma-separated; they sign in with a token (app.ts, appOrigins). */
  APP_ORIGINS?: string;
  RATE_LIMITER: RateLimiter;
  AUTH_RATE_LIMITER?: RateLimiter;
  SEARCH_RATE_LIMITER?: RateLimiter;
  BUG_RATE_LIMITER?: RateLimiter;
  /**
   * "1" on a local dev server (scripts/dev.ts): auth runs without AUTH_SECRET and mails its codes
   * to the terminal. The owner's calls still need ADMIN_TOKEN, which dev.ts sets too. Honoured only for requests to a local host (isLocalHost),
   * so a deployed Worker with it set by mistake stays closed.
   */
  DEV_WRITES?: string;
  /** Who may edit the controller database and read bug reports: a secret (wrangler secret put ADMIN_TOKEN), in dev a new one per start. */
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

function authConfigFor(env: Env, dev: boolean): AuthConfig | undefined {
  const secret = env.AUTH_SECRET || (dev ? DEV_AUTH_SECRET : undefined);
  if (!secret) return undefined;
  return {
    secret,
    baseURL: env.AUTH_BASE_URL || undefined,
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

const storesOf = (env: Env) => d1Stores(env.DB, env.PLACES && r2Files(env.PLACES), env.BUGS && r2PrivateFiles(env.BUGS));

type App = ReturnType<typeof createApp>;
/** The app per env, one built for dev requests and one for the rest. */
let cached: { env: Env; apps: { dev?: App; live?: App } } | undefined;
function appFor(env: Env, dev: boolean) {
  if (cached?.env !== env) cached = { env, apps: {} };
  const key = dev ? 'dev' : 'live';
  return cached.apps[key] ??= buildApp(env, dev);
}

const listOf = (origins = '') => origins.split(',').map((s) => s.trim()).filter(Boolean);

function buildApp(env: Env, dev: boolean): App {
  return createApp({
    stores: storesOf(env),
    allowedOrigins: listOf(env.ALLOWED_ORIGINS),
    appOrigins: listOf(env.APP_ORIGINS),
    ownerAccess: { adminToken: env.ADMIN_TOKEN || undefined },
    auth: authConfigFor(env, dev),
    // Per-IP limit (see "ratelimits" in wrangler.jsonc). The IP is only the limiter's
    // in-memory key: it is never stored or logged.
    allowRequest: ipLimiter(env.RATE_LIMITER),
    allowAuthRequest: ipLimiter(env.AUTH_RATE_LIMITER ?? env.RATE_LIMITER),
    allowSearch: ipLimiter(env.SEARCH_RATE_LIMITER ?? env.RATE_LIMITER),
    allowBugs: ipLimiter(env.BUG_RATE_LIMITER ?? env.RATE_LIMITER),
  });
}

export default {
  fetch: (request: Request, env: Env) => appFor(env, devMode(env, request)).fetch(request),
  // Daily cron (see wrangler.jsonc).
  async scheduled(_event: unknown, env: Env) { await cleanUp(storesOf(env), Date.now()); },
};
