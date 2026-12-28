// Signing in to an installed app through the system's browser (docs/ACCOUNTS.md, "Through the
// system's browser"): what the server, the app's page and the desktop's main process agree on.

export type AppSignInProvider = 'google' | 'steam';

/**
 * The installed apps. Each one's id is also the scheme of its own addresses, and the server only
 * ever sends a browser to one of these: never to an address that came with a request.
 */
export const APP_IDS = [
  'com.flightsimulator.flight',
  'com.flightsimulator.flight.dev',
  'com.flightsimulator.flight.test',
  'com.flightsimulator.flight.debug', // Android, built from source
  'com.flightsimulator.flight.unpackaged', // the desktop app run from source
] as const;
export type AppId = typeof APP_IDS[number];

export function isAppId(value: unknown): value is AppId {
  return (APP_IDS as readonly unknown[]).includes(value);
}

/** The state, the verifier, its challenge and the code are all 32 bytes in base64url. */
export function isSignInToken(value: unknown): value is string {
  return typeof value === 'string' && /^[\w-]{43}$/.test(value);
}

export interface AppSignInStart {
  provider: AppSignInProvider;
  /** SHA-256 of the verifier the app keeps. */
  challenge: string;
  /** Comes back with the answer, so the app knows it asked for it. */
  state: string;
}

/** The address the app opens in the system's browser. `api` is the server's, without a last slash. */
export function appSignInUrl(api: string, app: string, { provider, challenge, state }: AppSignInStart): string {
  return `${api}/v1/auth/app/start?${new URLSearchParams({ provider, app, challenge, state })}`;
}

export type AppSignInAnswer = { state: string } & ({ code: string } | { error: 'cancelled' | 'failed' });

/** The app's own address that the browser goes back to. */
export function appReturnUrl(app: AppId, answer: AppSignInAnswer): string {
  return `${app}://sign-in?${new URLSearchParams({ ...answer })}`;
}

/** Reads such an address in the app. Null for any other: whatever opens it may be anyone's link. */
export function readAppReturn(url: string): AppSignInAnswer | null {
  const query = /^[a-z][a-z\d.]*:\/\/sign-in\/?\?([\w=&-]{1,300})$/.exec(url)?.[1];
  if (!query) return null;
  const params = new URLSearchParams(query);
  const state = params.get('state');
  const code = params.get('code');
  const error = params.get('error');
  if (!isSignInToken(state)) return null;
  if (isSignInToken(code)) return { state, code };
  return error === 'cancelled' || error === 'failed' ? { state, error } : null;
}
