// The search for any place in the world: today its airports, later sights and others too. The API server keeps
// them and answers with the best few (GET /v1/places?q=), so nobody downloads the list; Geodata makes it (airportList.ts).
import type { BasicAirportSpec } from './place.ts';

/** One airport of the list, with what it is found by. */
export interface ListedAirport { codes: string[]; airport: BasicAirportSpec }
/** version: a new one for each change. airports: the most important first, as they are found. */
export interface AirportList { version: string; airports: ListedAirport[] }

/** What a search says of a place; the rest of it is at GET /v1/places/<kind>/<slug> (an airport: BasicAirportSpec). */
export interface FoundPlace { kind: 'airport'; slug: string; code: string; name: string; city?: string; country?: string; runways: number }

/** What a search answers at most, and the text it takes. */
export const PLACE_SEARCH = { results: 15, minLength: 2, maxLength: 64 };

/** The words of a text, as the index has them: letters and digits, whatever the case or accents ("AB-12" is two). */
export const placeWords = (text: string): string[] =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** The words of a search. */
export const searchWords = (query: string): string[] => placeWords(query.slice(0, PLACE_SEARCH.maxLength)).slice(0, 8);
