// What scanBuildings.ts reads and writes (scans/): an airport's buildings from a laser scan.
import { readdirSync, readFileSync } from 'node:fs';
import { loganTower } from './loganTower.ts';
import { geoToLocal, type Facade } from './simCore.ts';
import type { Solid } from './solid.ts';

type Walls = { facade: Facade; wall: [number, number, number] } | { facade?: undefined; wall?: undefined };

export interface ScanPlan {
  name: string;
  /** The scan's folder of Entwine point tiles, with a / at its end (several where they meet: a scan stops at its county's border), or the list of Switzerland's sheets (scanPieces.ts). */
  scan: string | readonly string[];
  credit: string;
  /** The place that metres here are counted from: x east, z north. */
  origin: { lat: number; lon: number };
  area: { west: number; south: number; east: number; north: number };
  /** The finest of the scan's levels that is read, where they are finer than the 0.5 m that is looked for. */
  depth?: number;
  /** Instead: how near to each other its points are to be, m (on a map of the world, so a little less on the ground). */
  spacing?: number;
  /** The scan marks its ground but not its buildings: they are found by what they look like (unmarkedRoofs.ts). */
  unmarked?: true;
  /** Of an unmarked scan: what is narrow and leads nowhere is left out. Not at an airport, where it is passenger bridges. */
  armless?: true;
  /** What is higher than this is not looked at, m from the sea: a bridge over what is to be measured. */
  below?: number;
  /**
   * Instead of buildings, every bridge in the area (scannedDecks.ts): the decks that the scan marks or, if it is `unmarked`, what is highest
   * inside `outlines`, a map (GeoJSON) of bridges. A marked scan leaves those out. arches: what carries a deck, from one end's middle to the other's; suspended: what it hangs from; steel: arches of steel under it;
   * piers: a place on the deck over each that stands farther from the next; elsewhere there is one each 40 m; lower: decks under others;
   * skip: outlines of bridges that are not wanted, as another source has them.
   */
  bridges?: { outlines?: string; unmarked?: true; arches?: Arches[]; suspended?: Suspended[]; steel?: SteelArch[]; piers?: [number, number][]; lower?: LowerDeck[]; skip?: { name: string; outline: [number, number][] }[] };
  /** What is in no outline. Without walls: by size, as a city's. least: the smallest that is taken, m²; houses are left to the open map. roof: as a zone's. */
  rest: { name: string; least?: number; roof?: [number, number, number] } & Walls;
  /** The first outline round a roof says what it is. roof: its colour, where the photo has the sun's glare; deep: a footbridge, m from its roof to its underside; skip: made by hand instead. */
  zones: ({ name: string } & Walls & { outline: [number, number][]; roof?: [number, number, number]; deep?: number; skip?: boolean })[];
  /** Roofs built since the scan. top: as the scan has heights (m from the sea), over what it has lower there. */
  added?: { name: string; top: number; outline: [number, number][] }[];
}
/** A road under another, of which a scan from above has the edge at most: its middle, x east, z north and its height from the sea at each bend, and its width, m. */
export interface LowerDeck { name: string; line: [x: number, z: number, y: number][]; width: number }
export interface Arches {
  name: string;
  from: [number, number]; to: [number, number];
  /** How many; width: across the bridge; pier: between two of them, all m. */
  spans: number; width: number; pier: number;
  /** The height that they spring from, m from the sea, and how far under the road they reach. */
  spring: number; crown: number;
}
/** An arch of two ribs, each a truss, that carries a deck on columns, between two pylons: the scan shows it from the side. All m, heights from the sea. */
export interface SteelArch {
  name: string;
  wall: [number, number, number];
  /** The ribs' ends, in the deck's middle. */
  from: [number, number]; to: [number, number];
  /** From rib to rib; the girder's width and how far it reaches under the road. */
  apart: number; width: number; deep: number;
  /** Each rib's lower and upper chord at its joints, all as far from the next, from an end to the middle; the other half mirrors them. */
  ribs: [low: number, high: number][];
  pylons: { at: [number, number]; wall: [number, number, number]; tower: Tower }[];
}
/** A suspension bridge's towers, cables and girder: the scan has its road, and shows the rest from the side and the front. All m, heights from the sea. */
export interface Suspended {
  name: string;
  wall: [number, number, number];
  /**
   * Where its cables are held, from one end to the other. top: the cable's height there; dip: how far the cable to the next one hangs
   * under a straight line, at its middle; tower: which of `towers` it is; block: an anchorage up to the road, half its sides along and across.
   * apart: from cable to cable there, where they spread from a tower's top to the deck's edges; bow: how much farther than straight, halfway to the next.
   */
  holds: { at: [number, number]; top: number; dip?: number; tower?: number; block?: [number, number]; apart?: number; bow?: number }[];
  /** From cable to cable, or between the hangers' feet; from hanger to hanger; the girder's width and how far it reaches under the road. */
  apart: number; hangers: number; width: number; deep: number;
  /** Two girders, `gap` apart, with a beam `wide` along the bridge between them at each `beams`. */
  split?: { gap: number; beams: number; wide: number };
  towers: Tower[];
}
export interface Tower {
  /** Each of its two legs from the foot up: height, how far its outer and inner sides are from the middle, half its depth along the bridge. A height twice is a step. */
  legs: [height: number, outer: number, inner: number, along: number][];
  /** What joins the legs, from a height to a height: plates, and crosses of two beams. */
  struts: [number, number][]; crosses: [number, number][];
  /** What it stands on: its top, and half its sides along and across. */
  base?: [top: number, along: number, across: number];
}
export interface ScannedBuilding {
  name: string;
  /** In none of the plan's outlines: left out where the city's own model has a building. */
  rest?: true;
  /** A part of a bridge: its heights are from the sea. */
  bridge?: true;
  facade?: Facade;
  wall?: [number, number, number];
  /** Its roof's colour; else the aerial photo's. */
  roof?: [number, number, number];
  /** How far its walls go down under that, m, where the ground slopes. */
  foot?: number;
  /** What its corners are counted from, on the ground. */
  lat: number;
  lon: number;
  /** x east, y up, z north of each corner, cm. */
  points: number[];
  /** Three corners each. */
  triangles: number[];
}

