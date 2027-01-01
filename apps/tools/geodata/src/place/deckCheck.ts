// Whether the space under a bridge is for the game what it looks like: air that is drawn open must not be
// solid, and a deck must have a top to land on. The question is put to the game's own code (core
// citySolids.ts), so that the answer is the game's. For checkBridges.ts.
import { CitySolids, type WayOut } from '@f-light/core/citySolids';
import { WorldGround } from '@f-light/core/worldTiles';
import { Faces, spread } from './faces.ts';
import { Sight } from './sight.ts';
import { ancestorTile, decodeCityTile, decodeTerrain, localToGeo, MAX_TERRAIN_ZOOM, tileBounds, tileOf, tileRect, type CityBuilding, type GeoPoint, type TileKey } from './simCore.ts';

/** Places on a deck that are looked under are this far apart, m. */
const STEP = 1;
/** Room lower than this is not looked at, m: nothing flies there, at an abutment the ground is that near, and where decks meet it is one's body. */
const ROOM = 2;
/** Faults this near to each other are one, m; the feet of legs stand by themselves. */
const NEAR = 40, NEAR_FEET = 6;
/** Something solid this tall that ends in the air is a leg, m, if it covers as much as that, m², and ends within this of its middle, m: a truss's bars are thinner, a deep deck or an arch longer, and a cross beam has legs on both sides. */
const LEG = { tall: 10, area: 3, wide: 35 };
/** What stands this near to a bridge is looked at with it, m: walls and decks beside it. */
const BESIDE = 20;
/** A building with most of its underside this high over its foot is a footbridge or a roof on legs, m. */
const RAISED = 2;

/** solid: air for the eye, and the game crashes in it; no top: a deck seen from below only, which one falls through; leg: a pier or a tower that ends in the air over the ground or the water. */
export interface DeckFault { kind: 'solid' | 'no top' | 'leg'; lat: number; lon: number; /** The room's lowest and highest point, m from the sea. */ from: number; to: number; /** Seen from above, m². */ area: number; /** Of the solid air, or of the air under a leg, m³. */ room: number }
export interface DeckCheck { /** Of the tops of all the decks looked at, m². */ area: number; faults: DeckFault[] }

interface Stands { of: CityBuilding; x: number; z: number; box: [west: number, south: number, east: number, north: number] }

/** The bridges of a tile, its landmarks, and what else in it has air under it. read: a tile's bytes, if it is there; without the ground's, all of it is at the sea's height. */
export function checkDecks(tile: TileKey, read: (kind: 'city' | 'terrain', tile: TileKey) => Uint8Array | undefined): DeckCheck {
  const b = tileBounds(tile), origin = { lat: (b.south + b.north) / 2, lon: (b.west + b.east) / 2, elevation: 0 };
  const cities = AROUND.flatMap(([i, j]) => {
    const key = { z: tile.z, x: tile.x + i, y: tile.y + j }, bytes = read('city', key);
    if (!bytes) return [];
    const r = tileRect(origin, key), city = decodeCityTile(new Uint8Array(bytes).buffer);
    return { r, city, own: !i && !j, all: city.buildings.map((of): Stands => ({ of, ...placed(of, r.x0 + of.u * (r.x1 - r.x0), r.z0 + of.v * (r.z1 - r.z0)) })) };
  });
  const own = cities.find((c) => c.own)?.all ?? [], places = new Map<string, Stands[]>();
  for (const s of own) if (!s.of.sea) { const place = `${s.of.u},${s.of.v}`, parts = places.get(place); if (parts) parts.push(s); else places.set(place, [s]); }
  // A city's own buildings have a place each. A landmark is many parts in one place, its roof apart from its walls: all of them are looked under, and it is open where one sees out of it.
  const sights = new Map([...places.values()].filter((parts) => parts.length > 1).flatMap((parts) => { const sight = sightOf(parts); return parts.map((s) => [s, sight] as const); }));
  const decks = own.filter((s) => s.of.sea || sights.has(s) || raised(s.of));
  if (!decks.length) return { area: 0, faults: [] };

  const land = landOf(origin, read), footOf = ({ of, x, z }: Stands) => (of.sea ? 0 : land(x, z));
  // What is under a deck may be a house; whether that is open is for the bridges alone, as in a town one looks from anywhere into houses.
  const solids = new CitySolids(), faces = new Faces(), bridges = new Faces(), are = new Set(decks);
  cities.forEach(({ r, city, all }, i) => {
    const near = all.filter(({ box: a }) => decks.some(({ box: d }) => a[0] < d[2] + BESIDE && a[2] > d[0] - BESIDE && a[1] < d[3] + BESIDE && a[3] > d[1] - BESIDE));
    solids.add(`${i}`, { ...city, buildings: near.map((s) => s.of) }, r);
    for (const s of near) for (const to of s.of.sea || are.has(s) ? [faces, bridges] : [faces]) for (let f = 0; f < s.of.own; f++) to.add(s.of.points, s.of.faces[f].corners, s.x, footOf(s), s.z);
  });

  const out: WayOut = { depth: 0, normal: [0, 0, 0] }, spots: Spot[] = [];
  let area = 0;
  const open = (s: Stands, x: number, y: number, z: number) => { const sight = sights.get(s); return sight ? sight.airy([x - s.x, y - footOf(s), z - s.z]) : bridges.open(x, y, z); };
  for (const deck of decks) for (let f = 0; f < deck.of.own; f++) for (const [px, pz, share, py, up] of spread(deck.of.points, deck.of.faces[f].corners, STEP)) {
    const { of } = deck, x = deck.x + px, z = deck.z + pz, y = footOf(deck) + py;
    if (up > 0) area += share;
    const foot = of.sea && up < 0 && faces.under(x, y, z, () => land(x, z));
    if (foot && foot.solid >= LEG.tall && y - foot.from >= ROOM && !faces.reaches(x, y + LEG.tall / 2, z, LEG.wide) && !faces.between(x, y - 1, z, LEG.wide) && !faces.goesOn(x, y, z, LEG.wide)) spots.push({ kind: 'leg', x, z, from: foot.from, to: y, area: share, room: share * (y - foot.from) });
    const bare = faces.bare(x, y, z, up, () => land(x, z));
    if (!bare) continue;
    if (up < 0) { if (y - Math.max(0, land(x, z)) >= ROOM) spots.push({ kind: 'no top', x, z, ...bare, area: share, room: 0 }); }
    else if (bare.to - bare.from >= ROOM && solids.wayOut([x, (bare.from + y) / 2, z], out, land, 0) && open(deck, x, (bare.from + y) / 2, z)) spots.push({ kind: 'solid', x, z, ...bare, area: share, room: share * (y - bare.from) });
  }
  return { area, faults: grouped(spots).filter((g) => g.kind !== 'leg' || g.area >= LEG.area).map(({ x, z, ...fault }) => { const [lat, lon] = localToGeo(origin, x, z); return { ...fault, lat, lon }; }) };
}

