import type { AuthConfig } from './auth.ts';
import { emailSender, type MailConfig } from './email.ts';

/** The sign-in settings, the same names on a Worker and on a server of our own (README, Local setup and secrets). */
export interface AuthEnv extends MailConfig {
  /** Better Auth signing secret (>= 32 chars), a secret. Without it there is no sign-in. */
  AUTH_SECRET?: string;
  /** Public base URL of the API (origin, e.g. https://api.example.com). */
  AUTH_BASE_URL?: string;
  /** Google OAuth client id & secret (optional; enables Google sign-in when both are set). */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Steam Web API key (a secret) and App ID (for persona/avatar and Steamworks tickets). */
  STEAM_WEB_API_KEY?: string;
  STEAM_APP_ID?: string;
}

/** `local`: a dev server, which prints the codes in the terminal unless a live sender is configured. */
export function authConfigFrom(env: AuthEnv, local: boolean): AuthConfig | undefined {
  if (!env.AUTH_SECRET) return undefined;
  return {
    secret: env.AUTH_SECRET,
    baseURL: env.AUTH_BASE_URL || undefined,
    google: env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET }
      : undefined,
    steam: {
      webApiKey: env.STEAM_WEB_API_KEY || undefined,
      appId: env.STEAM_APP_ID || undefined,
    },
    sendEmail: emailSender(env, local),
  };
}
