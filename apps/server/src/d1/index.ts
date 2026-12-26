// D1 implementations of the stores. This folder and src/index.ts are the only code that knows
// Cloudflare; on Node, node/sqliteD1.ts and node/folderFiles.ts stand in for it.
import type { Stores } from '../stores/index.ts';
import { filePlaceStore, type Files } from '../stores/places.ts';
import { d1AuthStore } from './authStore.ts';
import { d1ControllerStore } from './controllerStore.ts';
import { d1EventStore } from './eventStore.ts';
import { d1ProfileStore } from './profileStore.ts';
import type { D1Like } from './types.ts';

export { r2Files, type R2Like } from './r2Files.ts';
export type { D1Like } from './types.ts';

export const d1Stores = (db: D1Like, places?: Files): Stores => ({
  events: d1EventStore(db),
  controllers: d1ControllerStore(db),
  auth: d1AuthStore(db),
  profiles: d1ProfileStore(db),
  places: filePlaceStore(places),
});
