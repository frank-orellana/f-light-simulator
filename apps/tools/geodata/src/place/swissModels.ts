// Switzerland's own model of its buildings, roofs and overhangs and all (swisstopo swissBUILDINGS3D 3.0,
// free to use with credit), for cityTiles.ts. It comes in map sheets of about 4 x 3 km.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILD_CACHE } from '../paths.ts';
import { gmlBuildings, type GmlBuilding } from './cityGml.ts';
import { numberOf, type CityPart } from './cityTiles.ts';
import { swissWalls } from './cityWalls.ts';
import { geoToLocal, tileBounds, type TileKey } from './simCore.ts';
import { fromLv95 } from './swissCoordinates.ts';
import { cached } from './tiles.ts';

const SHEETS = 'https://data.geo.admin.ch/api/stac/v0.9/collections/ch.swisstopo.swissbuildings3d_3_0/items';
/** Its kinds that nobody sees from the air, or that do not stand there yet. */
const LEFT_OUT = new Set(['Unterirdisches Gebaeude', 'Gebaeude unsichtbar', 'Im Bau']);
/** Sheets kept in memory: a tile meets up to four, and so does the next. */
const KEPT = 6;
interface Placed { part: CityPart; west: number; east: number; south: number; north: number }
const sheets = new Map<string, Promise<Placed[]>>();

/** The addresses of the sheets that a tile meets, each in its latest edition that comes as CityGML. */
async function sheetsOf(tile: TileKey): Promise<string[]> {
  const b = tileBounds(tile), latest = new Map<string, { year: number; url: string }>();
  const { features } = JSON.parse((await cached(`swiss/buildings/${tile.z}-${tile.x}-${tile.y}.json`, `${SHEETS}?bbox=${[b.west, b.south, b.east, b.north].join()}&limit=100`)).toString()) as {
    features: { id: string; assets: Record<string, { href: string }> }[];
  };
  for (const { id, assets } of features) {
    const [, year, sheet] = /_(\d{4})_(\d+-\d+)$/.exec(id) ?? [], url = Object.values(assets).find((a) => a.href.endsWith('.citygml.zip'))?.href;
    if (url && +year > (latest.get(sheet)?.year ?? 0)) latest.set(sheet, { year: +year, url });
  }
  return [...latest.values()].map((s) => s.url);
}

/** What is used of a sheet, kept beside its zip: a city's takes half a minute to unpack, this a second. */
async function short(url: string): Promise<GmlBuilding[]> {
  const name = `swiss/buildings/${url.split('/').pop()}`, file = join(BUILD_CACHE, `${name}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as GmlBuilding[];
  const all = gmlBuildings(await cached(name, url)).map(({ id, values: { OBJEKTART, GELAENDEPUNKT, citygml_measured_height }, triangles }) => ({
    id, values: JSON.parse(JSON.stringify({ OBJEKTART, GELAENDEPUNKT, citygml_measured_height })) as Record<string, string>, triangles: triangles.map((t) => t.map((v) => Math.round(v * 100) / 100)),
  }));
  writeFileSync(file, JSON.stringify(all));
  return all;
}

function sheet(url: string): Promise<Placed[]> {
  let read = sheets.get(url);
  if (read) sheets.delete(url); // the last used last
  else read = short(url).then((all) => all.flatMap(placed));
  sheets.set(url, read);
  for (const old of sheets.keys()) if (sheets.size > KEPT) sheets.delete(old);
  return read;
}

function placed({ id, values, triangles: from }: GmlBuilding): Placed[] {
  const kind = values.OBJEKTART;
  if (!from.length || LEFT_OUT.has(kind)) return [];
  const [w, e, s, n, low, high] = from.reduce((b, t) => {
    for (let i = 0; i < 9; i += 3) b = [Math.min(b[0], t[i]), Math.max(b[1], t[i]), Math.min(b[2], t[i + 1]), Math.max(b[3], t[i + 1]), Math.min(b[4], t[i + 2]), Math.max(b[5], t[i + 2])];
    return b;
  }, [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity]);
  // Where the ground is: said outright, or for an open roof by its height over it.
  const ground = +values.GELAENDEPUNKT || (values.citygml_measured_height ? high - +values.citygml_measured_height : low);
  // Map metres are not quite the earth's, nor is the map's north: a building's own middle is right, and that much of it is the same to a mm.
  const centre = { ...fromLv95((w + e) / 2, (s + n) / 2), elevation: 0 }, toEast = geoToLocal(centre, ...at(fromLv95((w + e) / 2 + 100, (s + n) / 2))), toNorth = geoToLocal(centre, ...at(fromLv95((w + e) / 2, (s + n) / 2 + 100)));
  const ids = new Map<string, number>(), points: [number, number, number][] = [], triangles: [number, number, number][] = [];
  for (const t of from) {
    const [a, b, c] = [0, 3, 6].map((i) => {
      const key = `${t[i].toFixed(2)},${t[i + 1].toFixed(2)},${t[i + 2].toFixed(2)}`;
      let k = ids.get(key);
      if (k === undefined) {
        const x = (t[i] - (w + e) / 2) / 100, z = (t[i + 1] - (s + n) / 2) / 100;
        ids.set(key, k = points.length);
        points.push([x * toEast[0] + z * toNorth[0], t[i + 2] - ground, x * toEast[1] + z * toNorth[1]]);
      }
      return k;
    });
    if (a !== b && b !== c && a !== c) triangles.push([a, b, c]);
  }
  const from0 = fromLv95(w, s), to = fromLv95(e, n);
  return [{ part: { solid: { points, triangles }, centre, lot: numberOf(id), look: (tall, area, lot) => swissWalls(kind, tall, area, lot) }, west: from0.lon, south: from0.lat, east: to.lon, north: to.lat }];
}
const at = ({ lat, lon }: { lat: number; lon: number }) => [lat, lon] as const;

/** The buildings that a tile meets (a CityReader). */
export async function* swissParts(tile: TileKey): AsyncGenerator<CityPart> {
  const b = tileBounds(tile);
  // Sheets keep whole what stands over their edge: it may be in both.
  const given = new Set<number>();
  for (const url of await sheetsOf(tile)) for (const p of await sheet(url)) {
    if (p.west > b.east || p.east < b.west || p.south > b.north || p.north < b.south || given.has(p.part.lot)) continue;
    given.add(p.part.lot);
    yield p.part;
  }
}
