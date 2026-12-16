// Landmarks from Wikidata (CC0) through its SPARQL endpoint: peaks, canyons, bridges, towers,
// dams, parks and lighthouses, with their elevation, height and length where Wikidata has them.
// Queries are built and answers read here; landmarks.ts sends them. One query per kind keeps each
// small enough for the endpoint's time limit.
import { num, validPoint, type LandmarkRow } from './store.ts';

export const WIKIDATA_SOURCE = 'world-wikidata';
export const WIKIDATA_ENDPOINT = 'https://query.wikidata.org/sparql';

/** Our kinds and the Wikidata classes (instance of, P31) that count as each. */
export const WIKIDATA_KINDS: Record<string, readonly string[]> = {
  mountain: ['Q8502'], // mountain
  canyon: ['Q150784'], // canyon
  bridge: ['Q12280'], // bridge
  tower: ['Q12518', 'Q11303'], // tower, skyscraper
  dam: ['Q12323'], // dam
  park: ['Q46169'], // national park
  lighthouse: ['Q39715'], // lighthouse
};

/** Where to look: a country (its Wikidata item, 'Q30' the US), or a [west, south, east, north] box. */
export type WikidataArea = { country: string } | { bbox: [number, number, number, number] };

const QID = /^Q\d+$/;

/** The SPARQL query for one kind's landmarks in an area, at most limit of them. */
export function wikidataQuery(kind: string, area: WikidataArea, limit = 5000): string {
  const classes = WIKIDATA_KINDS[kind];
  if (!classes) throw new Error(`wikidata: unknown kind '${kind}' (${Object.keys(WIKIDATA_KINDS).join(', ')})`);
  if (!(Number.isInteger(limit) && limit > 0)) throw new Error(`wikidata: limit ${limit}`);
  let where: string;
  if ('country' in area) {
    if (!QID.test(area.country)) throw new Error(`wikidata: country '${area.country}' is not an item id like Q30`);
    where = `  ?item wdt:P625 ?coord; wdt:P17 wd:${area.country}.`;
  } else {
    const [w, s, e, n] = area.bbox;
    if (![w, s, e, n].every(Number.isFinite) || w >= e || s >= n) throw new Error(`wikidata: bbox ${area.bbox.join(',')}`);
    where = [
      '  SERVICE wikibase:box {',
      '    ?item wdt:P625 ?coord.',
      `    bd:serviceParam wikibase:cornerSouthWest "Point(${w} ${s})"^^geo:wktLiteral.`,
      `    bd:serviceParam wikibase:cornerNorthEast "Point(${e} ${n})"^^geo:wktLiteral.`,
      '  }',
    ].join('\n');
  }
  // psn: values normalised to SI units (metres, square metres), whatever unit they were entered in.
  return [
    'SELECT ?item ?itemLabel ?coord ?elevation ?height ?length ?area WHERE {',
    `  VALUES ?class { ${classes.map((c) => `wd:${c}`).join(' ')} }`,
    '  ?item wdt:P31 ?class.',
    where,
    '  OPTIONAL { ?item p:P2044/psn:P2044/wikibase:quantityAmount ?elevation. }',
    '  OPTIONAL { ?item p:P2048/psn:P2048/wikibase:quantityAmount ?height. }',
    '  OPTIONAL { ?item p:P2043/psn:P2043/wikibase:quantityAmount ?length. }',
    '  OPTIONAL { ?item p:P2046/psn:P2046/wikibase:quantityAmount ?area. }',
    '  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }',
    '}',
    `LIMIT ${limit}`,
  ].join('\n');
}

interface Binding { [name: string]: { value: string } | undefined }
export interface SparqlResults { results: { bindings: Binding[] } }

/** 'Point(lon lat)' to [lat, lon]; null if it is not one. */
export function parseWktPoint(wkt: string): [number, number] | null {
  const m = /^\s*Point\(\s*(-?[\d.eE+-]+)\s+(-?[\d.eE+-]+)\s*\)\s*$/.exec(wkt);
  if (!m) return null;
  const lon = Number(m[1]), lat = Number(m[2]);
  return validPoint(lat, lon) ? [lat, lon] : null;
}

const round = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);
/** The larger of two measures, either may be missing. */
const larger = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.max(a, b));

/**
 * Landmark rows from a SPARQL answer for one kind: one per item (an item with several values,
 * or several coordinates, comes back on several rows: the first place and the largest measures
 * are kept). Items without an English label or a usable point are left out. size_m, the rough
 * extent: the length, the height, or the side of a square of its area, whichever is largest.
 */
export function landmarksFromSparql(kind: string, json: SparqlResults): LandmarkRow[] {
  const byId = new Map<string, LandmarkRow>();
  for (const b of json.results?.bindings ?? []) {
    const qid = /\/entity\/(Q\d+)$/.exec(b.item?.value ?? '')?.[1];
    const name = b.itemLabel?.value?.trim();
    const point = b.coord ? parseWktPoint(b.coord.value) : null;
    if (!qid || !name || name === qid || !point) continue;
    const elevation = num(b.elevation?.value), height = num(b.height?.value), length = num(b.length?.value);
    const area = num(b.area?.value);
    const side = area !== null && area > 0 ? Math.sqrt(area) : null;
    const id = `wikidata:${qid}`;
    const prev = byId.get(id);
    const row: LandmarkRow = prev ?? {
      id, name, kind, lat: point[0], lon: point[1], size_m: null, elevation_m: null, height_m: null, length_m: null,
    };
    row.elevation_m = round(larger(row.elevation_m, elevation));
    row.height_m = round(larger(row.height_m, height));
    row.length_m = round(larger(row.length_m, length));
    row.size_m = round(larger(row.size_m, larger(larger(length, height), side)));
    byId.set(id, row);
  }
  return [...byId.values()];
}
