// The world's airports, to search and fly to: one file on the places server, made by Geodata (airportList.ts) from
// OurAirports and the FAA, which the game gets once and searches itself. As lists rather than objects, and what is near an
// airport as differences from it, so that it stays small.
import type { BasicAirportRunway, BasicAirportRunwayEnd, BasicAirportSpec } from './place.ts';

type Navaid = NonNullable<BasicAirportSpec['navaids']>[number];
/** Degrees, in 1/100,000 (a metre). */
const FINE = 1e5;
/** id, length and width (m), surface, edge lights, both ends' north and east of the airport (1/FINE of a degree), what else an end has. */
type RunwayRow = [string, number | null, number | null, string | null, string | null, (number | null)[], (Partial<BasicAirportRunwayEnd> | 0)[]?];
/** code, its other codes, name, city, country, lat, lon, elevation (m), runways, what else it has. */
type AirportRow = [string, string, string, string, string, number, number, number, RunwayRow[], Partial<BasicAirportSpec>?];
type NavaidRow = [ident: string, name: string, type: string, lat: number, lon: number, mhz: number | 0, khz?: number];
/** airports: the most important first, so that of two as good a match the larger comes first. */
export interface AirportList { airports: AirportRow[]; navaids: NavaidRow[] }

const fixed = (v: number, digits: number) => Number(v.toFixed(digits));

export function packAirport({ code, name, city, country, lat, lon, elevation_m, runways, slug: _slug, navaids: _navaids, ...more }: BasicAirportSpec, others: readonly string[]): AirportRow {
  const at = [fixed(lat, 5), fixed(lon, 5)];
  const rows = runways.map(({ id, length_m, width_m, surface, edgeLights, ends }): RunwayRow => {
    const extras = ends.map(({ id: _id, lat: _lat, lon: _lon, ...rest }) => {
      const has = Object.entries(rest).filter(([, v]) => v !== null && v !== undefined && v !== 0);
      return has.length ? Object.fromEntries(has) : 0;
    });
    const row: RunwayRow = [id, length_m && Math.round(length_m), width_m && Math.round(width_m), surface, edgeLights ?? null,
      ends.flatMap((e) => (e.lat == null || e.lon == null ? [null, null] : [Math.round((e.lat - at[0]) * FINE), Math.round((e.lon - at[1]) * FINE)]))];
    if (extras.some(Boolean)) row.push(extras);
    return row;
  });
  const codes = [...new Set(others.map((c) => c.toUpperCase()))].filter((c) => c && c !== code);
  const row: AirportRow = [code, codes.join(' '), name, city ?? '', country ?? '', at[0], at[1], Math.round(elevation_m), rows];
  if (Object.keys(more).length) row.push(more);
  return row;
}

export function packNavaid({ ident, name, type, lat, lon, mhz, khz }: Navaid): NavaidRow {
  const row: NavaidRow = [ident, name, type, fixed(lat, 4), fixed(lon, 4), mhz ?? 0];
  if (khz) row.push(khz);
  return row;
}

/** The radio aids within reach km, the nearest first. */
function navaidsNear(list: AirportList, lat: number, lon: number, reach = 55, most = 10): Navaid[] {
  const KM = 111.32, east = KM * Math.max(0.1, Math.cos(lat * Math.PI / 180));
  return list.navaids.map((n) => ({ n, far: Math.hypot((n[3] - lat) * KM, (n[4] - lon) * east) })).filter(({ far }) => far <= reach)
    .sort((a, b) => a.far - b.far).slice(0, most)
    .map(({ n: [ident, name, type, y, x, mhz, khz] }) => ({ ident, name, type, lat: y, lon: x, ...(mhz && { mhz }), ...(khz && { khz }) }));
}

function unpack(list: AirportList, [code, , name, city, country, lat, lon, elevation_m, runways, more]: AirportRow): BasicAirportSpec {
  const navaids = navaidsNear(list, lat, lon);
  return {
    code, slug: code.toLowerCase().replace(/[^a-z0-9-]+/g, '-'), name, ...(city && { city }), ...(country && { country }), lat, lon, elevation_m,
    ...more, ...(navaids.length && { navaids }),
    runways: runways.map(([id, length_m, width_m, surface, edgeLights, at, extras]): BasicAirportRunway => ({
      id, length_m, width_m, surface, ...(edgeLights && { edgeLights }),
      ends: id.split('/').map((end, i) => {
        const y = at[i * 2], x = at[i * 2 + 1];
        return { id: end, lat: y == null ? null : lat + y / FINE, lon: x == null ? null : lon + x / FINE, displacedThreshold_m: null, ...(extras?.[i] || {}) };
      }),
    })),
  };
}

/** As typed on any keyboard: "zurich" finds Zürich. */
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** What a list is searched by, made once: its codes, name and city. */
const words = new WeakMap<AirportList, [codes: string[], name: string, city: string][]>();

/** The airports that match best: by code, then by name, then by city. */
export function searchAirports(list: AirportList, query: string, most = 15): BasicAirportSpec[] {
  const q = plain(query.trim());
  if (q.length < 2) return [];
  let all = words.get(list);
  if (!all) words.set(list, all = list.airports.map(([code, others, name, city]) => [plain(others ? `${code} ${others}` : code).split(' '), plain(name), plain(city)]));
  const found: AirportRow[][] = [[], [], [], [], [], []];
  all.forEach(([codes, name, city], i) => {
    const rank = codes[0] === q ? 0 : codes.includes(q) ? 1 : codes.some((c) => c.startsWith(q)) ? 2 : name.startsWith(q) ? 3 : name.includes(q) ? 4 : city.includes(q) ? 5 : -1;
    if (rank >= 0 && found[rank].length < most) found[rank].push(list.airports[i]);
  });
  return found.flat().slice(0, most).map((row) => unpack(list, row));
}
