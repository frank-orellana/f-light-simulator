// Upserts DEFAULT_SOURCES into data/index.sqlite (pruning stale unreferenced source IDs).
//   pnpm seed
import { openIndex, upsertSources } from './db.ts';
import { DEFAULT_SOURCES } from './defaultSources.ts';

const db = openIndex();
upsertSources(db, DEFAULT_SOURCES, true);
const { n } = db.prepare('SELECT count(*) AS n FROM sources').get() as { n: number };
console.log(`Seeded ${DEFAULT_SOURCES.length} default sources (${n} total rows in data/index.sqlite)`);
