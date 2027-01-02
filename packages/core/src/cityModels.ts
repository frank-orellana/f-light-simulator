// Cities whose own 3D model of their buildings is open: tiles on the shared Web Mercator z14 grid
// (places/tiles/city/14/x/y.bin), a layer apart from the OpenStreetMap buildings, which the game
// leaves out where a tile's `cover` says that the city's model stands.
//
// Format FLCM v3 (little-endian):
//   0..3   ASCII "FLCM"
//   4..5   uint16 version (3)
//   6..7   uint16 building count
//   8..    COVER x COVER bits, rows from the south, each from the west: where buildings stand
//   then for each building:
//     uint16 u, v (0..65535 -> 0..1 of the tile), uint16 height (0.1 m), uint8 facade,
//     uint8 1: its corners are above the sea, not the ground (a bridge),
//     uint8 wall r, g, b, uint8 roof r, g, b, uint16 corners, uint16 faces,
//     uint16 how many of them are large, uint16 how many are its own: the rest are what stands for it far away
//     corners: int16 x, y, z (UNIT) from (u, v) on the ground
//     faces: uint16 triangles, uint16 start, uint16 length (0.03 m), then uint16 corner x 3 a triangle
import { geoToLocal, type Area, type GeoPoint } from './map.ts';
import { MAX_TERRAIN_ZOOM, type DetailZone, type TileKey } from './worldTiles.ts';
import { tileBounds } from './worldTiles.ts';

/** The kinds of wall the game can draw (its facades.ts has each one's look). In files by place in this list. concrete: poured, with no windows, such as a dam or a bridge's piers;
 * lanes: a bridge's road, with dashed white lines between its lanes on top;
 * plain: all else without windows, dressed stone and painted steel too. */
export const FACADES = ['plain', 'boards', 'brick', 'office', 'glass', 'hall', 'decks', 'strips', 'concrete', 'lanes'] as const;
export type Facade = (typeof FACADES)[number];

export type CityId = 'boston' | 'washington' | 'zurich' | 'sanfrancisco' | 'hooverdam';
/** Where there are cities' models: tiles are asked for only there. */
export const CITIES: readonly {
  id: CityId; south: number; north: number; west: number; east: number;
  /** Its middle, where the ground's photo is sharp too (z16, 0.9 m a pixel); radius in m. */
  centre: { lat: number; lon: number; radius: number };
  /** Places outside its middle that one flies close to, and the finest photo there: z15 is 1.9 m a pixel, z16 0.9 m, z17 0.5 m. */
  spots?: readonly { lat: number; lon: number; radius: number; zoom: number }[];
  /** Its models are made out of a laser scan, which may have only part of a building. */
  scanned?: true;
}[] = [
  { id: 'boston', south: 42.228, north: 42.4, west: -71.192, east: -70.985, centre: { lat: 42.356, lon: -71.062, radius: 2500 } },
  { id: 'washington', south: 38.79, north: 38.996, west: -77.12, east: -76.909, centre: { lat: 38.8893, lon: -77.03, radius: 2500 } },
  { id: 'zurich', south: 47.33, north: 47.5, west: 8.45, east: 8.62, centre: { lat: 47.373, lon: 8.542, radius: 2500 } },
  // Its airport too, what lies between, and the Bay Bridge to Oakland's shore.
  { id: 'sanfrancisco', scanned: true, south: 37.596, north: 37.834, west: -122.516, east: -122.327, centre: { lat: 37.791, lon: -122.406, radius: 2500 }, spots: [
    { lat: 37.8076, lon: -122.4757, radius: 900, zoom: 15 }, // the Golden Gate's south end
    { lat: 37.8076, lon: -122.4757, radius: 350, zoom: 17 }, // its toll plaza
    { lat: 37.8326, lon: -122.4811, radius: 100, zoom: 14 }, // its north end: the road meets ground levelled for it, which z13 (30 m) cannot hold
    { lat: 37.804, lon: -122.465, radius: 150, zoom: 17 }, // Crissy Field, where drones and RC start
    { lat: 37.8267, lon: -122.423, radius: 350, zoom: 17 }, // Alcatraz
  ] },
  // No city: the dam, made by hand, in one tile.
  { id: 'hooverdam', south: 36.01, north: 36.022, west: -114.746, east: -114.731, centre: { lat: 36.0153, lon: -114.7384, radius: 2500 } },
];
/**
 * The middles of the cities within reach (m) of a map's origin, and their spots, in its frame. A middle further
 * out than the map's own ground (own, half its side) is on the world's tiles, whose photo is as fine as their
 * ground can be; a spot, small, has its photo as fine as it says.
 */
