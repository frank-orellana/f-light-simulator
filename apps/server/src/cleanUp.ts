import { bugPaths } from './routes/bugs.ts';
import type { Stores } from './stores/index.ts';

/** Raw events are kept this long; aggregate before then if needed. */
const RETENTION_MS = 180 * 24 * 60 * 60 * 1000;

/** Reports a day's clean-up deletes at most: a bucket takes 1000 names at once, and each report has up to 6. */
const BUGS_AT_ONCE = 150;

async function dropOldBugs({ bugs, bugFiles }: Stores, before: number) {
  const old = await bugs.olderThan(before, BUGS_AT_ONCE);
  await bugFiles?.remove(old.flatMap(bugPaths));
  await bugs.remove(old.map((b) => b.report.id));
}

/** Once a day: purge due deletions, prune expired auth rows, and drop old events and bug reports. */
export const cleanUp = (stores: Stores, now: number) => Promise.all([
  stores.auth.purgeDue(now),
  stores.auth.pruneExpired(now),
  stores.events.deleteOlderThan(now - RETENTION_MS),
  dropOldBugs(stores, now - RETENTION_MS),
]);
