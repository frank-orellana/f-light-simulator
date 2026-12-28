// Browser client for player accounts (/v1/auth/* and /v1/account/*).
// Offline-first: every call degrades cleanly when VITE_API_URL is unset or the server is unreachable.

import { REGISTRATION_SECONDS } from '@f-light/core/eligibility';
import { apiSession } from './apiSession';
import type { AppSignInProof } from './signInFlow';

const API: string | undefined = import.meta.env.VITE_API_URL;

export interface AccountUser {
  id: string;
  name: string;
  handle: string | null;
  email: string;
  emailVerified: boolean;
  image: string | null;
}

export interface LinkedAccount {
  id: string;
  providerId: string;
  accountId: string;
  createdAt?: string;
}

export interface AuthProviders {
  configured: boolean;
  emailOtp: boolean;
  emailPassword: boolean;
  google: boolean;
  steam: boolean;
}

export type ApiResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; code: string; status: number };

const EMPTY_PROVIDERS: AuthProviders = {
  configured: false, emailOtp: false, emailPassword: false, google: false, steam: false,
};

export const hasAccountApi = (): boolean => !!API;

async function readErrorCode(res: Response): Promise<string> {
  try {
    const body = await res.json() as { error?: unknown; code?: unknown; message?: unknown };
    if (typeof body.error === 'string' && body.error) return body.error;
    if (typeof body.code === 'string' && body.code) return body.code.toLowerCase();
    if (typeof body.message === 'string' && body.message) return body.message;
  } catch {
    // non-JSON response
  }
  return `http_${res.status}`;
}

async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<ApiResult<T>> {
  if (!API) return { ok: false, code: 'no_api', status: 0 };
  try {
    const res = await apiSession(`${API}${path}`, {
      ...init,
      headers: {
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        ...(init.headers ?? {}),
      },
    });
    if (!res.ok) return { ok: false, code: await readErrorCode(res), status: res.status };
    if (res.status === 204) return { ok: true, data: undefined as T };
    const text = await res.text();
    return { ok: true, data: (text ? JSON.parse(text) : undefined) as T };
  } catch {
    return { ok: false, code: 'network', status: 0 };
  }
}

function toAccountUser(raw: Record<string, unknown> | null | undefined): AccountUser | null {
  if (!raw || typeof raw.id !== 'string') return null;
  return {
    id: raw.id,
    name: typeof raw.name === 'string' ? raw.name : '',
    handle: typeof raw.handle === 'string' && raw.handle ? raw.handle : null,
    email: typeof raw.email === 'string' ? raw.email : '',
    emailVerified: raw.emailVerified === true,
    image: typeof raw.image === 'string' && raw.image ? raw.image : null,
  };
}

export async function fetchProviders(): Promise<AuthProviders> {
  const res = await apiFetch<AuthProviders>('/v1/auth/providers');
  return res.ok ? res.data : EMPTY_PROVIDERS;
}

export async function fetchSession(): Promise<AccountUser | null | undefined> {
  const res = await apiFetch<{ user?: Record<string, unknown> } | null>('/v1/auth/get-session');
  if (!res.ok) return res.status === 401 ? null : undefined; // offline is not a sign-out
  if (!res.data) return null;
  return toAccountUser(res.data.user);
}

/** In an installed app, the server's word that the player may register: the website has it in a cookie. */
let registrationProof: string | undefined;
export const registrationProofNow = () => registrationProof;
const proofHeader = (): Record<string, string> => registrationProof ? { 'x-registration-proof': registrationProof } : {};

let registrationEnds = 0;
/** Whether the age and country check still lets a new account be made: after it, no code is mailed to a new address. */
export const registrationOpen = () => Date.now() < registrationEnds;

export async function checkEligibility(country: string, band: number) {
  const res = await apiFetch<{ eligible: boolean; proof?: string }>('/v1/auth/eligibility', {
    method: 'POST', body: JSON.stringify({ country, band }),
  });
  registrationProof = res.ok ? res.data.proof : undefined;
  registrationEnds = res.ok && res.data.eligible ? Date.now() + REGISTRATION_SECONDS * 1000 : 0;
  return res;
}

export async function sendEmailOtp(
  email: string,
  type: 'sign-in' | 'forget-password' = 'sign-in',
  locale?: string,
): Promise<ApiResult> {
  const reset = type === 'forget-password';
  const route = reset ? 'request-password-reset' : 'send-verification-otp';
  const res = await apiFetch('/v1/auth/email-otp/' + route, {
    method: 'POST',
    // The server mails a sign-in code to a new address only with the proof.
    headers: { ...(locale ? { 'accept-language': locale } : {}), ...(reset ? {} : proofHeader()) },
    body: JSON.stringify({ email: email.trim(), type: reset ? undefined : type }),
  });
  return res.ok ? { ok: true, data: undefined } : res;
}

