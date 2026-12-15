// Better Auth instance builder, runtime-independent (Workers + D1 or Node + memory/Postgres).
// Uses better-auth/minimal so Kysely is omitted from the bundle; storage comes from AuthStore.
import { defaultDisplayName, isEmailLike, validateDisplayName } from '@f-light/core/account';
import { APIError } from 'better-auth/api';
import { betterAuth } from 'better-auth/minimal';
import { emailOTP } from 'better-auth/plugins/email-otp';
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
  /** Google OAuth credentials (optional; enables provider "google" when both are set). */
  google?: { clientId: string; clientSecret: string };
  /** Steam OpenID 2.0 + Steamworks session ticket config (optional; enables /v1/auth/steam/*). */
  steam?: SteamConfig;
  /**
   * Optional email+password sign-in/sign-up (enabled by default alongside email OTP, so
   * players sign in with a one-time code first and may optionally set a password).
   */
  emailPassword?: boolean;
  /** Transactional email sender for 6-digit OTP sign-in and password-reset codes. */
  sendEmail?: EmailSender;
  /** Optional cleanup hook after a user is deleted (mirrors SQL ON DELETE CASCADE in memory stores). */
  onUserDeleted?: (userId: string) => Promise<void>;
}

export function createAuth(store: AuthStore, config: AuthConfig) {
  const plugins = [
    emailOTP({
      otpLength: 6,
      expiresIn: 600,
      allowedAttempts: 5,
      storeOTP: 'hashed',
      async sendVerificationOTP({ email, otp, type }, ctx) {
        if (!config.sendEmail) {
          throw new APIError('SERVICE_UNAVAILABLE', { message: 'email_delivery_not_configured' });
        }
        const acceptLanguage = ctx?.request?.headers.get('accept-language') ?? ctx?.headers?.get('accept-language');
        const locale = emailLocaleFromHeader(acceptLanguage);
        await config.sendEmail(buildOtpEmail(email, otp, type, locale));
      },
    }),
    ...(config.steam ? [steamPlugin(config.steam)] : []),
  ];

  return betterAuth({
    disabledPaths: ['/update-user'], // Public names go through the moderated identity endpoint.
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
      deleteUser: {
        enabled: true,
        ...(config.onUserDeleted ? {
          afterDelete: async (user) => {
            await config.onUserDeleted!(user.id);
          },
        } : {}),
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
    },
    databaseHooks: {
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
          before: async (session) => ({
            data: { ...session, ipAddress: null, userAgent: null },
          }),
        },
      },
    },
  });
}

export type AuthInstance = ReturnType<typeof createAuth>;
