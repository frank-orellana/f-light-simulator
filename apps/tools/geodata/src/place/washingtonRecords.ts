// What Washington's buildings are finished with and when they were built, by the city's assessor (Office of Tax and
// Revenue, CC BY 4.0), for washingtonModels.ts: read by parcel, never whose it is.
import { bySize, GLASS, PALE, type Look } from './cityWalls.ts';
import { tileBounds, type TileKey } from './simCore.ts';
import { cached } from './tiles.ts';
import { finished, mostSaid, parcelFinder, type Parcel, type Walls } from './wallRecords.ts';

const PROPERTY = 'https://maps2.dcgis.dc.gov/dcgis/rest/services/DCGIS_DATA/Property_and_Land_WebMercator/FeatureServer';
/** Homes, and what is commercial. */
const RECORDS = [25, 23];
/** The pieces of land. */
const PARCELS = 40;

interface Row<A> { attributes: A; geometry?: { rings?: [number, number][][] } }
/** All that a layer answers, page by page. */
async function rows<A>(key: string, layer: number, query: Record<string, string>): Promise<Row<A>[]> {
  const all: Row<A>[] = [];
  for (;;) {
    const ask = new URLSearchParams({ f: 'json', where: '1=1', orderByFields: 'OBJECTID', resultOffset: String(all.length), ...query });
    const page = JSON.parse((await cached(`washington/${key}-${all.length}.json`, `${PROPERTY}/${layer}/query?${ask}`)).toString()) as {
      features?: Row<A>[]; exceededTransferLimit?: boolean; error?: { message: string };
    };
    if (!page.features) throw new Error(`Washington's property layer ${layer}: ${page.error?.message ?? 'no answer'}`);
    all.push(...page.features);
    if (!page.exceededTransferLimit || !page.features.length) return all;
  }
}

/** The same square and lot is written with more spaces or fewer. */
const parcelId = (ssl: string | null) => (ssl ?? '').replace(/\s+/g, ' ').trim();

/** The records' words in those that finishes are known by (wallRecords.ts); '' where they tell nothing. */
export function finishOf(said: string | null): string {
  const text = (said ?? '').trim();
  if (/^(typical|default|no data)$/i.test(text)) return '';
  if (/^(brick|stone)/i.test(text)) return text;
  if (/siding|shingle|board|plywood|log$|alum/i.test(text)) return 'Wood';
  if (/plaster|adobe/i.test(text)) return 'Stucco';
  return text.replace(/^(common|face) (?=brick)/i, '');
}

/** A parcel has one record for each of its buildings, not saying which: the finish that so many of them share counts. Else every museum on the Mall is of brick. */
const AGREED = 0.5;
let walls: Promise<Map<string, Walls>> | undefined;
async function recordedWalls(): Promise<Map<string, Walls>> {
  const all: (Walls & { id: string })[] = [];
  for (const layer of RECORDS) for (const { attributes: { SSL, EXTWALL_D, AYB } } of await rows<{ SSL: string | null; EXTWALL_D: string | null; AYB: number | null }>(`records-2026/${layer}`, layer, { outFields: 'SSL,EXTWALL_D,AYB', returnGeometry: 'false' })) {
    all.push({ id: parcelId(SSL), finish: finishOf(EXTWALL_D), year: AYB ?? 0 });
  }
  return mostSaid(all, AGREED);
}

type Place = readonly [lat: number, lon: number];
/** What the records say of a building on this tile or just over its edge: of the land under the first of these places in it that tells its finish, or else a year. */
export async function washingtonRecords(tile: TileKey): Promise<(places: readonly Place[]) => Walls | undefined> {
  walls ??= recordedWalls();
  walls.catch(() => { walls = undefined; }); // asked for again next time
  const b = tileBounds(tile), room = 0.002, said = await walls;
  const land = await rows<{ SSL: string | null }>(`parcels-2026/${tile.x}-${tile.y}`, PARCELS, {
    outFields: 'SSL', outSR: '4326', geometryPrecision: '6', inSR: '4326', geometryType: 'esriGeometryEnvelope', geometry: [b.west - room, b.south - room, b.east + room, b.north + room].join(),
  });
  const at = parcelFinder(land.map(({ attributes, geometry }): Parcel => ({ id: parcelId(attributes.SSL), rings: geometry?.rings ?? [] })));
  return (places) => {
    const found = places.flatMap(([lat, lon]) => at(lat, lon).flatMap((id) => said.get(id) ?? []));
    return found.find((w) => w.finish) ?? found[0];
  };
}

/**
 * The records have no word for glass: what they call typical, or leave out, is mostly that in a tall building of so late a year
 * (1050 K Street, CityCenter), and in none before.
 */
const GLASS_FROM = 1980, GLASS_TALL = 24;
/** Large buildings near the Mall whose record is wrong, by their number in the city's model, with what they are of: the Federal Aviation Administration, the Dirksen Senate Office Building, the Bureau of Engraving. */
const KNOWN: Readonly<Record<number, string>> = { 81227: 'Concrete', 76244: 'Marble', 81906: 'Stone' };
/** A building's walls: as recorded. Without a record a large one is stone, as most of those are the government's, museums and churches; a small one goes by size. */
export function washingtonWalls(w: Walls | undefined, tall: number, area: number, lot: number): Look {
  const own = finished(KNOWN[lot] ?? w?.finish, tall), late = (w?.year ?? 0) >= GLASS_FROM && tall > GLASS_TALL && lot % 4;
  if (tall < 4 || (!own && tall < 16 && area < 900)) return bySize(tall, area, lot);
  const [facade, colours] = own ?? (late ? ['glass', GLASS] as const : ['office', PALE] as const);
  return { facade, wall: colours[lot % colours.length] };
}