const SCANS = new URL('../../scans/', import.meta.url);
/** What was made by hand instead, by the plan's file. */
const BY_HAND: Record<string, () => ScannedBuilding[]> = { logan: loganTower };
const names = () => readdirSync(SCANS).filter((f) => f.endsWith('.solids.json')).map((f) => f.replace('.solids.json', ''));
const read = <T>(file: string) => JSON.parse(readFileSync(new URL(file, SCANS), 'utf8')) as T;
let plans: ScanPlan[] | undefined, buildings: ScannedBuilding[] | undefined;
export const scanPlans = () => plans ??= names().map((n) => read<ScanPlan>(`${n}.json`));
/** Every scan's buildings, and what of them was made by hand. */
export const scannedBuildings = () => buildings ??= names().flatMap((n) => [...read<ScannedBuilding[]>(`${n}.solids.json`), ...BY_HAND[n]?.() ?? []]);

/** A scan's building in metres. */
export const solidOf = (s: ScannedBuilding): Solid => ({
  points: Array.from({ length: s.points.length / 3 }, (_, i) => [s.points[3 * i] / 100, s.points[3 * i + 1] / 100, s.points[3 * i + 2] / 100]),
  triangles: Array.from({ length: s.triangles.length / 3 }, (_, i) => [s.triangles[3 * i], s.triangles[3 * i + 1], s.triangles[3 * i + 2]]),
});

export const PASSENGER_BRIDGE = 'Passenger bridge';
let bridges: [number, number][][] | undefined;
/** The roofs of every scan's passenger bridges, as triangles of lon, lat. */
export function scannedBridges(): readonly (readonly [number, number][])[] {
  if (bridges) return bridges;
  bridges = [];
  for (const { name, lat, lon, points: p, triangles: t } of scannedBuildings()) {
    if (name !== PASSENGER_BRIDGE) continue;
    const [east, north] = geoToLocal({ lat, lon, elevation: 0 }, lat + 0.001, lon + 0.001);
    const at = (i: number): [number, number] => [lon + p[3 * i] / 1e5 / east, lat + p[3 * i + 2] / 1e5 / north];
    for (let i = 0; i < t.length; i += 3) {
      const [a, b, c] = [at(t[i]), at(t[i + 1]), at(t[i + 2])];
      // Its walls are lines from above, and what is under its roof is the roof again.
      if ((b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) > 1e-13) bridges.push([a, b, c]);
    }
  }
  return bridges;
}
