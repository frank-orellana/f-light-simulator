// Cloudflare Workers entry point: with src/d1/, the only code that knows the platform.
import { createApp } from './app.ts';
import { d1Stores, type D1Like } from './d1/index.ts';

interface Env {
  DB: D1Like;
  ALLOWED_ORIGINS: string; // comma-separated
  RATE_LIMITER: { limit(options: { key: string }): Promise<{ success: boolean }> };
  /** "1" on a local dev server (scripts/dev.ts): anyone may edit the controller database. */
  DEV_WRITES?: string;
  /** A secret (wrangler secret put ADMIN_TOKEN): who may edit it on a deployed server. */
  ADMIN_TOKEN?: string;
}

/** Raw events are kept this long; aggregate before then if needed. */
const RETENTION_MS = 180 * 24 * 60 * 60 * 1000;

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
        // Per-IP limit (see "ratelimits" in wrangler.jsonc). The IP is only the limiter's
        // in-memory key: it is never stored or logged.
        allowRequest: async (req) => (await env.RATE_LIMITER.limit({
          key: req.headers.get('cf-connecting-ip') ?? 'unknown',
        })).success,
      }),
    };
  }
  return cached.app;
}

export default {
  fetch: (request: Request, env: Env) => appFor(env).fetch(request),
  // Daily cron (see wrangler.jsonc): delete expired events.
  async scheduled(_event: unknown, env: Env) {
    await d1Stores(env.DB).events.deleteOlderThan(Date.now() - RETENTION_MS);
  },
};
