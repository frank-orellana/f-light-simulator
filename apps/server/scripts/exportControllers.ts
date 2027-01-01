// pnpm controllers:export: writes the mappings the owner shipped on the controller manager,
// with their models, inputs, layouts and shipped issues, into the game's built-in data
// (packages/core/src/data/controllers/shipped.json), so the game knows them offline
// (docs/CONTROLLER_DB.md, "Shipping"). Reads the running local server (pnpm dev), the one the
// manager writes to; another with CONTROLLERS_FROM=<base URL>.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { validateDb } from '@f-light/core/controllers/db';
import { help } from '../../../scripts/help.ts';

help(import.meta.url);

const base = process.env.CONTROLLERS_FROM ?? `http://127.0.0.1:${process.env.API_PORT ?? 8787}`;
const out = fileURLToPath(new URL('../../../packages/core/src/data/controllers/shipped.json', import.meta.url));

let body: unknown;
try {
  const r = await fetch(`${base}/v1/controllers/shipped`, { signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  body = await r.json();
} catch (e) {
  console.error(`Could not read ${base}/v1/controllers/shipped (${(e as Error).message}). Is pnpm dev running?`);
  process.exit(1);
}
const checked = validateDb(body);
if (!checked.ok) {
  console.error(`The server's shipped data does not validate: ${checked.error}`);
  process.exit(1);
}
const db = checked.value;
writeFileSync(out, `${JSON.stringify(db, null, 1)}\n`);
console.log(`Wrote ${db.mappings.length} mappings of ${db.models.length} controllers and ${db.issues.length} issues to packages/core/src/data/controllers/shipped.json.`);
