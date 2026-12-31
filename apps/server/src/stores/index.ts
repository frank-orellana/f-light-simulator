// Everything the routes keep, as interfaces; src/d1/ implements them. A new area adds its store
// to both.
import type { AuthStore } from './auth.ts';
import type { BugStore, PrivateFiles } from './bugs.ts';
import type { ControllerStore } from './controllers.ts';
import type { EventStore } from './events.ts';
import type { PlaceStore } from './places.ts';
import type { ProfileStore } from './profiles.ts';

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
