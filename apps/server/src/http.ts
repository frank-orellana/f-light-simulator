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

/** A browser Origin header the API accepts writes from: an allowed game origin, or its own. */
export const isAllowedOrigin = (origin: string, reqUrl: string, allowed: readonly string[]) =>
  allowed.includes(origin) || origin === new URL(reqUrl).origin;

/**
 * Refuses a write a browser sends from another site (403 invalid_origin). A request with no
 * Origin header is no browser's cross-site write, and goes on.
 */
export const fromAllowedOrigin = (allowed: readonly string[]): MiddlewareHandler => async (c, next) => {
  const origin = c.req.header('origin');
  if (origin && !isAllowedOrigin(origin, c.req.url, allowed)) return apiError(c, 403, 'invalid_origin');
  await next();
};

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

const LOCAL_SUFFIXES = ['.localhost', '.local', '.lan', '.home.arpa', '.internal'];

/** Whether an IPv4 address (dotted) is this machine, a private network or link-local. */
function localIPv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

/**
 * Whether a request's host can only be a server on this PC or its network: loopback, private
 * and link-local addresses (a phone on the LAN through the web app's dev proxy), a bare machine
 * name, or a local-only domain. A deployed server is reached by a public name, never these,
 * so dev mode (DEV_WRITES: the dev sign-in secret, codes in the terminal) keys on it.
 */
export function isLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return false;
  if (host.includes(':')) {
    // IPv6: loopback, unique local (fc00::/7), link-local (fe80::/10), or a mapped IPv4 one.
    if (host === '::1') return true;
    const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(host);
    if (mapped) return localIPv4(mapped[1]);
    // URL.hostname serializes mapped IPv4 as two hexadecimal groups.
    const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
    if (hex) {
      const hi = parseInt(hex[1], 16), lo = parseInt(hex[2], 16);
      return localIPv4([hi >> 8, hi & 255, lo >> 8, lo & 255].join('.'));
    }
    // A shortened first group has leading zeroes, e.g. fc:: is 00fc::, outside fc00::/7.
    return /^(?:f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):/.test(host);
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return localIPv4(host);
  if (host === 'localhost' || !host.includes('.')) return true;
  return LOCAL_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

/**
 * Who may read and change what is the owner's (the controller database, bug reports, deleting a player's account): whoever has
 * the admin token, on a local dev server too (its token: scripts/devAdminToken.ts), so a device on
 * the same network cannot by reaching its address. No token set: nobody.
 */
export interface OwnerAccess {
  adminToken?: string;
}

/** Compares without stopping at the first difference, so timing does not leak the token. */
function sameToken(a: string, b: string) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export function ownerOnly(access: OwnerAccess = {}): MiddlewareHandler {
  return async (c, next) => {
    const auth = c.req.header('authorization') ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const ok = !!access.adminToken && !!token && sameToken(token, access.adminToken);
    if (!ok) return apiError(c, 403, 'forbidden');
    await next();
  };
}
