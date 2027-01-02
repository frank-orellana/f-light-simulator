// Better Auth instance builder, runtime-independent (Workers + D1 or Node + memory/Postgres).
// Uses better-auth/minimal so Kysely is omitted from the bundle; storage comes from AuthStore.
import { defaultDisplayName, isEmailLike, validateDisplayName } from '@f-light/core/account';
import { GAME_SHORT } from '@f-light/core/gameName';
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { betterAuth } from 'better-auth/minimal';
import { bearer } from 'better-auth/plugins/bearer';
import { emailOTP } from 'better-auth/plugins/email-otp';
import { appSignInPlugin } from './appSignInPlugin.ts';
import { buildOtpEmail, emailLocaleFromHeader, type EmailSender } from './email.ts';
import { steamPlugin, type SteamConfig } from './steamPlugin.ts';
import type { AuthStore } from './stores/auth.ts';

export const AUTH_BASE_PATH = '/v1/auth';

export interface AuthConfig {
  /** Signing secret (>= 32 chars). Required to enable auth routes. */
  secret: string;
  /** Public base URL of the API (origin, e.g. https://api.example.com). Optional: inferred from request when omitted. */
  baseURL?: string;
  /** Allowed browser origins for CSRF/origin checks (matches CORS allowedOrigins). */
  trustedOrigins?: string[];
  /** Origins of the installed apps, the only ones given a session token to keep (AppDeps.appOrigins). */
  appOrigins?: readonly string[];
  /** Google OAuth credentials (optional; enables provider "google" when both are set). */
  google?: { clientId: string; clientSecret: string };
  /** Steam OpenID 2.0 + Steamworks session ticket config (optional; enables /v1/auth/steam/*). */
  steam?: SteamConfig;
  /**
   * Optional email+password sign-in (enabled by default). Nobody registers with one: players
   * sign in with a one-time code first and may then set a password.
   */
  emailPassword?: boolean;
  /** Transactional email sender for 6-digit OTP sign-in and password-reset codes. */
  sendEmail?: EmailSender;
  /** The server's clock (AppDeps.now), for the limit of codes. */
  now?: () => number;
  /** Keeps the platform running for work that goes on after the answer (a Worker's waitUntil). */
  background?: (task: Promise<unknown>) => void;
}

/** How long an emailed code counts, in seconds. */
const CODE_SECONDS = 10 * 60;

/** The requests that mail a code. One more exists, /email-otp/request-email-change, which is off (emailOTP's changeEmail) and names the address `newEmail`. */
const CODE_REQUESTS = ['/email-otp/send-verification-otp', '/email-otp/request-password-reset', '/forget-password/email-otp'];

