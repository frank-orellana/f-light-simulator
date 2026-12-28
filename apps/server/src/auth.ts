// Better Auth instance builder, runtime-independent (Workers + D1 or Node + memory/Postgres).
// Uses better-auth/minimal so Kysely is omitted from the bundle; storage comes from AuthStore.
import { defaultDisplayName, isEmailLike, validateDisplayName } from '@f-light/core/account';
import { eligibleForAccount, REGISTRATION_SECONDS } from '@f-light/core/eligibility';
import type { BetterAuthPlugin, GenericEndpointContext } from 'better-auth';
import { APIError, createAuthEndpoint, createAuthMiddleware } from 'better-auth/api';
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
  /** Keeps the platform running for work that goes on after the answer (a Worker's waitUntil). */
  background?: (task: Promise<unknown>) => void;
}

/** How long an emailed code counts, in seconds. */
const CODE_SECONDS = 10 * 60;

/** The requests that mail a code. */
const CODE_REQUESTS = ['/email-otp/send-verification-otp', '/email-otp/request-password-reset', '/forget-password/email-otp'];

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
        const body = ctx.body as { email: string; type?: string };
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

/** The signed cookie that says the player answered the age and country check. */
export const REGISTRATION_COOKIE = 'f_light_registration';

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
  const proof = REGISTRATION_COOKIE;
  const isApp = (origin: string | null | undefined) => !!origin && !!config.appOrigins?.includes(origin);
  /** Whether this request carries a passed age and country check, still in time. */
  const passedCheck = async (ctx: GenericEndpointContext) => Number(await ctx.getSignedCookie(proof, ctx.context.secret)) > Date.now();
  const plugins = [
    {
      id: 'registration',
      endpoints: {
        checkEligibility: createAuthEndpoint('/eligibility', { method: 'POST' }, async ctx => {
          const body = ctx.body as { country?: unknown; band?: unknown } | undefined;
          const eligible = eligibleForAccount(body?.country, body?.band);
          // Carry only the expiry through OAuth/OpenID redirects, never age or residence.
          const cookie = await ctx.setSignedCookie(proof, String(eligible ? Date.now() + REGISTRATION_SECONDS * 1000 : 0), ctx.context.secret, {
            httpOnly: true, sameSite: 'lax', path: '/', secure: ctx.context.baseURL.startsWith('https://'),
            maxAge: eligible ? REGISTRATION_SECONDS : 0,
          });
          // An installed app keeps no cookies: it gets the same signed value to send back (app.ts).
          if (eligible && isApp(ctx.request?.headers.get('origin'))) {
            return ctx.json({ eligible, proof: cookie.slice(proof.length + 1).split(';')[0] });
          }
          return ctx.json({ eligible });
        }),
      },
    },
    emailOTP({
      otpLength: 6,
      expiresIn: CODE_SECONDS,
      allowedAttempts: 5,
      storeOTP: 'hashed',
      async sendVerificationOTP({ email, otp, type }, ctx) {
        if (!config.sendEmail) {
          throw new APIError('SERVICE_UNAVAILABLE', { message: 'email_delivery_not_configured' });
        }
        // An address with no account gets a sign-in code only after the age and country check, which
        // registration passes first. Without it nothing is sent, and the answer is the same, so it
        // does not tell whether an account exists. The code stays stored: wrong tries count alike.
        if (type === 'sign-in' && !(ctx && (await passedCheck(ctx) || await ctx.context.internalAdapter.findUserByEmail(email)))) return;
        const acceptLanguage = ctx?.request?.headers.get('accept-language') ?? ctx?.headers?.get('accept-language');
        const locale = emailLocaleFromHeader(acceptLanguage);
        // Not awaited: an answer that waited for the mail only when one goes out would tell that too.
        const sending = config.sendEmail(buildOtpEmail(email, otp, type, locale))
          .catch((err: unknown) => console.error('code email failed', err));
        config.background?.(sending);
      },
    }),
    unmatchedCodes,
    ...(config.steam ? [steamPlugin(config.steam)] : []),
    appSignInPlugin({ steam: config.steam, isApp }),
    appBearer(isApp),
  ];

  return betterAuth({
    // Public names go through the moderated identity endpoint. An account starts with an emailed code, Google or
    // Steam: registering with a password alone would tell whether an address has an account, and take one that is not yours.
    disabledPaths: ['/update-user', '/delete-user', '/delete-user/callback', '/sign-up/email'],
    appName: 'f-light',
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
      user: {
        create: {
          // Never default a public display name to the user's email address (e.g. on OTP sign-up).
          before: async (user, ctx) => {
            if (!ctx || !await passedCheck(ctx)) {
              throw new APIError('FORBIDDEN', { code: 'ELIGIBILITY_REQUIRED', message: 'eligibility_required' });
            }
            // The session hook clears the browser proof on both new and returning sign-ins.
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
          before: async (session, ctx) => {
            if (ctx?.getCookie(proof)) ctx.setCookie(proof, '', { path: '/', maxAge: 0 });
            return { data: { ...session, ipAddress: null, userAgent: null } };
          },
        },
      },
    },
  });
}

export type AuthInstance = ReturnType<typeof createAuth>;
