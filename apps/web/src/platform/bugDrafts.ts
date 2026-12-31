// Bug reports begun and not sent (docs/ARCHITECTURE.md, Bug reports): kept on this device only, until the player sends or
// deletes them. A browser short of room may drop them, as all that a page keeps.
import { shallowRef } from 'vue';
import { logLine } from './bugLog';
import { all, put, remove, type Draft } from './bugStore';

/** All drafts together; each has 5 pictures at most (core BUG_PICTURES). */
export const DRAFTS_MOST = { count: 10, bytes: 100_000_000 };
/** Newest first. */
export const bugDrafts = shallowRef<Draft[]>([]);

/** Why a draft is not kept: too many, too large together, or the browser refuses. */
export type NoRoom = 'many' | 'large' | 'refused';

const bytesOf = ({ pictures, added, moment }: Draft) =>
  [...pictures, ...added, ...Object.values(moment.files).map((blob) => ({ blob }))].reduce((sum, { blob }) => sum + (blob?.size ?? 0), 0);

/** Whether this draft fits beside those kept, one of which it may be itself. */
export function roomFor(draft: Draft, kept: readonly Draft[]): NoRoom | undefined {
  const others = kept.filter((d) => d.id !== draft.id);
  if (others.length >= DRAFTS_MOST.count) return 'many';
  return [...others, draft].reduce((sum, d) => sum + bytesOf(d), 0) > DRAFTS_MOST.bytes ? 'large' : undefined;
}

export async function readDrafts(): Promise<Draft[]> {
  try {
    bugDrafts.value = (await all('drafts')).sort((a, b) => b.moment.report.at - a.moment.report.at);
  } catch (err) {
    logLine('warn', 'bug report: the drafts could not be read', err); // those known stay in the list
  }
  return bugDrafts.value;
}

/** Nothing is thrown out to make room: undefined once it is kept. */
export async function keepDraft(draft: Draft): Promise<NoRoom | undefined> {
  const full = roomFor(draft, await readDrafts());
  if (full) return full;
  try {
    await put('drafts', draft);
  } catch (err) {
    logLine('warn', `bug report ${draft.id}: no draft kept`, err);
    return 'refused';
  }
  await readDrafts();
  return undefined;
}

export async function deleteDraft(id: string) {
  await remove('drafts', id);
  await readDrafts();
}
