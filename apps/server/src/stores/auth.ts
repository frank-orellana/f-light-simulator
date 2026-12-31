// Storage seam for Better Auth: keeps the database adapter behind Stores so moving from
// Cloudflare D1 to Node/Postgres only swaps the implementation in src/d1/.
import type { DBAdapterInstance } from 'better-auth/adapters';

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
  /** Better Auth database adapter instance. */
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

/** How the address ends that stands in for the one Steam does not give: nothing can be mailed there. */
export const NO_EMAIL = '@steam.invalid';
