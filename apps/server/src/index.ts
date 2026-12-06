// Cloudflare Workers entry point: the only file besides d1EventStore.ts that knows the platform.
import { createApp } from './app.ts';
import { d1EventStore, type D1Like } from './d1EventStore.ts';

interface Env {
  DB: D1Like;
  ALLOWED_ORIGINS: string; // comma-separated
  RATE_LIMITER: { limit(options: { key: string }): Promise<{ success: boolean }> };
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
        store: d1EventStore(env.DB),
        allowedOrigins,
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
    await d1EventStore(env.DB).deleteOlderThan(Date.now() - RETENTION_MS);
  },
};
