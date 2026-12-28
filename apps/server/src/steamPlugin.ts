// Better Auth plugin for Steam authentication:
// - Web: OpenID 2.0 redirect + check_authentication verification + GetPlayerSummaries profile.
// - Steam desktop build (Electron): Steamworks AuthenticateUserTicket verification.
// Steam provides no email address, so new Steam-only users receive an RFC 2606 non-routable
// placeholder (`steam-<steamId>@steam.invalid`, emailVerified: false) and Steam can only be
// linked to an existing account explicitly while signed in.
import type { BetterAuthPlugin, GenericEndpointContext } from 'better-auth';
import { APIError, createAuthEndpoint, getSessionFromCtx } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { STEAM_TICKET_IDENTITY } from '@f-light/core/gameAccount';

export const STEAM_PROVIDER_ID = 'steam';
export const STEAM_OPENID_URL = 'https://steamcommunity.com/openid/login';
export const STEAM_API_URL = 'https://api.steampowered.com';

const STATE_COOKIE = 'f_light_steam_state';
const STATE_TTL_MS = 10 * 60 * 1000;
const STEAM_FETCH_TIMEOUT_MS = 10_000;
const STEAM_ID_RE = /^https?:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/;
const STEAM_ID_RAW_RE = /^\d{17}$/;
const TICKET_HEX_RE = /^[0-9a-fA-F]{16,4096}$/;
/**
 * Fields Steam must have signed. check_authentication only checks the fields listed in
 * openid.signed, so an answer that leaves claimed_id out could name any Steam account.
 */
const REQUIRED_SIGNED = ['op_endpoint', 'claimed_id', 'identity', 'return_to', 'response_nonce', 'assoc_handle'];

/**
 * The OpenID answer's fields, each once: a repeated field could show us one value and Steam
 * another (we read the first, the check would send the last). Null when a field repeats.
 */
export function openIdFields(params: URLSearchParams): Map<string, string> | null {
  const fields = new Map<string, string>();
  let repeated = false;
  params.forEach((v, k) => {
    if (!k.startsWith('openid.')) return;
    if (fields.has(k)) repeated = true;
    fields.set(k, v);
  });
  return repeated ? null : fields;
}

/** Whether openid.signed covers every field we rely on. */
export function signsRequiredFields(signed: string | undefined): boolean {
  const list = new Set((signed ?? '').split(','));
  return REQUIRED_SIGNED.every((f) => list.has(f));
}

export interface SteamConfig {
  /** Steam Web API key (Worker secret STEAM_WEB_API_KEY). Optional for OpenID; required for persona/avatar and tickets. */
  webApiKey?: string;
  /** Steamworks App ID (required for AuthenticateUserTicket). */
  appId?: string;
  /** Injectable fetch for tests; defaults to globalThis.fetch. */
  fetch?: typeof fetch;
}

interface SteamProfile {
  name: string;
  image: string | null;
}

function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Accepts only same-origin relative paths or URLs on a trusted origin (prevents open redirects). */
function safeCallbackUrl(raw: string | null, ctx: GenericEndpointContext): string {
  if (!raw) return '/';
  // Browsers drop tabs and newlines inside a URL, so "/\t/evil.example" would turn into
  // "//evil.example" (another site). No control characters at all, then.
  if (/[\u0000-\u001f\u007f]/.test(raw)) throw new APIError('BAD_REQUEST', { message: 'invalid_callback_url' });
  if (/^\/(?![/\\])/.test(raw)) return raw;
  try {
    const parsed = new URL(raw);
    const baseOrigin = new URL(ctx.context.baseURL).origin;
    const trusted = Array.isArray(ctx.context.trustedOrigins) ? ctx.context.trustedOrigins : [];
    if (parsed.origin === baseOrigin || trusted.includes(parsed.origin)) return parsed.toString();
  } catch {
    // invalid URL -> fall through to error
  }
  throw new APIError('BAD_REQUEST', { message: 'invalid_callback_url' });
}

