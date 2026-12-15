// Shared validation and normalization rules for player identity:
// - Display name: free, editable public name (like Steam's persona name), never an email by default.
// - Handle: optional unique lowercase @handle for leaderboards, multiplayer, and shared tracks.
// Pure TypeScript: used by both the server API and the web UI.

import { profaneWords } from '@2toad/profanity';

export const HANDLE_MIN = 3;
export const HANDLE_MAX = 24;
export const DISPLAY_NAME_MIN = 1;
export const DISPLAY_NAME_MAX = 32;

const HANDLE_RE = /^[a-z0-9](?:[a-z0-9_]*[a-z0-9])?$/;
const DOUBLE_UNDERSCORE_RE = /__/;
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;
const EMAIL_LIKE_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const RESERVED_HANDLES = new Set([
  'admin', 'administrator', 'api', 'anonymous', 'auth', 'flight', 'f_light',
  'guest', 'help', 'me', 'mod', 'moderator', 'null', 'official', 'owner',
  'root', 'security', 'staff', 'support', 'system', 'undefined',
]);

// Fold only for comparison. Preserve the spelling and script of accepted names.
const LOOKALIKES: Record<string, string> = {
  '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's',
  'а': 'a', 'α': 'a', 'с': 'c', 'ԁ': 'd', 'е': 'e', 'ε': 'e', 'ғ': 'f', 'ɡ': 'g',
  'һ': 'h', 'і': 'i', 'ι': 'i', 'ı': 'i', 'ј': 'j', 'κ': 'k', 'ӏ': 'l', 'м': 'm',
  'μ': 'm', 'ո': 'n', 'о': 'o', 'ο': 'o', 'р': 'p', 'ρ': 'p', 'ѕ': 's',
  'т': 't', 'τ': 't', 'υ': 'u', 'ν': 'v', 'х': 'x', 'χ': 'x', 'у': 'y',
};

function fold(value: string) {
  return value.normalize('NFKD').toLowerCase().replace(/[\p{M}\p{Cf}]/gu, '')
    .replace(/./gu, ch => LOOKALIKES[ch] ?? ch);
}

const blocked = new Set(['en', 'es'].flatMap(lang => profaneWords.get(lang) ?? [])
  .map(word => fold(word).replace(/[^a-z]/g, '')).filter(word => word.length >= 3));
const roles = new Set(['admin', 'administrator', 'official', 'support', 'staff', 'mod', 'moderator']);

function moderation(value: string): 'reserved' | 'profanity' | undefined {
  const folded = fold(value.replace(/^@/, ''));
  const tokens = folded.match(/[a-z]+/g) ?? [];
  const compact = tokens.join('');
  const plain = value.normalize('NFKD').toLowerCase().replace(/[\p{M}\p{Cf}]/gu, '');
  // Match whole words to avoid blocking ordinary names like "Cassidy" and "Model Pilot".
  const withoutNumber = fold(plain.replace(/\d+$/, '')).replace(/[^a-z]/g, '');
  if (roles.has(compact) || roles.has(withoutNumber) || tokens.some(t => roles.has(t))
    || /(^|[^a-z])f[^a-z]+[li]ight([^a-z]|$)/.test(folded)
    || /^(admin(istrator)?|official|support|staff|mod(erator)?|f[\W_]*light)\d*$/i.test(plain)
    || /(^|[^a-z])f[\W_]+light([^a-z]|$)/i.test(plain)
    || /^(flight|fiight)(team|simulator|staff|support|official)?$/.test(compact)) return 'reserved';
  if (blocked.has(compact) || blocked.has(withoutNumber) || tokens.some(t => blocked.has(t))) return 'profanity';
}

export type HandleError = 'too_short' | 'too_long' | 'invalid_chars' | 'reserved' | 'profanity';
export type DisplayNameError = 'empty' | 'too_long' | 'invalid_chars' | 'reserved' | 'profanity';

export function normalizeHandle(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export function validateHandle(raw: string): { ok: true; handle: string } | { ok: false; error: HandleError } {
  const handle = normalizeHandle(raw);
  if (handle.length < HANDLE_MIN) return { ok: false, error: 'too_short' };
  if (handle.length > HANDLE_MAX) return { ok: false, error: 'too_long' };
  if (!HANDLE_RE.test(handle) || DOUBLE_UNDERSCORE_RE.test(handle)) {
    return { ok: false, error: 'invalid_chars' };
  }
  if (RESERVED_HANDLES.has(handle)) return { ok: false, error: 'reserved' };
  const error = moderation(handle);
  return error ? { ok: false, error } : { ok: true, handle };
}

export function validateDisplayName(raw: string): { ok: true; name: string } | { ok: false; error: DisplayNameError } {
  if (CONTROL_CHARS_RE.test(raw)) return { ok: false, error: 'invalid_chars' };
  const name = raw.trim().replace(/\s+/g, ' ');
  if (name.length < DISPLAY_NAME_MIN) return { ok: false, error: 'empty' };
  if (name.length > DISPLAY_NAME_MAX) return { ok: false, error: 'too_long' };
  if (!name.replace(/[\p{Cf}\p{M}\s]/gu, '')) return { ok: false, error: 'empty' };
  const error = moderation(name);
  return error ? { ok: false, error } : { ok: true, name };
}

/** True when a string looks like an email address (never used as a public display name). */
export const isEmailLike = (value: string): boolean => EMAIL_LIKE_RE.test(value.trim());

/** Non-email fallback display name for accounts created via email without a name. */
export function defaultDisplayName(suffix?: string): string {
  const clean = suffix?.replace(/[^A-Za-z0-9]/g, '').slice(0, 6);
  return clean ? `Pilot ${clean}` : 'Pilot';
}

/**
 * Turns a free display name or provider persona (e.g. "Maverick RC!") into a valid handle
 * candidate ("maverick_rc"), or null if it cannot form an unreserved handle.
 */
export function suggestHandleFromName(name: string): string | null {
  if (!name || isEmailLike(name)) return null;
  const candidate = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_')
    .slice(0, HANDLE_MAX)
    .replace(/_+$/, '');
  const checked = validateHandle(candidate);
  return checked.ok ? checked.handle : null;
}