/** The address as the limit of codes keeps it: nobody can find it, or try addresses against it, without the server's secret. */
async function addressHash(email: string, secret: string): Promise<string> {
  const bytes = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', bytes.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const hash = await crypto.subtle.sign('HMAC', key, bytes.encode(`code-request:${email.toLowerCase()}`));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Limits the codes mailed to one address (CODE_LIMITS). It counts before Better Auth looks for an account, so the answer
 * tells nothing about one, and before a new code replaces the last, which goes on working.
 */
const codeLimit = (store: AuthStore, secret: string, now: () => number) => ({
  id: 'code-limit',
  hooks: {
    before: [{
      matcher: (ctx) => CODE_REQUESTS.includes(ctx.path ?? ''),
      handler: createAuthMiddleware(async (ctx) => {
        const email = (ctx.body as { email?: unknown } | undefined)?.email;
        if (typeof email !== 'string') return; // Better Auth refuses it
        if (await store.countCodeRequest(await addressHash(email, secret), now())) return;
        throw new APIError('TOO_MANY_REQUESTS', { code: 'TOO_MANY_CODES', message: 'Too many codes for this address' });
      }),
    }],
  },
}) satisfies BetterAuthPlugin;

/**
 * Better Auth drops the code it made for an address with no account (a password reset, say), so
 * the sixth wrong try there would answer unlike one for a real account. A code that no guess
 * matches takes its place, to count the tries. Sign-in codes are never dropped.
 */
const unmatchedCodes = {
  id: 'unmatched-codes',
  hooks: {
    after: [{
      matcher: (ctx) => CODE_REQUESTS.includes(ctx.path ?? ''),
      handler: createAuthMiddleware(async (ctx) => {
        const body = ctx.body as { email?: unknown; type?: string } | undefined;
        if (typeof body?.email !== 'string') return; // refused
        const type = body.type ?? 'forget-password';
        if (ctx.context.returned instanceof APIError || type === 'sign-in') return;
        const email = body.email.toLowerCase();
        if (await ctx.context.internalAdapter.findUserByEmail(email)) return;
        await ctx.context.internalAdapter.createVerificationValue({
          identifier: `${type}-otp-${email}`, value: '-:0', expiresAt: new Date(Date.now() + CODE_SECONDS * 1000),
        });
      }),
    }],
  },
} satisfies BetterAuthPlugin;

/**
 * Better Auth's bearer plugin, whose `set-auth-token` answer (and its CORS exposure) goes only to
 * the installed apps. The plugin alone hands the token to every caller, so the website's scripts
 * could read what its HTTP-only cookie keeps from them. No Origin, or any other: no token.
 */
function appBearer(isApp: (origin: string | null | undefined) => boolean) {
  const plugin = bearer({ requireSignature: true });
  const after = plugin.hooks.after.map((hook) => ({
    ...hook,
    matcher: (context: { request?: Request }) => isApp(context.request?.headers.get('origin')),
  }));
  return { ...plugin, hooks: { ...plugin.hooks, after } };
}

export function createAuth(store: AuthStore, config: AuthConfig) {
  const isApp = (origin: string | null | undefined) => !!origin && !!config.appOrigins?.includes(origin);
  const plugins = [
    emailOTP({
      otpLength: 6,
      expiresIn: CODE_SECONDS,
      allowedAttempts: 5,
      storeOTP: 'hashed',
      async sendVerificationOTP({ email, otp, type }, ctx) {
        if (!config.sendEmail) {
          throw new APIError('SERVICE_UNAVAILABLE', { message: 'email_delivery_not_configured' });
        }
        const acceptLanguage = ctx?.request?.headers.get('accept-language') ?? ctx?.headers?.get('accept-language');
        const locale = emailLocaleFromHeader(acceptLanguage);
        // Not awaited: a reset mails only an account, and an answer that waited for the mail would tell that.
        const sending = config.sendEmail(buildOtpEmail(email, otp, type, locale))
          .catch((err: unknown) => console.error('code email failed', err));
        config.background?.(sending);
      },
    }),
    codeLimit(store, config.secret, config.now ?? Date.now),
    unmatchedCodes,
    ...(config.steam ? [steamPlugin(config.steam)] : []),
    appSignInPlugin({ steam: config.steam, isApp }),
    appBearer(isApp),
  ];

  return betterAuth({
    // Public names go through the moderated identity endpoint. An account starts with an emailed code, Google or
    // Steam: registering with a password alone would tell whether an address has an account, and take one that is not yours.
    disabledPaths: ['/update-user', '/delete-user', '/delete-user/callback', '/sign-up/email'],
    appName: GAME_SHORT,
    basePath: AUTH_BASE_PATH,
    ...(config.baseURL ? { baseURL: config.baseURL } : {}),
    secret: config.secret,
    trustedOrigins: config.trustedOrigins ?? [],
    database: store.adapter,
    telemetry: { enabled: false },
    emailAndPassword: { enabled: config.emailPassword !== false },
    plugins,
    ...(config.google ? {
      socialProviders: {
        google: {
          clientId: config.google.clientId,
          clientSecret: config.google.clientSecret,
          // Google's name is often the real one, so a new player chooses a public name instead.
          mapProfileToUser: () => ({ name: defaultDisplayName() }),
        },
      },
    } : {}),
    user: {
      additionalFields: {
        // Optional unique lowercase @handle; edited only via PATCH /v1/account/identity.
        handle: { type: 'string', required: false, input: false },
      },

    },
    account: {
      accountLinking: {
        enabled: true,
        disableImplicitLinking: true,
        updateUserInfoOnLink: false,
        // Players may never unlink their last remaining sign-in method.
        allowUnlinkingAll: false,
      },
    },
    advanced: {
      // Privacy rule: never store IP addresses. Rate limiting runs externally via allowAuthRequest.
      ipAddress: { disableIpTracking: true },
      // Joined rows come from the adapter in one query per joined model (d1/authStore.ts,
      // attachJoins), not Better Auth's fallback, which asks once per row.
      database: { joins: true },
    },
    databaseHooks: {
      // Google's tokens only prove a sign-in: nothing needs them afterwards, so none is stored.
      account: {
        create: { before: async () => ({ data: NO_TOKENS }) },
        update: { before: async () => ({ data: NO_TOKENS }) },
      },
      user: {
        create: {
          // Never default a public display name to the user's email address (e.g. on OTP sign-up).
          before: async (user) => {
            const rawName = typeof user.name === 'string' ? user.name.trim() : '';
            const emailLocal = typeof user.email === 'string' ? user.email.split('@')[0]?.trim().toLowerCase() : '';
            const leaksEmail = !rawName || isEmailLike(rawName)
              || (emailLocal !== '' && rawName.toLowerCase() === emailLocal);
            const checked = validateDisplayName(rawName);
            if (!leaksEmail && checked.ok) return { data: { ...user, name: checked.name } };
            return { data: { ...user, name: defaultDisplayName() } };
          },
        },
      },
      session: {
        create: {
          // Strip both IP and full User-Agent before any session row is written.
          before: async (session) => ({ data: { ...session, ipAddress: null, userAgent: null } }),
        },
      },
    },
  });
}

/** A provider's tokens in an `account` row, emptied. */
const NO_TOKENS = {
  accessToken: null, refreshToken: null, idToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null,
};

export type AuthInstance = ReturnType<typeof createAuth>;