async function fetchSteamProfile(steamId: string, config: SteamConfig): Promise<SteamProfile> {
  const fallback: SteamProfile = { name: `Pilot ${steamId.slice(-6)}`, image: null };
  if (!config.webApiKey) return fallback;
  const doFetch = config.fetch ?? fetch;
  try {
    const url = new URL('/ISteamUser/GetPlayerSummaries/v2/', STEAM_API_URL);
    url.searchParams.set('key', config.webApiKey);
    url.searchParams.set('steamids', steamId);
    const res = await doFetch(url.toString(), { signal: AbortSignal.timeout(STEAM_FETCH_TIMEOUT_MS) });
    if (!res.ok) return fallback;
    const json = await res.json() as {
      response?: { players?: { personaname?: string; avatarfull?: string; avatarmedium?: string; avatar?: string }[] };
    };
    const player = json.response?.players?.[0];
    const name = player?.personaname?.trim();
    const image = player?.avatarfull || player?.avatarmedium || player?.avatar || null;
    return { name: name ? name.slice(0, 64) : fallback.name, image };
  } catch {
    return fallback;
  }
}

export async function resolveOrCreateSteamUser(
  ctx: GenericEndpointContext,
  steamId: string,
  config: SteamConfig,
) {
  const existing = await ctx.context.internalAdapter.findAccountByKey({
    providerId: STEAM_PROVIDER_ID,
    accountId: steamId,
  });
  if (existing) {
    const user = await ctx.context.internalAdapter.findUserById(existing.userId);
    if (!user) throw new APIError('INTERNAL_SERVER_ERROR', { message: 'steam_user_missing' });
    return user;
  }

  const profile = await fetchSteamProfile(steamId, config);
  const created = await ctx.context.internalAdapter.createOAuthUser(
    {
      name: profile.name,
      email: `steam-${steamId}@steam.invalid`,
      emailVerified: false,
      image: profile.image,
    },
    {
      providerId: STEAM_PROVIDER_ID,
      accountId: steamId,
    },
  );
  return created.user;
}

/** Steam's sign-in page, which answers at `returnTo`. */
export function steamSignInUrl(baseURL: string, returnTo: string): string {
  const url = new URL(STEAM_OPENID_URL);
  url.searchParams.set('openid.ns', 'http://specs.openid.net/auth/2.0');
  url.searchParams.set('openid.mode', 'checkid_setup');
  url.searchParams.set('openid.return_to', returnTo);
  url.searchParams.set('openid.realm', new URL(baseURL).origin);
  url.searchParams.set('openid.identity', 'http://specs.openid.net/auth/2.0/identifier_select');
  url.searchParams.set('openid.claimed_id', 'http://specs.openid.net/auth/2.0/identifier_select');
  return url.toString();
}

/** The Steam ID that an answer from Steam's sign-in page proves, or throws. */
export async function verifySteamAnswer(params: URLSearchParams, expectedReturnTo: string, config: SteamConfig): Promise<string> {
  // Validate OpenID 2.0 response fields before calling Steam's check_authentication endpoint.
  const fields = openIdFields(params);
  if (!fields) throw new APIError('BAD_REQUEST', { message: 'invalid_steam_openid' });
  const claimedId = fields.get('openid.claimed_id') ?? '';
  const idMatch = STEAM_ID_RE.exec(claimedId);
  if (
    fields.get('openid.mode') !== 'id_res'
    || fields.get('openid.op_endpoint') !== STEAM_OPENID_URL
    || !idMatch
    || fields.get('openid.identity') !== claimedId
    || fields.get('openid.return_to') !== expectedReturnTo
    || !signsRequiredFields(fields.get('openid.signed'))
  ) {
    throw new APIError('BAD_REQUEST', { message: 'invalid_steam_openid' });
  }

  // Verify signature directly with Steam (OpenID 2.0 check_authentication), with exactly
  // the fields checked above.
  const verifyParams = new URLSearchParams([...fields]);
  verifyParams.set('openid.mode', 'check_authentication');

  let verifyRes: Response;
  let verifyBody = '';
  try {
    verifyRes = await (config.fetch ?? fetch)(STEAM_OPENID_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: verifyParams.toString(),
      signal: AbortSignal.timeout(STEAM_FETCH_TIMEOUT_MS),
    });
    if (verifyRes.ok) verifyBody = await verifyRes.text();
  } catch {
    throw new APIError('SERVICE_UNAVAILABLE', { message: 'steam_unavailable' });
  }
  if (!verifyRes.ok || !/^is_valid:true$/m.test(verifyBody)) {
    throw new APIError('UNAUTHORIZED', { message: 'steam_verification_failed' });
  }
  return idMatch[1];
}

