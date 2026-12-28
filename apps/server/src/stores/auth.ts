// Storage seam for Better Auth: keeps the database adapter behind Stores so moving from
// Cloudflare D1 to Node/Postgres only swaps the implementation in src/d1/.
import type { DBAdapterInstance } from 'better-auth/adapters';
import { memoryAdapter } from 'better-auth/adapters/memory';

export const HANDLE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** Codes mailed to one address, sign-in and password reset together. */
export const CODE_LIMITS = [{ codes: 5, within: HOUR_MS }, { codes: 10, within: DAY_MS }] as const;
/** What the limits look back on at most; older requests are removed. */
export const CODE_REQUESTS_KEPT_MS = DAY_MS;

/** What the owner sees of an account before deleting it. */
export interface FoundAccount {
  id: string;
  name: string;
  handle: string | null;
  email: string;
  /** ISO date and time. */
  createdAt: string;
}

export interface AuthStore {
  /** Counts a request for a code in one step, so requests at the same time cannot pass CODE_LIMITS; false when over them. */
  countCodeRequest(addressHash: string, now: number): Promise<boolean>;
  deletionDeadline(userId: string): Promise<number | null>;
  scheduleDeletion(userId: string, deadline: number): Promise<number>;
  cancelDeletion(userId: string, now: number): Promise<boolean>;
  /** By the lower-case email address or handle; null when there is none. */
  findAccount(by: { email: string } | { handle: string }): Promise<FoundAccount | null>;
  /** Deletes an account now, with all that belongs to it. Every deletion goes through here. */
  deleteUser(userId: string): Promise<void>;
  /** Deletes the accounts whose deadline has passed. */
  purgeDue(now: number): Promise<void>;
  pruneExpired(now: number): Promise<void>;
  /** Better Auth database adapter instance (in-memory for tests, D1 on Workers). */
  adapter: DBAdapterInstance;
  /** Null means free. A held handle has no current owner. */
  handleClaim(handle: string, now: number): Promise<{ ownerId: string | null } | null>;
  /** Updates display name (`name`) and/or unique `handle` on a user row atomically. */
  updateIdentity(
    userId: string,
    patch: { name?: string; handle?: string | null },
    updatedAt: number,
  ): Promise<'ok' | 'handle_taken' | 'handle_cooldown' | 'not_found'>;
}

export interface MemoryAuthStore extends AuthStore {
  /** Raw in-memory tables, exposed for tests to verify stored rows directly. */
  tables: Record<string, Record<string, unknown>[]>;
}

/** How the address ends that stands in for the one Steam does not give: nothing can be mailed there. */
export const NO_EMAIL = '@steam.invalid';

/** In-memory AuthStore for tests; uses Better Auth's built-in memory adapter. */
export function memoryAuthStore(onDelete?: (id: string) => Promise<void>): MemoryAuthStore {
  const deadlines = new Map<string, number>();
  const holds = new Map<string, number>();
  const locks = new Map<string, number>();
  let codeRequests: { address: string; at: number }[] = [];
  const tables: Record<string, Record<string, unknown>[]> = {
    user: [],
    session: [],
    account: [],
    verification: [],
  };
  const deleteUser = async (id: string) => {
    for (const table of ['session', 'account', 'user']) {
      const rows = tables[table];
      const key = table === 'user' ? 'id' : 'userId';
      for (let i = rows.length - 1; i >= 0; i--) if (rows[i][key] === id) rows.splice(i, 1);
    }
    locks.delete(id);
    deadlines.delete(id);
    await onDelete?.(id);
  };
  return {
    tables,
    adapter: memoryAdapter(tables),
    async countCodeRequest(address, now) {
      const over = CODE_LIMITS.some(({ codes, within }) => codeRequests.filter((r) => r.address === address && r.at > now - within).length >= codes);
      if (!over) codeRequests.push({ address, at: now });
      return !over;
    },
    async deletionDeadline(id) { return deadlines.get(id) ?? null; },
    async scheduleDeletion(id, deadline) {
      if (!deadlines.has(id)) deadlines.set(id, deadline);
      return deadlines.get(id)!;
    },
    async cancelDeletion(id, now) {
      const deadline = deadlines.get(id);
      return deadline !== undefined && now < deadline && deadlines.delete(id);
    },
    async findAccount(by) {
      const user = tables.user.find((u) => ('email' in by ? u.email === by.email : u.handle === by.handle));
      return user ? {
        id: String(user.id), name: String(user.name), handle: typeof user.handle === 'string' ? user.handle : null,
        email: String(user.email), createdAt: new Date(user.createdAt as Date).toISOString(),
      } : null;
    },
    deleteUser,
    async purgeDue(now) {
      for (const [id, deadline] of deadlines) if (deadline <= now) await deleteUser(id);
    },
    async pruneExpired(now) {
      for (const table of ['session', 'verification'] as const) {
        const rows = tables[table];
        for (let i = rows.length - 1; i >= 0; i--) {
          const exp = rows[i].expiresAt;
          const ms = exp instanceof Date ? exp.getTime() : typeof exp === 'string' ? Date.parse(exp) : Number.NaN;
          if (Number.isFinite(ms) && ms <= now) rows.splice(i, 1);
        }
      }
      for (const [handle, exp] of holds) {
        if (exp <= now) holds.delete(handle);
      }
      codeRequests = codeRequests.filter((r) => r.at > now - CODE_REQUESTS_KEPT_MS);
    },
    async handleClaim(handle, now) {
      const found = tables.user.find((u) => u.handle === handle);
      if (found) return { ownerId: String(found.id) };
      return (holds.get(handle) ?? 0) > now ? { ownerId: null } : null;
    },
    async updateIdentity(userId, patch, updatedAt) {
      const user = tables.user.find((u) => u.id === userId);
      if (!user) return 'not_found';
      const previous = typeof user.handle === 'string' ? user.handle : null;
      if (patch.handle !== undefined && patch.handle !== previous) {
        if ((locks.get(userId) ?? 0) > updatedAt) return 'handle_cooldown';
        if (patch.handle && (holds.get(patch.handle) ?? 0) > updatedAt) return 'handle_taken';
        const conflict = tables.user.find((u) => u.id !== userId && u.handle === patch.handle);
        if (patch.handle && conflict) return 'handle_taken';
        if (previous) {
          locks.set(userId, updatedAt + HANDLE_WINDOW_MS);
          holds.set(previous, updatedAt + HANDLE_WINDOW_MS);
        }
      }
      if (patch.name !== undefined) user.name = patch.name;
      if (patch.handle !== undefined) user.handle = patch.handle;
      user.updatedAt = new Date(updatedAt);
      return 'ok';
    },
  };
}
