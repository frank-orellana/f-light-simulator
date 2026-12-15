// Storage seam for Better Auth: keeps the database adapter behind Stores so moving from
// Cloudflare D1 to Node/Postgres only swaps the implementation in src/d1/.
import type { DBAdapterInstance } from 'better-auth/adapters';
import { memoryAdapter } from 'better-auth/adapters/memory';

export interface AuthStore {
  /** Better Auth database adapter instance (in-memory for tests, D1 on Workers). */
  adapter: DBAdapterInstance;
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
  return { tables, adapter: memoryAdapter(tables) };
}
