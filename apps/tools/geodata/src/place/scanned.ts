// What scanBuildings.ts reads and writes (scans/): an airport's buildings from a laser scan.
import type { Facade } from './simCore.ts';

export interface ScanPlan {
  name: string;
  /** The scan's folder of Entwine point tiles, with a / at its end. */
  scan: string;
  credit: string;
  /** The place that metres here are counted from: x east, z north. */
  origin: { lat: number; lon: number };
  area: { west: number; south: number; east: number; north: number };
  /** What is in no outline. */
  rest: { name: string; facade: Facade; wall: [number, number, number] };
  /** The first outline round a roof says what it is. roof: its colour, where the photo has the sun's glare; deep: a footbridge, m from its roof to its underside; skip: made by hand instead. */
  zones: (ScanPlan['rest'] & { outline: [number, number][]; roof?: [number, number, number]; deep?: number; skip?: boolean })[];
  /** Roofs built since the scan. top: as the scan has heights (m from the sea), over what it has lower there. */
  added?: { name: string; top: number; outline: [number, number][] }[];
}
export interface ScannedBuilding {
  name: string;
  /** In none of the plan's outlines: left out where the city's own model has a building. */
  rest?: true;
  facade: Facade;
  wall: [number, number, number];
  /** Its roof's colour; else the aerial photo's. */
  roof?: [number, number, number];
  /** What its corners are counted from, on the ground. */
  lat: number;
  lon: number;
  /** x east, y up, z north of each corner, cm. */
  points: number[];
  /** Three corners each. */
  triangles: number[];
}
