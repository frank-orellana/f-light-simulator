// One of the server's lanes (lanes.ts): does what it is told over IPC, and ends with the server.
import { openIndex } from './db.ts';
import type { Answer, Work } from './lanes.ts';
import { PLACES_DIR } from './paths.ts';
import { getOrBakeWorldTile, tileToRelease } from './place/onDemandTiles.ts';
import { releaseToPlayers, undoRelease, uploadDraft, withdraw, withdrawDraft, type TileSource } from './place/playerRelease.ts';
import type { ReleaseStore } from './place/releaseStore.ts';
import { STORES } from './place/stores.ts';
import { statusOf } from './statusOf.ts';

const db = openIndex();
const source: TileSource = ({ kind, tile }) => tileToRelease(db, kind, tile, PLACES_DIR);
const CHANGES = {
  release: (store: ReleaseStore, slug: string) => releaseToPlayers(store, slug, source),
  draft: (store: ReleaseStore, slug: string) => uploadDraft(store, slug, source),
  undo: undoRelease,
  withdraw,
  'withdraw-draft': withdrawDraft,
};
export type Change = keyof typeof CHANGES;

const run = async (work: Work): Promise<unknown> => ('tile' in work
  ? getOrBakeWorldTile(db, work.kind, work.tile, PLACES_DIR)
  : CHANGES[work.change](STORES[work.store], work.slug));
const answer = (a: Answer) => { if (process.connected) process.send!(a); };

process.on('message', ({ id, work }: { id: number; work: Work }) => {
  run(work).then((result) => answer({ id, result }), (e: unknown) => answer({ id, code: statusOf(e), error: e instanceof Error ? e.message : String(e) }));
});
process.on('disconnect', () => process.exit());
