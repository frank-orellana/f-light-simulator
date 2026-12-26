import { AIRPORT_SEARCH, searchWords, type AirportList } from '@f-light/core/airportSearch';
import type { BasicAirportSpec } from '@f-light/core/place';

/** The world's airports, to search. Only read here: the whole list is put in at once (scripts/loadAirports.ts). */
export interface AirportStore {
  /** The best matches: that code, then every word in its name or city, then codes that start so; undefined: no list is loaded. */
  search(words: string[]): Promise<BasicAirportSpec[] | undefined>;
}

export function memoryAirportStore(list?: AirportList): AirportStore {
  const rows = list?.airports.map(({ codes, airport }) => ({ airport, codes: searchWords(codes.join(' ')), words: searchWords(`${airport.name} ${airport.city ?? ''}`) }));
  return {
    async search(words) {
      if (!rows) return undefined;
      const which = (text: 'codes' | 'words', same: (word: string, asked: string) => boolean) =>
        rows.filter((row) => words.every((asked) => row[text].some((word) => same(word, asked))));
      const starts = (word: string, asked: string) => word.startsWith(asked);
      return [...new Set([...which('codes', (word, asked) => word === asked), ...which('words', starts), ...which('codes', starts)])]
        .slice(0, AIRPORT_SEARCH.results).map((row) => row.airport);
    },
  };
}
