// The looked-up starting data for the controller database (docs/CONTROLLER_DB.md, "Seed").
// Only the dev screen and the server import it: the game reads shipped.ts.
import seedJson from '../data/controllers/seed.json' with { type: 'json' };
import type { ControllerDb } from './db.ts';

/** Every record is "guessed" or "looked up", written by the seed; never tested or shipped. */
export const SEED_DB = seedJson as unknown as ControllerDb;