export async function signInWithEmailOtp(email: string, otp: string): Promise<ApiResult<AccountUser>> {
  const res = await apiFetch<{ user?: Record<string, unknown> }>('/v1/auth/sign-in/email-otp', {
    method: 'POST',
    headers: proofHeader(),
    body: JSON.stringify({ email: email.trim(), otp: otp.trim() }),
  });
  if (!res.ok) return res;
  const user = toAccountUser(res.data?.user) ?? await fetchSession();
  return user ? { ok: true, data: user } : { ok: false, code: 'session_missing', status: 500 };
}

/** The session, or with `link` one more way into that account, for what the system's browser brought back (appSignIn.ts). */
export async function swapAppSignIn({ proof, ...body }: AppSignInProof): Promise<ApiResult<AccountUser>> {
  const res = await apiFetch<{ user?: Record<string, unknown> }>('/v1/auth/app/session', {
    method: 'POST',
    headers: proof ? { 'x-registration-proof': proof } : undefined,
    body: JSON.stringify(body),
  });
  if (!res.ok) return res;
  const user = toAccountUser(res.data.user);
  return user ? { ok: true, data: user } : { ok: false, code: 'session_missing', status: 500 };
}

export async function signInWithPassword(email: string, password: string): Promise<ApiResult<AccountUser>> {
  const res = await apiFetch<{ user?: Record<string, unknown> }>('/v1/auth/sign-in/email', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim(), password }),
  });
  if (!res.ok) return res;
  const user = toAccountUser(res.data?.user) ?? await fetchSession();
  return user ? { ok: true, data: user } : { ok: false, code: 'session_missing', status: 500 };
}

export async function setInitialPassword(newPassword: string): Promise<ApiResult> {
  const res = await apiFetch('/v1/account/password', {
    method: 'POST',
    body: JSON.stringify({ newPassword }),
  });
  return res.ok ? { ok: true, data: undefined } : res;
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<ApiResult> {
  const res = await apiFetch('/v1/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  return res.ok ? { ok: true, data: undefined } : res;
}

export async function resetPasswordWithOtp(email: string, otp: string, password: string): Promise<ApiResult> {
  const res = await apiFetch('/v1/auth/email-otp/reset-password', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim(), otp: otp.trim(), password }),
  });
  return res.ok ? { ok: true, data: undefined } : res;
}

export async function startGoogleAuth(link = false, callbackURL = location.href): Promise<ApiResult> {
  const errorURL = new URL(callbackURL, location.href);
  errorURL.searchParams.set('authReturn', 'google');
  const endpoint = link ? '/v1/auth/link-social' : '/v1/auth/sign-in/social';
  const res = await apiFetch<{ url?: string }>(endpoint, {
    method: 'POST',
    body: JSON.stringify({ provider: 'google', callbackURL, errorCallbackURL: errorURL.href }),
  });
  if (!res.ok) return res;
  if (!res.data?.url) return { ok: false, code: 'missing_redirect', status: 500 };
  location.assign(res.data.url);
  return { ok: true, data: undefined };
}

export function startSteamAuth(link = false, callbackURL = location.href): boolean {
  if (!API) return false;
  const params = new URLSearchParams({ callbackURL });
  if (link) params.set('link', '1');
  location.assign(`${API}/v1/auth/steam/start?${params.toString()}`);
  return true;
}

export async function signOutAccount(): Promise<ApiResult> {
  const res = await apiFetch('/v1/auth/sign-out', { method: 'POST', body: '{}' });
  return res.ok ? { ok: true, data: undefined } : res;
}

export async function listLinkedAccounts(): Promise<LinkedAccount[]> {
  const res = await apiFetch<LinkedAccount[]>('/v1/auth/list-accounts');
  return res.ok && Array.isArray(res.data) ? res.data : [];
}

export async function unlinkProvider(accountId: string): Promise<ApiResult> {
  const res = await apiFetch('/v1/auth/unlink-account', {
    method: 'POST',
    body: JSON.stringify({ accountId }),
  });
  return res.ok ? { ok: true, data: undefined } : res;
}

export async function checkHandleAvailable(
  handle: string,
): Promise<ApiResult<{ available: boolean; handle?: string; reason?: string }>> {
  return apiFetch(`/v1/account/handle-available?handle=${encodeURIComponent(handle)}`);
}

export async function updateIdentity(
  patch: { displayName?: string; handle?: string | null },
): Promise<ApiResult<{ displayName: string; handle: string | null }>> {
  return apiFetch('/v1/account/identity', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function linkTelemetryInstall(installId: string): Promise<void> {
  await apiFetch('/v1/account/install', {
    method: 'POST',
    body: JSON.stringify({ installId }),
  });
}

export async function exportAccountData(): Promise<ApiResult<Record<string, unknown>>> {
  return apiFetch<Record<string, unknown>>('/v1/account/export');
}

export function accountDeletion(userId?: string, action?: 'schedule' | 'cancel') {
  return apiFetch<{ deleteAt: number | null }>('/v1/account/deletion', action
    ? { method: 'POST', body: JSON.stringify({ userId, action }) } : {});
}
