// Shared validation and normalization rules for player identity:
// - Display name: free, editable public name (like Steam's persona name), never an email by default.
// - Handle: optional unique lowercase @handle for leaderboards, multiplayer, and shared tracks.
// Pure TypeScript: used by both the server API and the web UI.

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

export type HandleError = 'too_short' | 'too_long' | 'invalid_chars' | 'reserved';
export type DisplayNameError = 'empty' | 'too_long' | 'invalid_chars';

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
  return { ok: true, handle };
}

export function validateDisplayName(raw: string): { ok: true; name: string } | { ok: false; error: DisplayNameError } {
  if (CONTROL_CHARS_RE.test(raw)) return { ok: false, error: 'invalid_chars' };
  const name = raw.trim().replace(/\s+/g, ' ');
  if (name.length < DISPLAY_NAME_MIN) return { ok: false, error: 'empty' };
  if (name.length > DISPLAY_NAME_MAX) return { ok: false, error: 'too_long' };
  return { ok: true, name };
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
