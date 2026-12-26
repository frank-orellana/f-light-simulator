// Switzerland's own model of its buildings, roofs and overhangs and all (swisstopo swissBUILDINGS3D 3.0,
// free to use with credit), for cityTiles.ts. It comes in map sheets of about 4 x 3 km.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { keepFile } from '../keepFile.ts';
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
const KEPT = 4;
/** Every ledge is in the model: without what is smaller than this, m, half the triangles are left. */
const FINE = 0.5;
/** A building as it is kept: cm on the Swiss map, 9 numbers a triangle. */
interface Kept { id: string; kind?: string; ground: number; corners: Int32Array; west: number; east: number; south: number; north: number }
const sheets = new Map<string, Promise<Kept[]>>();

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
async function short(url: string): Promise<Kept[]> {
  const name = `swiss/buildings/${url.split('/').pop()}`, file = join(BUILD_CACHE, `${name}.bin`);
  if (!existsSync(file)) {
    const all = gmlBuildings(await cached(name, url)).filter((b) => b.triangles.length && !LEFT_OUT.has(b.values.OBJEKTART)).map(keep);
    // The list as JSON after its length, then every corner.
    const list = Buffer.from(JSON.stringify(all.map(({ corners, ...b }) => ({ ...b, corners: corners.length }))).padEnd(4)), pad = Buffer.alloc((4 - list.length % 4) % 4, ' ');
    const head = Buffer.alloc(4);
    head.writeUInt32LE(list.length + pad.length);
    keepFile(file, Buffer.concat([head, list, pad, ...all.map((b) => Buffer.from(b.corners.buffer))]));
  }
  const bytes = new Uint8Array(readFileSync(file)).buffer, long = new DataView(bytes).getUint32(0, true);
  let at = 4 + long;
  return (JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, long))) as (Omit<Kept, 'corners'> & { corners: number })[]).map((b) => {
    const corners = new Int32Array(bytes, at, b.corners);
    at += corners.byteLength;
    return { ...b, corners };
  });
}

function sheet(url: string): Promise<Kept[]> {
  const read = sheets.get(url) ?? short(url);
  sheets.delete(url); // the last used last
  sheets.set(url, read);
  for (const old of sheets.keys()) if (sheets.size > KEPT) sheets.delete(old);
  return read;
}

const span = (v: ArrayLike<number>, k: number) => { let low = Infinity, high = -Infinity; for (let i = k; i < v.length; i += 3) { low = Math.min(low, v[i]); high = Math.max(high, v[i]); } return [low, high] as const; };

function keep({ id, values, triangles }: GmlBuilding): Kept {
  const corners = Int32Array.from(triangles.flat(), (v) => Math.round(v * 100)), [w, e] = span(corners, 0), [s, n] = span(corners, 1), [low, high] = span(corners, 2);
  const from = fromLv95(w / 100, s / 100), to = fromLv95(e / 100, n / 100);
  // Where the ground is: said outright, or for an open roof by its height over it.
  const ground = +values.GELAENDEPUNKT || (values.citygml_measured_height ? high / 100 - +values.citygml_measured_height : low / 100);
  return { id, kind: values.OBJEKTART, ground, corners, west: from.lon, south: from.lat, east: to.lon, north: to.lat };
}

function placed({ id, kind, ground, corners }: Kept): CityPart {
  const [w, e] = span(corners, 0), [s, n] = span(corners, 1), x0 = (w + e) / 200, z0 = (s + n) / 200;
  // Map metres are not quite the earth's, nor is the map's north: a building's own middle is right, and that much of it is the same to a mm.
  const centre = { ...fromLv95(x0, z0), elevation: 0 }, away = (x: number, z: number) => { const { lat, lon } = fromLv95(x0 + x, z0 + z); return geoToLocal(centre, lat, lon); };
  const toEast = away(100, 0), toNorth = away(0, 100), ids = new Map<string, number>(), points: [number, number, number][] = [], triangles: [number, number, number][] = [];
  const corner = (i: number) => {
    const key = `${corners[i]},${corners[i + 1]},${corners[i + 2]}`;
    let k = ids.get(key);
    if (k === undefined) {
      const x = (corners[i] / 100 - x0) / 100, z = (corners[i + 1] / 100 - z0) / 100;
      ids.set(key, k = points.length);
      points.push([x * toEast[0] + z * toNorth[0], corners[i + 2] / 100 - ground, x * toEast[1] + z * toNorth[1]]);
    }
    return k;
  };
  for (let i = 0; i < corners.length; i += 9) {
    const [a, b, c] = [corner(i), corner(i + 3), corner(i + 6)];
    if (a !== b && b !== c && a !== c) triangles.push([a, b, c]);
  }
  return { solid: { points, triangles }, centre, lot: numberOf(id), look: (tall, area, lot) => swissWalls(kind, tall, area, lot), fine: FINE };
}

/** The buildings that a tile meets (a CityReader). */
export async function* swissParts(tile: TileKey): AsyncGenerator<CityPart> {
  const b = tileBounds(tile), given = new Set<string>(); // what stands over a sheet's edge may be in both
  for (const url of await sheetsOf(tile)) for (const p of await sheet(url)) {
    if (p.west > b.east || p.east < b.west || p.south > b.north || p.north < b.south || given.has(p.id)) continue;
    given.add(p.id);
    yield placed(p);
  }
}
