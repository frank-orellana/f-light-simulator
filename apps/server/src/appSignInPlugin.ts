// Better Auth plugin: Google and Steam for the installed apps, through the system's browser
// (docs/ACCOUNTS.md, "Through the system's browser"). The browser only proves who the player is:
// it gets no session. The app that asked swaps the single-use code it brings back for one.
import type { BetterAuthPlugin, GenericEndpointContext } from 'better-auth';
import { APIError, createAuthEndpoint, getSessionFromCtx } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { handleOAuthUserInfo, linkOAuthAccount } from 'better-auth/oauth2';
import { appReturnUrl, isAppId, isSignInToken, type AppId, type AppSignInAnswer, type AppSignInProvider } from '@f-light/core/appSignIn';
import { appSignInPage } from './appSignInPage.ts';
import { emailLocaleFromHeader } from './email.ts';
import { linkSteamAccount, resolveOrCreateSteamUser, steamSignInUrl, verifySteamAnswer, type SteamConfig } from './steamPlugin.ts';

const BROWSER_COOKIE = 'f_light_app_sign_in';
/** How long the player has at Google's or Steam's page. */
const BROWSER_TTL_MS = 10 * 60 * 1000;
/** How long the app has to swap the code. */
const CODE_TTL_MS = 2 * 60 * 1000;

/** What waits for the browser to come back from the provider. */
interface Attempt {
  provider: AppSignInProvider;
  app: AppId;
  challenge: string;
  state: string;
  /** The PKCE verifier between this server and Google. */
  verifier: string;
}

/** Who the provider says the player is. */
type Identity =
  | { provider: 'google'; id: string; name: string; email: string; emailVerified: boolean; image?: string }
  | { provider: 'steam'; id: string };

/** What waits under the code's hash for the app to come and swap it. */
interface Proven {
  challenge: string;
  identity: Identity;
}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

const randomToken = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

async function sha256(text: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
}

const codeKey = async (code: string) => `app-sign-in:code:${await sha256(code)}`;

const callbackUrl = (ctx: GenericEndpointContext, provider: AppSignInProvider) => `${ctx.context.baseURL}/app/callback/${provider}`;
const steamReturnUrl = (ctx: GenericEndpointContext, state: string) => `${callbackUrl(ctx, 'steam')}?state=${state}`;

function google(ctx: GenericEndpointContext) {
  const provider = ctx.context.socialProviders.find((p) => p.id === 'google');
  if (!provider) throw new APIError('NOT_FOUND', { message: 'provider_not_configured' });
  return provider;
}

function setBrowserCookie(ctx: GenericEndpointContext, value: string) {
  ctx.setCookie(BROWSER_COOKIE, value, {
    httpOnly: true, sameSite: 'lax', path: '/', secure: ctx.context.baseURL.startsWith('https://'),
    maxAge: value ? BROWSER_TTL_MS / 1000 : 0,
  });
}

/** Reads a stored value once; null when it is unknown, used or too old. */
async function takeStored<T>(ctx: GenericEndpointContext, identifier: string): Promise<T | null> {
  const row = await ctx.context.internalAdapter.consumeVerificationValue(identifier);
  return row && new Date(row.expiresAt).getTime() > Date.now() ? JSON.parse(row.value) as T : null;
}

/** Who the provider's answer proves the player to be; null when they cancelled there. */
async function readIdentity(ctx: GenericEndpointContext, params: URLSearchParams, state: string, attempt: Attempt, steam?: SteamConfig): Promise<Identity | null> {
  if (attempt.provider === 'steam') {
    if (params.get('openid.mode') === 'cancel') return null;
    if (!steam) throw new Error('steam is not configured');
    return { provider: 'steam', id: await verifySteamAnswer(params, steamReturnUrl(ctx, state), steam) };
  }
  if (params.get('error') === 'access_denied') return null;
  const code = params.get('code');
  if (!code) throw new Error('google sent no code');
  const provider = google(ctx);
  const tokens = await provider.validateAuthorizationCode({ code, codeVerifier: attempt.verifier, redirectURI: callbackUrl(ctx, 'google') });
  const info = tokens && await provider.getUserInfo(tokens);
  const id = (info?.data as { sub?: unknown } | undefined)?.sub;
  if (!info?.user.email || typeof id !== 'string' || !id) throw new Error('google sent no account');
  // Only who they are is kept: the game never calls Google for them, so its tokens go no further.
  const { name = '', email, emailVerified, image } = info.user;
  return { provider: 'google', id, name, email, emailVerified: emailVerified === true, ...(image ? { image } : {}) };
}

/** Adds the proven account to the signed-in player's. */
async function link(ctx: GenericEndpointContext, user: { id: string; email: string }, identity: Identity): Promise<void> {
  if (identity.provider === 'steam') return linkSteamAccount(ctx, user.id, identity.id);
  const { provider, ...userInfo } = identity;
  const result = await linkOAuthAccount(ctx, {
    link: { userId: user.id, email: user.email }, userInfo, account: { providerId: provider, accountId: identity.id }, profile: userInfo,
  });
  if (!result.linked) throw new APIError('CONFLICT', { message: result.error.code });
}