export function cityZones(origin: GeoPoint, reach: number, own = reach): DetailZone[] {
  return CITIES.flatMap(({ id, centre, spots = [] }) => [{ ...centre, zoom: 0 }, ...spots].flatMap(({ lat, lon, radius, zoom }) => {
    const [x, z] = geoToLocal(origin, lat, lon);
    return Math.hypot(x, z) < reach ? [{ name: id, x, z, radius, maxZoom: zoom || (isWithin(x, z, own) ? 16 : MAX_TERRAIN_ZOOM) }] : [];
  }));
}
/** Whether a place is on a map's own ground (own: half its side, m). */
export const isWithin = (x: number, z: number, own: number) => Math.max(Math.abs(x), Math.abs(z)) < own;
/** How far past its city's edge one flies, m. */
const PAST_CITY = 2000;
/** The ground of the city that a map belongs to, in the map's frame: the one its origin is in. */
export function cityArea(origin: GeoPoint): Area | undefined {
  const c = CITIES.find((c) => origin.lat > c.south && origin.lat < c.north && origin.lon > c.west && origin.lon < c.east);
  if (!c) return undefined;
  const [x0, z0] = geoToLocal(origin, c.south, c.west), [x1, z1] = geoToLocal(origin, c.north, c.east);
  return { x0: x0 - PAST_CITY, x1: x1 + PAST_CITY, z0: z0 - PAST_CITY, z1: z1 + PAST_CITY };
}
/** The city whose model a tile holds, if any. */
export const cityOf = (tile: TileKey): CityId | undefined => cityAt(tile)?.id;
/** Whether the models in a tile are made out of a laser scan. */
export const isScanned = (tile: TileKey) => !!cityAt(tile)?.scanned;
function cityAt(tile: TileKey) {
  const t = tileBounds(tile);
  return CITIES.find((c) => c.west < t.east && c.east > t.west && c.south < t.north && c.north > t.south);
}

const MAGIC = 0x4d434c46; // "FLCM" in little-endian
/** The format's number: also in the tiles' addresses. */
export const CITY_MODELS_VERSION = 3;
/** Cells of the cover along each side of a tile: about 4 m each. */
export const COVER = 448;
const COVER_BYTES = COVER * COVER / 8, HEADER_BYTES = 8 + COVER_BYTES, BUILDING_BYTES = 22;
const UNIT = 0.02, ALONG = 0.03;

/** A flat face: its triangles, and for a wall where on it windows are counted from. */
export interface CityFace {
  /** Corners, three a triangle, wound as the game's (clockwise from outside, z forward). */
  corners: ArrayLike<number>;
  /** How far along its wall it starts, and how long that is, m: a round wall is many faces. */
  start: number;
  length: number;
}
export interface CityBuilding {
  u: number;
  v: number;
  /** The roof's top above the ground, m. */
  tall: number;
  facade: Facade;
  /** 0..255. */
  wall: readonly [number, number, number];
  roof: readonly [number, number, number];
  /** Its corners' heights are above the sea, not the ground: a bridge. */
  sea?: boolean;
  /** x, y, z of each corner, m: from (u, v), y up from the ground. */
  points: ArrayLike<number>;
  /** Its own, the large ones first (the rest only shows from near); then the simpler shape that stands for it far away. All large: it is that shape itself, as in a place's skyline. */
  faces: CityFace[];
  large: number;
  own: number;
}
export interface CityTile { cover: Uint8Array; buildings: CityBuilding[] }

/** Taller than this (m), a building shows from kilometres away: the skyline, streamed or in a place's own file (geodata place/skyline.ts). */
export const LANDMARK = 60;

export const emptyCover = () => new Uint8Array(COVER_BYTES);
const cell = (u: number, v: number) => {
  const x = Math.floor(u * COVER), y = Math.floor(v * COVER);
  return x < 0 || y < 0 || x >= COVER || y >= COVER ? -1 : y * COVER + x;
};
/** Marks (u, v), 0..1 of the tile, as built on. */
export function setCover(cover: Uint8Array, u: number, v: number) {
  const n = cell(u, v);
  if (n >= 0) cover[n >> 3] |= 1 << (n & 7);
}
export function covered(cover: Uint8Array, u: number, v: number): boolean {
  const n = cell(u, v);
  return n >= 0 && (cover[n >> 3] & (1 << (n & 7))) !== 0;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));

