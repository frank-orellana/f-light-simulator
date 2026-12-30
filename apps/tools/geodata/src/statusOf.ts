import { StoreRefusal } from './place/releaseStore.ts';
import { SyncError } from './place/sync.ts';
import { HttpError } from './tiles.ts';

/** The HTTP status that an error is answered with. */
export const statusOf = (e: unknown) => (e instanceof HttpError || e instanceof SyncError || e instanceof StoreRefusal ? e.code : 500);
