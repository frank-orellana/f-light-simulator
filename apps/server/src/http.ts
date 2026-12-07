// Helpers shared by every route module, so all endpoints answer the same way.
import type { Context, MiddlewareHandler } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

/**
 * Errors are JSON with a stable, machine-readable code: `{ "error": "rate_limited" }`.
 * Clients branch on the code, never on the wording, so messages can change freely.
 */
export const apiError = (c: Context, status: ContentfulStatusCode, code: string) =>
  c.json({ error: code }, status);

/** Checks the platform's request limit (e.g. per IP) before the body is read. */
export type AllowRequest = (req: Request) => Promise<boolean>;

/** Middleware for routes that should be rate limited; does nothing without a limiter. */
export function rateLimit(allowRequest?: AllowRequest): MiddlewareHandler {
  return async (c, next) => {
    if (allowRequest && !(await allowRequest(c.req.raw))) return apiError(c, 429, 'rate_limited');
    await next();
  };
}

/**
 * The body parsed as JSON, or undefined when it isn't JSON. Reads the text whatever the
 * content type says: navigator.sendBeacon posts text/plain to avoid a CORS preflight.
 */
export async function readJson(c: Context): Promise<unknown> {
  try {
    return JSON.parse(await c.req.text());
  } catch {
    return undefined;
  }
}
