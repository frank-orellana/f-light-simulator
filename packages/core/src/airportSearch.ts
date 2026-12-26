// The search for any airport in the world. The API server keeps the airports and answers with the best few
// (GET /v1/airports?q=), so nobody downloads the list; Geodata makes it (airportList.ts).
import type { BasicAirportSpec } from './place.ts';

/** One airport of the list, with what it is found by. */
export interface ListedAirport { codes: string[]; airport: BasicAirportSpec }
/** version: a new one for each change. airports: the most important first, as they are found. */
export interface AirportList { version: string; airports: ListedAirport[] }

/** What a search answers at most, and the text it takes. */
export const AIRPORT_SEARCH = { results: 15, minLength: 2, maxLength: 64 };

/** The words of a search, as the index has them: letters and digits, whatever the case or accents ("AB-12" is two). */
export const searchWords = (query: string): string[] =>
  query.slice(0, AIRPORT_SEARCH.maxLength).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.slice(0, 8) ?? [];
