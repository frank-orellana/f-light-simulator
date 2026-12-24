// Read-only working library shared by the development tools. Never imported by the game.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import '../../packages/core/src/model/models.ts'; // every kind a race's scenery can place
import { parseTrack, parseTrackDraft } from '../../packages/core/src/race/track.ts';

export const trackStore = (root: string): TrackStore => ({
  released: join(root, 'packages/core/src/data/tracks'),
  drafts: join(root, 'content/drafts/tracks'),
  registry: join(root, 'packages/core/src/race/tracks.ts'),
});

/** A track id the server writes a file for: lower case, digits and dashes, as a file name. */
export const TRACK_ID = /^[a-z0-9][a-z0-9-]{0,62}$/;

export interface TrackStore {
  released: string;
  drafts: string;
  registry: string;
}

const revision = (text: string) => createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex');
const file = (dir: string, id: string) => join(dir, id + '.json');
export function inspect(store: TrackStore, id: string) {
  if (!TRACK_ID.test(id)) throw new Error('id');
  const released = file(store.released, id);
  const path = file(store.drafts, id);
  const live = existsSync(released) ? readFileSync(released, 'utf8') : '';
  const raw = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const draft = raw ? JSON.parse(raw) as { base: string | null; from: unknown; track: unknown } : null;
  const base = live ? revision(live) : null;
  const token = live || raw ? revision(JSON.stringify([base, revision(raw)])) : 'new';
  return { path, released, live, draft, token, base };
}

/** Only the builder reads the working copies. Keep the released version for comparison. */
export function library(store: TrackStore) {
  const ids = new Set<string>();
  for (const dir of [store.released, store.drafts]) {
    if (existsSync(dir)) for (const f of readdirSync(dir).sort()) if (f.endsWith('.json')) ids.add(f.slice(0, -5));
  }
  return [...ids].map((id) => {
    const { live, draft, token, base } = inspect(store, id);
    const track = draft ? parseTrackDraft(draft.track) : parseTrack(JSON.parse(live));
    if (track.id !== id) throw new Error('id');
    return {
      track, token, draft: !!draft, released: !!live, stale: !!draft && draft.base !== base,
      /** With a draft over it: the course as the game has it, to look at beside the draft. */
      live: draft && live ? parseTrack(JSON.parse(live)) : null,
      /** The released race the draft began from, to compare with; null: there was none. */
      from: draft?.from ? parseTrackDraft(draft.from) : null,
    };
  });
}
