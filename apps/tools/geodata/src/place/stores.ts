// The stores a map can be released to.
import path from 'node:path';
import { DATA } from '../paths.ts';
import { r2Settings, r2Store } from './r2Store.ts';
import { folderStore, type ReleaseStore } from './releaseStore.ts';

export const STORES = {
  /** A folder of this computer: nothing goes online. */
  practice: folderStore(path.join(DATA, 'practice-store'), { takesDrafts: true }),
  /** On Cloudflare R2, for the test address: only test builds download from it. */
  test: r2Store(() => r2Settings('test'), { takesDrafts: true }),
} satisfies Record<string, ReleaseStore>;
export type StoreId = keyof typeof STORES;
export const isStoreId = (id: unknown): id is StoreId => typeof id === 'string' && Object.hasOwn(STORES, id);
/** Where players download from; undefined: the store's settings are not filled in. */
export const addressOf = (id: StoreId): string | undefined => (id === 'practice' ? 'places-dev/practice' : r2Settings(id)?.address);
