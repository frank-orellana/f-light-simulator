// The world's airports in a database of their own (binding AIRPORTS): public data, replaced whole, which
// would hold up players' data while it loads and which `wrangler d1 export` (pnpm db:pull) cannot read.
// So its tables are made with the list (airportListSql), not by a migration.
import { AIRPORT_SEARCH, type AirportList } from '@f-light/core/airportSearch';
import type { BasicAirportSpec } from '@f-light/core/place';
import type { AirportStore } from '../stores/airports.ts';
import type { D1Like } from './types.ts';

/** In the order of the list, so the most important is found first, and a search stops at the last it needs. */
const FIND = `SELECT data FROM airports WHERE id IN (SELECT rowid FROM airport_words WHERE airport_words MATCH ? ORDER BY rowid LIMIT ${AIRPORT_SEARCH.results}) ORDER BY id`;

export function d1AirportStore(db?: D1Like): AirportStore {
  return {
    async search(words) {
      if (!db) return undefined;
      const all = (columns: string, star: string) => words.map((w) => `{${columns}} : "${w}"${star}`).join(' AND '); // words: letters and digits only
      try {
        const found = await Promise.all([all('codes', ''), all('name city', '*'), all('codes', '*')]
          .map((match) => db.prepare(FIND).bind(match).all<{ data: string }>()));
        return [...new Set(found.flatMap(({ results }) => results.map((r) => r.data)))].slice(0, AIRPORT_SEARCH.results).map((data) => JSON.parse(data) as BasicAirportSpec);
      } catch (err) {
        if (/no such table/i.test(String(err))) return undefined;
        throw err;
      }
    },
  };
}

const text = (value: string) => `'${value.replaceAll('\0', '').replaceAll("'", "''")}'`;
/** D1 takes statements up to 100 KB. */
const MOST = 80_000;

/** Statements that put a list in the place of the one there. */
export function* airportListSql({ version, airports }: AirportList): Generator<string> {
  yield 'DROP TABLE IF EXISTS airport_list;';
  yield 'DROP TABLE IF EXISTS airports;';
  yield 'DROP TABLE IF EXISTS airport_words;';
  yield 'CREATE TABLE airports (id INTEGER PRIMARY KEY, data TEXT NOT NULL);';
  // Only the index, without the text it was made from; two letters are looked up as fast as a word.
  yield "CREATE VIRTUAL TABLE airport_words USING fts5(codes, name, city, content='', columnsize=0, detail=column, prefix='2 3', tokenize='unicode61 remove_diacritics 2');";
  const rows = {
    airports: airports.map(({ airport }, i) => `(${i + 1},${text(JSON.stringify(airport))})`),
    'airport_words(rowid, codes, name, city)': airports.map(({ codes, airport }, i) => `(${i + 1},${text(codes.join(' '))},${text(airport.name)},${text(airport.city ?? '')})`),
  };
  for (const [table, values] of Object.entries(rows)) {
    let batch: string[] = [], size = 0;
    const insert = () => `INSERT INTO ${table} VALUES ${batch.join(',')};`;
    for (const value of values) {
      const bytes = new TextEncoder().encode(value).length;
      if (batch.length && size + bytes > MOST) { yield insert(); batch = []; size = 0; }
      batch.push(value);
      size += bytes + 1;
    }
    if (batch.length) yield insert();
  }
  // Last: a list that did not load to its end has no version, and is loaded again.
  yield 'CREATE TABLE airport_list (version TEXT NOT NULL);';
  yield `INSERT INTO airport_list VALUES (${text(version)});`;
}
