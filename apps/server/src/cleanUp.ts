import type { Stores } from './stores/index.ts';

/** Raw events are kept this long; aggregate before then if needed. */
const RETENTION_MS = 180 * 24 * 60 * 60 * 1000;

/** Once a day: purge due deletions, prune expired auth rows, and drop old events. */
export const cleanUp = (stores: Stores, now: number) => Promise.all([
  stores.auth.purgeDue(now),
  stores.auth.pruneExpired(now),
  stores.events.deleteOlderThan(now - RETENTION_MS),
]);
