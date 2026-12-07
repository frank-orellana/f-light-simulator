// Everything the routes keep, as interfaces. Implementations: in memory (tests) and D1
// (src/d1/). A new area (controller configs, accounts) adds a store here and to both.
import { memoryEventStore, type EventStore } from './events.ts';

export type { EventStore } from './events.ts';

export interface Stores {
  events: EventStore;
}

/** All stores in memory, for tests and quick experiments. */
export const memoryStores = () => ({ events: memoryEventStore() });
