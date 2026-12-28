// Everything the routes keep, as interfaces. Implementations: in memory (tests) and D1
// (src/d1/). A new area (controller configs, accounts) adds a store here and to both.
import { memoryAuthStore, type AuthStore, type MemoryAuthStore } from './auth.ts';
import { memoryBugStore, memoryFiles, type BugStore, type PrivateFiles } from './bugs.ts';
import { memoryControllerStore, type ControllerStore } from './controllers.ts';
import { memoryEventStore, type EventStore } from './events.ts';
import { filePlaceStore, type PlaceStore } from './places.ts';
import { memoryProfileStore, type ProfileStore } from './profiles.ts';

export type { AuthStore } from './auth.ts';
export type { BugStore, PrivateFiles } from './bugs.ts';
export type { EventStore } from './events.ts';
export type { ControllerStore } from './controllers.ts';
export type { PlaceStore } from './places.ts';
export type { ProfileStore } from './profiles.ts';

export interface Stores {
  events: EventStore;
  controllers: ControllerStore;
  auth: AuthStore;
  profiles: ProfileStore;
  places: PlaceStore;
  bugs: BugStore;
  /** The bug reports' files; without a place for them no report is taken (503). */
  bugFiles?: PrivateFiles;
}

/** All stores in memory, for tests and quick experiments. */
export const memoryStores = () => {
  const profiles = memoryProfileStore();
  const bugs = memoryBugStore((id) => auth.tables.user.find((user) => user.id === id)?.email as string | undefined);
  const auth: MemoryAuthStore = memoryAuthStore(async (id) => {
    bugs.forgetUser(id);
    await profiles.deleteForUser(id);
  });
  return {
    events: memoryEventStore(),
    controllers: memoryControllerStore(),
    auth,
    profiles,
    places: filePlaceStore(),
    bugs,
    bugFiles: memoryFiles(),
  };
};
