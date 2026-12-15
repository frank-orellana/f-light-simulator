// Storage seam for Better Auth: keeps the database adapter behind Stores so moving from
// Cloudflare D1 to Node/Postgres only swaps the implementation in src/d1/.
import type { DBAdapterInstance } from 'better-auth/adapters';
import { memoryAdapter } from 'better-auth/adapters/memory';

export interface AuthStore {
  /** Better Auth database adapter instance (in-memory for tests, D1 on Workers). */
  adapter: DBAdapterInstance;
  /** Returns the owning userId for a normalized lowercase handle, or null if unclaimed. */
  findUserIdByHandle(handle: string): Promise<string | null>;
  /** Updates display name (`name`) and/or unique `handle` on a user row atomically. */
  updateIdentity(
    userId: string,
    patch: { name?: string; handle?: string | null },
    updatedAt: number,
  ): Promise<'ok' | 'handle_taken' | 'not_found'>;
}

export interface MemoryAuthStore extends AuthStore {
  /** Raw in-memory tables, exposed for tests to verify stored rows directly. */
  tables: Record<string, Record<string, unknown>[]>;
}

/** In-memory AuthStore for tests; uses Better Auth's built-in memory adapter. */
export function memoryAuthStore(): MemoryAuthStore {
  const tables: Record<string, Record<string, unknown>[]> = {
    user: [],
    session: [],
    account: [],
    verification: [],
  };
  return {
    tables,
    adapter: memoryAdapter(tables),
    async findUserIdByHandle(handle: string) {
      const found = tables.user.find((u) => u.handle === handle);
      return found ? String(found.id) : null;
    },
    async updateIdentity(userId, patch, updatedAt) {
      const user = tables.user.find((u) => u.id === userId);
      if (!user) return 'not_found';
      if (patch.handle !== undefined && patch.handle !== null) {
        const conflict = tables.user.find((u) => u.id !== userId && u.handle === patch.handle);
        if (conflict) return 'handle_taken';
      }
      if (patch.name !== undefined) user.name = patch.name;
      if (patch.handle !== undefined) user.handle = patch.handle;
      user.updatedAt = new Date(updatedAt);
      return 'ok';
    },
  };
}
