// Photos asked for by a saved search: Microsoft's Planetary Computer serves one year of NAIP as map tiles under the id
// of a search registered there, which ends a day later (HTTP 410 from then on). So a source's address says what the
// search is, {naip:az-2019} or {naip:ut-2011,az-2017} (the first lies on top, the other goes on where it ends), and the
// id is registered when it is needed and kept in the build cache until shortly before its end. docs/SIGHTS.md, "Choosing a photo's year".
import { join } from 'node:path';
import { keepFile, keptFile } from '../keepFile.ts';
import { BUILD_CACHE } from '../paths.ts';

const REGISTER = 'https://planetarycomputer.microsoft.com/api/data/v1/mosaic/register';
const IN_ADDRESS = /\{naip:([a-z]{2}-\d{4}(?:,[a-z]{2}-\d{4})*)\}/;
/** ms: an id is let go this long before its end, and registering is left alone this long after it failed. */
const BEFORE_END = 10 * 60_000, AFTER_FAILURE = 10 * 60_000, LONGEST = 20_000;

interface Kept { id: string; made: number; ends?: number }

/** The search for these flights, as the service takes it. */
function bodyOf(what: string) {
  const flights = what.split(',').map((f) => f.split('-') as [state: string, year: string]), years = flights.map(([, year]) => Number(year));
  const is = (property: string, value: string) => ({ op: '=', args: [{ property }, value] });
  const ofFlight = ([state, year]: [string, string]) => [is('naip:year', year), is('naip:state', state)];
  const direction = years.every((y, i) => !i || y > years[i - 1]) ? 'asc' : years.every((y, i) => !i || y < years[i - 1]) ? 'desc' : undefined;
  if (!direction) throw new Error(`${what}: the flights must go from the oldest to the newest, or the other way`);
  return {
    'filter-lang': 'cql2-json', collections: ['naip'],
    filter: { op: 'and', args: [is('collection', 'naip'), ...(flights.length === 1 ? ofFlight(flights[0]) : [{ op: 'or', args: flights.map((f) => ({ op: 'and', args: ofFlight(f) })) }])] },
    ...(flights.length > 1 && { sortby: [{ field: 'naip:year', direction }] }),
  };
}

/** Whether a source's address has a search to fill in. */
export const isSearched = (url: string) => IN_ADDRESS.test(url);

/** failed: when a search may be registered again. An id another process (a lane, a build) kept meanwhile is used at once. */
const making = new Map<string, Promise<string | undefined>>(), failed = new Map<string, number>();
const fileOf = (what: string) => join(BUILD_CACHE, 'photo-searches', `${what}.json`);

async function register(source: string, what: string): Promise<string | undefined> {
  try {
    const response = await fetch(REGISTER, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'geodata photo search' }, body: JSON.stringify(bodyOf(what)), signal: AbortSignal.timeout(LONGEST),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { searchid: id } = await response.json() as { searchid?: string };
    if (!id) throw new Error('no search id in the answer');
    const ends = Number(/^\w+\.(\d{10})\./.exec(id)?.[1]) * 1000 || undefined;
    keepFile(fileOf(what), JSON.stringify({ id, made: Date.now(), ends } satisfies Kept));
    return id;
  } catch (err) {
    failed.set(what, Date.now() + AFTER_FAILURE);
    console.warn(`${source}: its photo search could not be registered (${err instanceof Error ? err.message : String(err)}); no new photos of it for ${AFTER_FAILURE / 60_000} minutes`);
    return undefined;
  }
}

/** The search's id, registered if there is none or it ends; gone: one that was just refused. All who ask at once share one registration. */
function idOf(source: string, what: string, gone?: string): Promise<string | undefined> {
  const under = making.get(what);
  if (under) return under;
  const text = keptFile(fileOf(what))?.toString(), kept = text ? JSON.parse(text) as Kept : undefined, now = Date.now();
  if (kept && kept.id !== gone && (!kept.ends || kept.ends - BEFORE_END > now)) return Promise.resolve(kept.id);
  if ((failed.get(what) ?? 0) > now) return Promise.resolve(undefined);
  const one = register(source, what).finally(() => making.delete(what));
  making.set(what, one);
  return one;
}

/**
 * Fetches a tile of a source: addressOf makes its address from the source's, whose search is filled in first. A search that
 * has ended is registered anew, once; without one the answer is 410, as the service's own.
 */
export async function fetchPhotoTile(source: string, url: string, addressOf: (url: string) => string, init?: RequestInit): Promise<Response> {
  const what = IN_ADDRESS.exec(url)?.[1];
  if (!what) return fetch(addressOf(url), init);
  let gone: string | undefined;
  for (;;) {
    const id = await idOf(source, what, gone);
    if (!id) return new Response(null, { status: 410 });
    const response = await fetch(addressOf(url.replace(IN_ADDRESS, id)), init);
    if (response.status !== 410) return response;
    if (gone) {
      if ((failed.get(what) ?? 0) <= Date.now()) console.warn(`${source}: its photo search was registered anew, and refused again (HTTP 410); not registered again for ${AFTER_FAILURE / 60_000} minutes`);
      failed.set(what, Date.now() + AFTER_FAILURE);
      return response;
    }
    gone = id;
  }
}
