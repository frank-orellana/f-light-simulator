// Better Auth instance builder, runtime-independent (Workers + D1 or Node + memory/Postgres).
// Uses better-auth/minimal so Kysely is omitted from the bundle; storage comes from AuthStore.
import { betterAuth } from 'better-auth/minimal';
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
   * Enables email+password sign-in/sign-up. Off by default while the email sign-in method
   * (password vs one-time code vs magic link) is still open in docs/TODO.md.
   */
  emailPassword?: boolean;
  /** Optional cleanup hook after a user is deleted (mirrors SQL ON DELETE CASCADE in memory stores). */
  onUserDeleted?: (userId: string) => Promise<void>;
}

export function createAuth(store: AuthStore, config: AuthConfig) {
  return betterAuth({
    appName: 'f-light',
    basePath: AUTH_BASE_PATH,
    ...(config.baseURL ? { baseURL: config.baseURL } : {}),
    secret: config.secret,
    trustedOrigins: config.trustedOrigins ?? [],
    database: store.adapter,
    telemetry: { enabled: false },
    emailAndPassword: { enabled: config.emailPassword === true },
    plugins: config.steam ? [steamPlugin(config.steam)] : [],
    ...(config.google ? {
      socialProviders: {
        google: {
          clientId: config.google.clientId,
          clientSecret: config.google.clientSecret,
        },
      },
    } : {}),
    user: {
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
        // Players may never unlink their last remaining sign-in method.
        allowUnlinkingAll: false,
      },
    },
    advanced: {
      // Privacy rule: never store IP addresses. Rate limiting runs externally via allowAuthRequest.
      ipAddress: { disableIpTracking: true },
    },
    databaseHooks: {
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
