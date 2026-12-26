// The world's places to search, in two files made by scripts/loadPlaces.ts: an index of them, held in memory and
// searched there, and all that is known of each, of which only the part asked for is read. They lie wherever
// Files says: a bucket (d1/r2Files.ts) or memory in tests.
import { PLACE_SEARCH, placeWords, type AirportList, type FoundPlace } from '@f-light/core/placeSearch';

/** Named files that are only read here; undefined: there is none. */
export interface Files {
  text(name: string): Promise<string | undefined>;
  /** Bytes, not characters. */
  range(name: string, offset: number, length: number): Promise<string | undefined>;
}

export interface PlaceStore {
  /** The best matches: that code, then every word in its name or city, then codes that start so; undefined: no list is loaded. */
  search(words: string[]): Promise<FoundPlace[] | undefined>;
  /** All that is known of one, as JSON. */
  details(kind: string, slug: string): Promise<string | undefined>;
}

/** Which files count, in CURRENT. before: the last ones, still there for a server that has not looked since. */
export interface CurrentPlaces { version: string; before?: string }
export const CURRENT = 'current.json';
/** Raised when placeFiles changes, so that the same list is put in again. */
export const FILES_FORMAT = 2;
export const placeFileNames = (version: string) => ({ index: `${version}-index.txt`, details: `${version}-details.txt` });

/** What to show of a place. After its ID: where its details are. */
type Card = [id: string, offset: number, length: number, place: Omit<FoundPlace, 'kind' | 'slug'>];

/**
 * The two files. The index: a line of words per place, an empty line, and a line per place with its Card as JSON,
 * apart so that a search reads only the words. Those are " =kbos =bos  general edward logan boston", a tab and
 * where its card starts: a whole code is found as "=kbos ", the start of one as "=kb", the start of a word as
 * " bost". In the list's order, the most important first.
 */
export function placeFiles({ airports }: AirportList): { index: string; details: string } {
  const words: string[] = [], cards: string[] = [], details: string[] = [], bytes = new TextEncoder();
  let offset = 0, cardAt = 0;
  for (const { codes, airport } of airports) {
    const { slug, code, name, city, country, runways } = airport;
    const all = JSON.stringify(airport), { length } = bytes.encode(all);
    const card = `${JSON.stringify([`airport/${slug}`, offset, length, { code, name, city, country, runways: runways.length }] satisfies Card)}\n`;
    words.push(`${placeWords(codes.join(' ')).map((w) => ` =${w}`).join('')}  ${placeWords(`${name} ${city ?? ''}`).join(' ')}\t${cardAt}\n`);
    cards.push(card);
    cardAt += card.length;
    details.push(all, '\n');
    offset += length + 1;
  }
  return { index: `${words.join('')}\n${cards.join('')}`, details: details.join('') };
}

interface Index { version: string; words: string; cards: string }

const cardAt = (cards: string, at: number) => JSON.parse(cards.slice(at, cards.indexOf('\n', at))) as Card;

/** The cards of the places that have all of these, at most `most`, in order. Looks for the longest first: the rarest, mostly. */
function find({ words, cards }: Index, asked: string[], most: number): Card[] {
  const [first, ...rest] = [...asked].sort((a, b) => b.length - a.length), found: Card[] = [];
  for (let at = words.indexOf(first); at >= 0 && found.length < most;) {
    const tab = words.indexOf('\t', at), end = words.indexOf('\n', tab), line = words.slice(words.lastIndexOf('\n', at) + 1, tab);
    if (rest.every((word) => line.includes(word))) found.push(cardAt(cards, Number(words.slice(tab + 1, end))));
    at = words.indexOf(first, end);
  }
  return found;
}

/** A new list is looked for this often. */
const LOOK_MS = 5 * 60_000;

export function filePlaceStore(files?: Files, now: () => number = Date.now): PlaceStore {
  let held: Index | undefined, lookedAt = -Infinity;
  // Requests that come while it loads each load it: on Workers one may not wait for another's reading.
  async function load() {
    if (!files || now() - lookedAt < LOOK_MS) return held;
    const text = await files.text(CURRENT), version = text && (JSON.parse(text) as CurrentPlaces).version;
    if (version && version !== held?.version) {
      const index = await files.text(placeFileNames(version).index), middle = index?.indexOf('\n\n') ?? -1;
      if (index && middle >= 0) held = { version, words: index.slice(0, middle + 1), cards: index.slice(middle + 2) };
    }
    if (held) lookedAt = now(); // with none, the next request looks again
    return held;
  }
  return {
    async search(words) {
      const list = await load();
      if (!list) return undefined;
      const { results } = PLACE_SEARCH, found = new Map<string, FoundPlace>();
      for (const asked of [words.map((w) => `=${w} `), words.map((w) => ` ${w}`), words.map((w) => `=${w}`)]) {
        if (found.size >= results) break;
        for (const [id, , , place] of find(list, asked, results)) {
          const [kind, slug] = id.split('/');
          if (found.size < results || found.has(id)) found.set(id, { kind: kind as FoundPlace['kind'], slug, ...place });
        }
      }
      return [...found.values()];
    },
    async details(kind, slug) {
      const list = await load(), at = list?.cards.indexOf(`[${JSON.stringify(`${kind}/${slug}`)},`) ?? -1;
      if (!list || at < 0) return undefined;
      const [, offset, length] = cardAt(list.cards, at);
      return files!.range(placeFileNames(list.version).details, offset, length);
    },
  };
}

/** Files in memory with this list, for tests. */
export function memoryPlaceFiles(list: AirportList, files = new Map<string, string>()): Files & { files: Map<string, string> } {
  const names = placeFileNames(list.version), made = placeFiles(list);
  files.set(names.index, made.index).set(names.details, made.details).set(CURRENT, JSON.stringify({ version: list.version }));
  return {
    files,
    async text(name) { return files.get(name); },
    async range(name, offset, length) {
      const text = files.get(name);
      return text === undefined ? undefined : new TextDecoder().decode(new TextEncoder().encode(text).subarray(offset, offset + length));
    },
  };
}

