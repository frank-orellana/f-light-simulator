// Everything the routes keep, as interfaces. Implementations: in memory (tests) and D1
// (src/d1/). A new area (controller configs, accounts) adds a store here and to both.
import { memoryAirportStore, type AirportStore } from './airports.ts';
import { memoryAuthStore, type AuthStore, type MemoryAuthStore } from './auth.ts';
import { memoryControllerStore, type ControllerStore } from './controllers.ts';
import { memoryEventStore, type EventStore } from './events.ts';
import { memoryProfileStore, type ProfileStore } from './profiles.ts';

export type { AirportStore } from './airports.ts';
export type { AuthStore, MemoryAuthStore } from './auth.ts';
export type { EventStore } from './events.ts';
export type { ControllerStore } from './controllers.ts';
export type { LinkedInstall, ProfileRecord, ProfileStore, SaveProfileResult } from './profiles.ts';

export interface Stores {
  events: EventStore;
  controllers: ControllerStore;
  auth: AuthStore;
  profiles: ProfileStore;
  airports: AirportStore;
}

/** All stores in memory, for tests and quick experiments. */
export const memoryStores = () => {
  const profiles = memoryProfileStore();
  return {
    events: memoryEventStore(),
    controllers: memoryControllerStore(),
    auth: memoryAuthStore(id => profiles.deleteForUser(id)),
    profiles,
    airports: memoryAirportStore(),
  };
};