function placed({ points: p }: CityBuilding, x: number, z: number): Omit<Stands, 'of'> {
  const box: Stands['box'] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) {
    box[0] = Math.min(box[0], x + p[i]); box[2] = Math.max(box[2], x + p[i]);
    box[1] = Math.min(box[1], z + p[i + 2]); box[3] = Math.max(box[3], z + p[i + 2]);
  }
  return { x, z, box };
}

/** What closes a landmark: the faces of all its parts, from their place. */
const sightOf = (parts: Stands[]) => new Sight(parts.flatMap(({ of: { points: p, faces, own } }) => faces.slice(0, own).flatMap(({ corners }) => {
  const at = (i: number): [number, number, number] => [p[3 * corners[i]], p[3 * corners[i] + 1], p[3 * corners[i] + 2]];
  return Array.from({ length: corners.length / 3 }, (_, i) => [at(3 * i), at(3 * i + 1), at(3 * i + 2)] as const);
})));

/** Whether it stands mostly in the air: a house has eaves, and a passage through it. */
const raised = ({ points, faces, own }: CityBuilding) => {
  let tops = 0, unders = 0;
  for (let f = 0; f < own; f++) for (const [, , area, y, up] of spread(points, faces[f].corners, Infinity)) if (up > 0) tops += area; else if (y > RAISED) unders += area;
  return unders > tops / 2;
};

/** The ground's height, by the finest that is there, as the game shows it from near; read where it is asked for, as decks reach over a tile's edge. */
export function landOf(origin: GeoPoint, read: Parameters<typeof checkDecks>[1]): (x: number, z: number) => number {
  const ground = new WorldGround(origin), asked = new Set<string>();
  return (x, z) => {
    const fine = tileOf(...localToGeo(origin, x, z), MAX_TERRAIN_ZOOM), name = `${fine.x}/${fine.y}`;
    for (let level = MAX_TERRAIN_ZOOM; level >= 9 && !asked.has(name); level--) {
      const at = ancestorTile(fine, level), bytes = read('terrain', at);
      if (!bytes) continue;
      asked.add(name);
      ground.show(at, decodeTerrain(new Uint8Array(bytes).buffer).chunks[0]);
    }
    asked.add(name);
    return ground.heightAt(x, z) ?? 0;
  };
}

const AROUND = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const;
interface Spot { kind: DeckFault['kind']; x: number; z: number; from: number; to: number; area: number; room: number }

/** Those of a kind that are near each other as one, at the middle of the largest of them. */
function grouped(spots: Spot[]): Spot[] {
  const groups: Spot[] = [];
  for (const s of [...spots].sort((a, b) => b.room - a.room || b.area - a.area)) {
    const at = groups.find((g) => g.kind === s.kind && Math.hypot(g.x - s.x, g.z - s.z) < (s.kind === 'leg' ? NEAR_FEET : NEAR));
    if (!at) { groups.push({ ...s }); continue; }
    at.area += s.area;
    at.room += s.room;
    at.from = Math.min(at.from, s.from);
    at.to = Math.max(at.to, s.to);
  }
  return groups;
}