/** Adds a Steam account to a signed-in player's, unless it is another player's. */
export async function linkSteamAccount(ctx: GenericEndpointContext, userId: string, steamId: string): Promise<void> {
  const account = { providerId: STEAM_PROVIDER_ID, accountId: steamId };
  const existing = await ctx.context.internalAdapter.findAccountByKey(account);
  if (existing && existing.userId !== userId) throw new APIError('CONFLICT', { message: 'steam_already_linked' });
  if (!existing) await ctx.context.internalAdapter.linkAccount({ userId, ...account });
}

export function steamPlugin(config: SteamConfig): BetterAuthPlugin {
  const doFetch = config.fetch ?? fetch;

  return {
    id: 'steam',
    endpoints: {
      steamStart: createAuthEndpoint('/steam/start', { method: 'GET' }, async (ctx) => {
        const reqUrl = new URL(ctx.request?.url ?? ctx.context.baseURL);
        const callbackURL = safeCallbackUrl(reqUrl.searchParams.get('callbackURL'), ctx);
        const wantsLink = reqUrl.searchParams.get('link') === '1';

        let linkUserId: string | null = null;
        if (wantsLink) {
          const current = await getSessionFromCtx(ctx);
          if (!current) throw new APIError('UNAUTHORIZED', { message: 'unauthorized' });
          linkUserId = current.user.id;
        }

        const state = randomHex(24);
        await ctx.context.internalAdapter.createVerificationValue({
          identifier: `steam:state:${state}`,
          value: JSON.stringify({ callbackURL, linkUserId }),
          expiresAt: new Date(Date.now() + STATE_TTL_MS),
        });

        ctx.setCookie(STATE_COOKIE, state, {
          httpOnly: true,
          sameSite: 'lax',
          path: '/',
          maxAge: Math.floor(STATE_TTL_MS / 1000),
          secure: ctx.context.baseURL.startsWith('https://'),
        });

        const returnTo = `${ctx.context.baseURL}/steam/callback?state=${encodeURIComponent(state)}`;
        throw ctx.redirect(steamSignInUrl(ctx.context.baseURL, returnTo));
      }),

      steamCallback: createAuthEndpoint('/steam/callback', { method: 'GET' }, async (ctx) => {
        const reqUrl = new URL(ctx.request?.url ?? ctx.context.baseURL);
        const state = reqUrl.searchParams.get('state');
        const cookieState = ctx.getCookie(STATE_COOKIE);
        ctx.setCookie(STATE_COOKIE, '', {
          httpOnly: true,
          sameSite: 'lax',
          path: '/',
          maxAge: 0,
          secure: ctx.context.baseURL.startsWith('https://'),
        });

        if (!state || !cookieState || state !== cookieState) {
          throw new APIError('BAD_REQUEST', { message: 'invalid_steam_state' });
        }

        const verification = await ctx.context.internalAdapter.consumeVerificationValue(`steam:state:${state}`);
        if (!verification || verification.expiresAt.getTime() < Date.now()) {
          throw new APIError('BAD_REQUEST', { message: 'expired_steam_state' });
        }
        const stored = JSON.parse(verification.value) as { callbackURL: string; linkUserId: string | null };

        const returnTo = `${ctx.context.baseURL}/steam/callback?state=${encodeURIComponent(state)}`;
        const steamId = await verifySteamAnswer(reqUrl.searchParams, returnTo, config);

        if (stored.linkUserId) {
          const current = await getSessionFromCtx(ctx);
          if (!current || current.user.id !== stored.linkUserId) {
            throw new APIError('UNAUTHORIZED', { message: 'unauthorized' });
          }
          await linkSteamAccount(ctx, stored.linkUserId, steamId);
          throw ctx.redirect(stored.callbackURL);
        }

        const user = await resolveOrCreateSteamUser(ctx, steamId, config).catch((err: unknown) => {
          if (!(err instanceof APIError) || err.body?.code !== 'ELIGIBILITY_REQUIRED') throw err;
          const retry = new URL(stored.callbackURL, ctx.context.baseURL);
          retry.searchParams.set('authReturn', 'steam');
          retry.searchParams.set('error', 'eligibility_required');
          throw ctx.redirect(retry.href);
        });
        const session = await ctx.context.internalAdapter.createSession(user.id);
        await setSessionCookie(ctx, { session, user });
        throw ctx.redirect(stored.callbackURL);
      }),

      steamTicket: createAuthEndpoint('/steam/ticket', { method: 'POST' }, async (ctx) => {
        if (!config.webApiKey || !config.appId) {
          throw new APIError('SERVICE_UNAVAILABLE', { message: 'steam_ticket_not_configured' });
        }
        const body = (ctx.body ?? {}) as { ticket?: unknown; identity?: unknown };
        if (typeof body.ticket !== 'string' || !TICKET_HEX_RE.test(body.ticket)) {
          throw new APIError('BAD_REQUEST', { message: 'invalid_steam_ticket' });
        }
        // The ticket must be made for this service: Steam checks it against our identity, never one
        // the caller names (STEAM_TICKET_IDENTITY; Valve's advice).
        if (body.identity !== STEAM_TICKET_IDENTITY) {
          throw new APIError('BAD_REQUEST', { message: 'invalid_steam_identity' });
        }

        const url = new URL('/ISteamUserAuth/AuthenticateUserTicket/v1/', STEAM_API_URL);
        url.searchParams.set('key', config.webApiKey);
        url.searchParams.set('appid', config.appId);
        url.searchParams.set('ticket', body.ticket);
        url.searchParams.set('identity', STEAM_TICKET_IDENTITY);

        let res: Response;
        let json: {
          response?: {
            params?: {
              result?: string;
              steamid?: string;
              vacbanned?: boolean;
              publisherbanned?: boolean;
            };
          };
        };
        try {
          res = await doFetch(url.toString(), { signal: AbortSignal.timeout(STEAM_FETCH_TIMEOUT_MS) });
          if (!res.ok) throw new APIError('UNAUTHORIZED', { message: 'steam_ticket_rejected' });
          json = await res.json() as typeof json;
        } catch (err) {
          if (err instanceof APIError) throw err;
          throw new APIError('SERVICE_UNAVAILABLE', { message: 'steam_unavailable' });
        }
        const params = json.response?.params;
        if (
          params?.result !== 'OK'
          || params.vacbanned
          || params.publisherbanned
          || !params.steamid
          || !STEAM_ID_RAW_RE.test(params.steamid)
        ) {
          throw new APIError('UNAUTHORIZED', { message: 'steam_ticket_rejected' });
        }

        const user = await resolveOrCreateSteamUser(ctx, params.steamid, config);
        const session = await ctx.context.internalAdapter.createSession(user.id);
        await setSessionCookie(ctx, { session, user });
        return ctx.json({ user, session });
      }),
    },
  };
}