/** The proven account's player with a new session, made now if they are new (auth.ts checks their registration). */
async function signIn(ctx: GenericEndpointContext, identity: Identity, steam?: SteamConfig) {
  if (identity.provider === 'steam') {
    const user = await resolveOrCreateSteamUser(ctx, identity.id, steam ?? {});
    return { user, session: await ctx.context.internalAdapter.createSession(user.id) };
  }
  const { provider, ...userInfo } = identity;
  const result = await handleOAuthUserInfo(ctx, { userInfo, account: { providerId: provider, accountId: identity.id } });
  if (!result.data) throw new APIError('CONFLICT', { message: (result.error ?? 'failed').replaceAll(' ', '_') });
  return result.data;
}

/** `isApp`: whether an Origin is an installed app's; only those may swap a code. */
export function appSignInPlugin({ steam, isApp }: { steam?: SteamConfig; isApp: (origin: string | null | undefined) => boolean }): BetterAuthPlugin {
  return {
    id: 'app-sign-in',
    endpoints: {
      /** The system's browser starts here, sent by the app (appSignInUrl). */
      appSignInStart: createAuthEndpoint('/app/start', { method: 'GET' }, async (ctx) => {
        const params = new URL(ctx.request!.url).searchParams;
        const [provider, app, challenge, appState] = ['provider', 'app', 'challenge', 'state'].map((name) => params.get(name));
        if (!isAppId(app) || !isSignInToken(challenge) || !isSignInToken(appState)) {
          throw new APIError('BAD_REQUEST', { message: 'invalid_app_sign_in' });
        }
        if (provider !== 'google' && !(provider === 'steam' && steam)) {
          throw new APIError('NOT_FOUND', { message: 'provider_not_configured' });
        }

        const state = randomToken();
        const verifier = randomToken();
        const attempt: Attempt = { provider, app, challenge, state: appState, verifier };
        // Google's page always asks which account: whoever sent the browser here, the player chooses.
        const url = provider === 'steam'
          ? steamSignInUrl(ctx.context.baseURL, steamReturnUrl(ctx, state))
          : (await google(ctx).createAuthorizationURL({
            state, codeVerifier: verifier, redirectURI: callbackUrl(ctx, 'google'), additionalParams: { prompt: 'select_account' },
          })).toString();
        await ctx.context.internalAdapter.createVerificationValue({
          identifier: `app-sign-in:state:${state}`,
          value: JSON.stringify(attempt),
          expiresAt: new Date(Date.now() + BROWSER_TTL_MS),
        });
        setBrowserCookie(ctx, state);
        throw ctx.redirect(url);
      }),

      /** Google and Steam send the browser back here. */
      appSignInCallback: createAuthEndpoint('/app/callback/:provider', { method: 'GET' }, async (ctx) => {
        const params = new URL(ctx.request!.url).searchParams;
        const locale = emailLocaleFromHeader(ctx.request!.headers.get('accept-language'));
        const state = params.get('state');
        // Another browser's answer, or an older attempt's: nothing to tell the app.
        if (!isSignInToken(state) || ctx.getCookie(BROWSER_COOKIE) !== state) return appSignInPage(locale, null);
        setBrowserCookie(ctx, '');
        const attempt = await takeStored<Attempt>(ctx, `app-sign-in:state:${state}`);
        if (!attempt || attempt.provider !== ctx.params.provider) return appSignInPage(locale, null);

        let answer: AppSignInAnswer;
        try {
          const identity = await readIdentity(ctx, params, state, attempt, steam);
          if (identity) {
            const code = randomToken();
            await ctx.context.internalAdapter.createVerificationValue({
              identifier: await codeKey(code),
              value: JSON.stringify({ challenge: attempt.challenge, identity } satisfies Proven),
              expiresAt: new Date(Date.now() + CODE_TTL_MS),
            });
            answer = { state: attempt.state, code };
          } else {
            answer = { state: attempt.state, error: 'cancelled' };
          }
        } catch (err) {
          // The reason only: what the provider sent may hold a code or a token.
          console.error(`app sign-in with ${attempt.provider} failed: ${err instanceof Error ? err.message : 'unknown'}`);
          answer = { state: attempt.state, error: 'failed' };
        }
        return appSignInPage(locale, appReturnUrl(attempt.app, answer));
      }),

      /**
       * The app swaps the code for a session, or with `link` (the player's id) adds the account to
       * the player its own token names. The browser can't do either: it has no verifier.
       */
      appSignInSession: createAuthEndpoint('/app/session', { method: 'POST' }, async (ctx) => {
        if (!isApp(ctx.request?.headers.get('origin'))) throw new APIError('FORBIDDEN', { message: 'app_only' });
        const body = (ctx.body ?? {}) as { code?: unknown; verifier?: unknown; link?: unknown };
        if (!isSignInToken(body.code) || !isSignInToken(body.verifier)) {
          throw new APIError('BAD_REQUEST', { message: 'invalid_app_sign_in' });
        }
        const current = body.link === undefined ? null : await getSessionFromCtx(ctx);
        if (body.link !== undefined && (!current || current.user.id !== body.link)) {
          throw new APIError('UNAUTHORIZED', { message: 'unauthorized' });
        }
        const proven = await takeStored<Proven>(ctx, await codeKey(body.code));
        if (!proven || proven.challenge !== await sha256(body.verifier)) {
          throw new APIError('BAD_REQUEST', { message: 'expired_app_sign_in' });
        }
        if (current) {
          await link(ctx, current.user, proven.identity);
          return ctx.json({ user: current.user });
        }
        const { user, session } = await signIn(ctx, proven.identity, steam);
        await setSessionCookie(ctx, { session, user });
        return ctx.json({ user });
      }),
    },
  };
}