export function encodeCityTile({ cover, buildings }: CityTile): Uint8Array {
  let size = HEADER_BYTES;
  for (const b of buildings) {
    if (b.points.length / 3 > 65535 || b.faces.length > 65535) throw new Error('FLCM: a building is too large');
    size += BUILDING_BYTES + b.points.length * 2;
    for (const f of b.faces) size += 6 + f.corners.length * 2;
  }
  const out = new Uint8Array(size), view = new DataView(out.buffer);
  let at = 0;
  const u8 = (v: number) => { view.setUint8(at, v); at += 1; };
  const u16 = (v: number) => { view.setUint16(at, clamp(v, 0, 65535), true); at += 2; };
  view.setUint32(0, MAGIC, true);
  at = 4;
  u16(CITY_MODELS_VERSION);
  u16(buildings.length);
  out.set(cover, at);
  at += COVER_BYTES;
  for (const b of buildings) {
    u16(b.u * 65535);
    u16(b.v * 65535);
    u16(b.tall * 10);
    u8(FACADES.indexOf(b.facade));
    u8(b.sea ? 1 : 0); // a whole byte, so that all the rest lies on even ones
    for (const c of [...b.wall, ...b.roof]) u8(clamp(c, 0, 255));
    u16(b.points.length / 3);
    u16(b.faces.length);
    u16(b.large);
    u16(b.own);
    for (let i = 0; i < b.points.length; i++, at += 2) view.setInt16(at, clamp(b.points[i] / UNIT, -32767, 32767), true);
    for (const f of b.faces) {
      u16(f.corners.length / 3);
      u16(f.start / ALONG);
      u16(f.length / ALONG);
      for (let i = 0; i < f.corners.length; i++) u16(f.corners[i]);
    }
  }
  return out;
}

/** Whether a file is in the format of today. */
export const isCityTile = (bytes: Uint8Array): boolean => {
  if (bytes.byteLength < HEADER_BYTES) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getUint32(0, true) === MAGIC && view.getUint16(4, true) === CITY_MODELS_VERSION;
};

/** The faces' corners stay in the buffer: a tile has a hundred thousand of them. */
export function decodeCityTile(buffer: ArrayBuffer | Uint8Array): CityTile {
  const steps = decodingCityTile(buffer);
  for (;;) { const { done, value } = steps.next(); if (done) return value; }
}

/** The same some buildings at a time: a dense tile in one holds a phone's frame. */
export function* decodingCityTile(buffer: ArrayBuffer | Uint8Array): Generator<void, CityTile> {
  const given = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const bytes = given.byteOffset % 2 ? given.slice() : given;
  if (!isCityTile(bytes)) throw new Error('FLCM: not a city tile of this version');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 6;
  // As little-endian as the file: every device the game runs on is.
  const words = new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1), signed = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1);
  const u8 = () => view.getUint8(at++);
  const u16 = () => { at += 2; return words[(at >> 1) - 1]; };
  // Past the end a word is no number, and a building of thousands of them was made all the same.
  const need = (more: number) => { if (at + more > bytes.byteLength) throw new Error('FLCM: cut off'); };
  const count = u16();
  const cover = bytes.slice(at, at + COVER_BYTES);
  at += COVER_BYTES;
  const buildings: CityBuilding[] = [];
  const read = () => {
    need(BUILDING_BYTES);
    const u = u16() / 65535, v = u16() / 65535, tall = u16() / 10, facade = FACADES[u8()] ?? 'plain', sea = u8() === 1;
    const wall = [u8(), u8(), u8()] as const, roof = [u8(), u8(), u8()] as const;
    const corners = u16(), faceCount = u16(), large = u16(), own = u16();
    need(6 * corners + 6 * faceCount);
    const points = new Float32Array(corners * 3);
    for (let i = 0; i < points.length; i++, at += 2) points[i] = signed[at >> 1] * UNIT;
    const faces: CityFace[] = [];
    for (let f = 0; f < faceCount; f++) {
      need(6);
      const size = u16() * 3, start = u16() * ALONG, length = u16() * ALONG, from = at >> 1;
      need(2 * size);
      for (let i = from; i < from + size; i++) if (words[i] >= corners) throw new Error('FLCM: a face without its corner');
      faces.push({ corners: words.subarray(from, from + size), start, length });
      at += 2 * size;
    }
    buildings.push({ u, v, tall, facade, sea, wall, roof, points, faces, large, own });
  };
  for (let n = 0; n < count; n++) {
    read();
    if (n % 32 === 31) yield;
  }
  return { cover, buildings };
}

/**
 * Makes a tile's bridges as long as the map has the ground: its metres are those of its origin's latitude (geoToLocal), 2.4 m in a
 * kilometre off 20 km from there, and the lengths of a bridge, each placed by itself, would stand that much apart or in one another.
 */
export function fitBridges({ buildings }: CityTile, tile: TileKey, origin: GeoPoint) {
  const { south, north } = tileBounds(tile), own = { ...origin, lat: (south + north) / 2 }, metres = (o: GeoPoint) => geoToLocal(o, o.lat + 1, o.lon + 1);
  const [e, n] = metres(origin), [ownE, ownN] = metres(own), by = [e / ownE, 1, n / ownN];
  for (const b of buildings) if (b.sea) b.points = Float32Array.from(b.points, (v, i) => v * by[i % 3]);
}
