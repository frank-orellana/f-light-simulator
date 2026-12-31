// A look at a database file, and a copy of it while the API writes to it. scripts/testDatabase.ts runs this here, and on the
// test server by sending it to Node there: so it imports nothing of ours, and must run on that machine's Node.
//   node database.ts look FILE    as JSON: the migrations it has had, and how many rows are in each table; fails if it is damaged
//   node database.ts copy FILE    a whole copy, to standard output
import { createReadStream, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { pipeline } from 'node:stream/promises';

const [what, file] = process.argv.slice(2);

function look(): { migrations: string[]; rows: Record<string, number> } {
  const db = new DatabaseSync(file, { readOnly: true });
  const damage = db.prepare('PRAGMA integrity_check').all().map((row) => row.integrity_check).join('; ');
  if (damage !== 'ok') throw new Error(`The database is damaged: ${damage}`);
  const names = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite~_%' ESCAPE '~' ORDER BY name").all().map((row) => String(row.name));
  if (!names.includes('applied_migrations')) throw new Error('It is not a database of the API as a Node program: it has no applied_migrations');
  const migrations = db.prepare('SELECT name FROM applied_migrations ORDER BY name').all().map((row) => String(row.name));
  const rows = Object.fromEntries(names.filter((name) => name !== 'applied_migrations').map((name) => [name, Number(db.prepare(`SELECT count(*) AS n FROM "${name}"`).get()?.n)]));
  db.close();
  return { migrations, rows };
}

async function copy(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'f-light-copy-')), to = join(dir, 'copy.sqlite');
  try {
    const db = new DatabaseSync(file, { readOnly: true });
    await backup(db, to);
    db.close();
    const made = new DatabaseSync(to);
    made.exec('PRAGMA journal_mode = DELETE'); // one file, with no -wal beside it; the API sets its own mode when it opens it
    made.close();
    await pipeline(createReadStream(to), process.stdout);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

if (what === 'look') console.log(JSON.stringify(look()));
else if (what === 'copy') await copy();
else throw new Error('look FILE or copy FILE');
