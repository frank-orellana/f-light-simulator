// The layouts and mappings the owner shipped, exported from the server by `pnpm controllers:export`
// (docs/CONTROLLER_DB.md, "Shipping"). The game reads only these, so it works offline.
import shippedJson from '../data/controllers/shipped.json' with { type: 'json' };
import type { ControllerDb } from './db.ts';

export const SHIPPED_DB = shippedJson as unknown as ControllerDb;
