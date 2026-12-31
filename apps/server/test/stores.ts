// The stores of the tests: the server's own SQL, on an empty SQLite database in memory.
import { d1Stores } from '../src/d1/index.ts';
import type { PrivateFiles } from '../src/stores/bugs.ts';
import { sqliteD1 } from './sqliteD1.ts';

/** Private files kept in memory. */
export function memoryFiles(kept = new Map<string, Uint8Array<ArrayBuffer>>()): PrivateFiles & { kept: Map<string, Uint8Array<ArrayBuffer>> } {
  return {
    kept,
    async put(name, bytes) { kept.set(name, bytes); },
    async get(name) { return kept.get(name); },
    async remove(names) { for (const name of names) kept.delete(name); },
  };
}

/** db: to look at the rows themselves. */
export function testStores() {
  const db = sqliteD1(), bugFiles = memoryFiles();
  return { ...d1Stores(db, undefined, bugFiles), bugFiles, db, count: (table: string) => db.raw.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get()!.n };
}
