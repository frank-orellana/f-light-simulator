// Where a free flight starts: each map's named places, and for RC aircraft anywhere on it (docs/DECISIONS.md, Maps and
// content). The places are the runways' ends, which every map has, and what is listed here by map.
import { RC_SPOT_KINDS, spotKindOf, type AircraftSpec, type SpotKind } from './aircraft.ts';
import type { SpawnOptions } from './flightModel.ts';
import { geoToLocal, insideField, pilotBeside, type FieldMap, type MapAnchor } from './map.ts';

const DEG = Math.PI / 180;

/** The start picked for a map: a named place, or x and z anywhere on it. Without one, each kind of aircraft has its usual place. */
export type StartChoice = { map: string; id: string } | { map: string; at: [x: number, z: number]; heading: number };

/** A named place to start. runway: the end's number, to be named by it; else the name is in the game's texts, by id. spawn: flying there. */
export interface StartPoint { id: string; runway?: string; x: number; z: number; heading: number; spawn?: SpawnOptions }

/** What starts at a place: a kind of aircraft with its own spots on every map, or one that floats, which starts on water. */
export type StartKind = SpotKind | 'seaplane';
export const startKindOf = (a: Pick<AircraftSpec, 'category' | 'scale' | 'floats'>): StartKind => (a.floats ? 'seaplane' : spotKindOf(a));
const isRc = (kind: StartKind) => (RC_SPOT_KINDS as readonly StartKind[]).includes(kind);

/**
 * Who a listed place has room for: all on wheels or skids, those but full-size airplanes (hover), RC aircraft only, or what
 * floats (water: level, 1.2 km and more of it open ahead), or full-size airplanes already flying (air), for where there is
 * no runway. A map's first one on water is where a seaplane usually starts, its first in the air an airplane with no runway.
 */
type Room = 'all' | 'hover' | 'rc' | 'water' | 'air';
interface Listed { id: string; at: { geo: [lat: number, lon: number] } | { local: [x: number, z: number] }; heading_deg: number; room: Room }

const geo = (id: string, lat: number, lon: number, heading_deg: number, room: Room = 'hover'): Listed => ({ id, at: { geo: [lat, lon] }, heading_deg, room });
const local = (id: string, x: number, z: number, heading_deg: number, room: Room = 'hover'): Listed => ({ id, at: { local: [x, z] }, heading_deg, room });

const LISTED: Record<string, readonly Listed[]> = {
  town: [
    local('mainRunway', 70, -300, 0, 'all'), local('smallStrip', 0, -40, 0), local('apron', 100, -15, 0, 'all'), local('houses', 180, 100, 0, 'rc'), local('loungeRoof', -42, -20, 0, 'rc'),
  ],
  marshfield: [local('sea', 956, 1675, 135, 'water'), local('houses', -409, 134, 30, 'rc'), geo('greenHarborBeach', 42.07887, -70.6461, 230, 'rc')],
  kowd: [geo('blueHill', 42.2119, -71.1143, 45, 'rc')],
  kbos: [
    local('harbour', -1400, -2220, 90, 'water'), geo('charlesRiver', 42.3556, -71.09, 62, 'water'),
    geo('bostonCommon', 42.3536, -71.0664, 60), geo('fenway', 42.3467, -71.0970, 225, 'rc'), geo('esplanade', 42.35687, -71.07385, 240),
    geo('castleIsland', 42.3373, -71.01203, 60),
  ],
  ksfo: [
    geo('crissyField', 37.8040, -122.4650, 280), geo('twinPeaks', 37.7544, -122.4477, 45, 'rc'), geo('doloresPark', 37.7597, -122.4269, 30),
    geo('treasureIsland', 37.82774, -122.37169, 220),
    geo('goldenGateBridge', 37.819766, -122.478551, 355), geo('alcatraz', 37.82584, -122.42135, 261), geo('overGoldenGate', 37.8125, -122.5130, 75, 'air'),
  ],
  'national-mall': [
    geo('overPotomac', 38.8893, -77.0625, 90, 'air'), geo('potomac', 38.8853, -77.0533, 134, 'water'),
    geo('monumentLawn', 38.8887, -77.0370, 90), geo('lincolnPlaza', 38.88928, -77.04909, 90),
    geo('ellipse', 38.8938, -77.0365, 180), geo('mallLawn', 38.88973, -77.0171, 90),
  ],
  'grand-canyon': [
    local('overRim', 1300, -4300, 10, 'air'), local('shoshoneTrail', 2259, -3674, 45), local('boatBeach', 767, 1291, 220),
    local('plateauPoint', -2634, 524, 15),
  ],
  'monument-valley': [
    local('overValley', -3500, -2800, 65, 'air'), local('visitorCentre', -1486, -1913, 79), local('johnFordPoint', 555, -5203, 8),
  ],
  'hoover-dam': [
    local('overLakeMead', 1810, 1725, 226, 'air'), local('lakeMead', 740, 680, 42, 'water'), local('damCarPark', 380, -50, 299), local('powerhouseRoof', 18, 17, 226, 'hover'),
  ],
};
/** Where a kind usually starts on a map, one of its named places, when that is not the spot the map itself has for it (place.json). */
const USUAL: Record<string, Partial<Record<StartKind, string>>> = {
  town: { airplane: 'mainRunway' }, // the map's start is on the RC strip, 160 m long
  ksfo: { drone: 'crissyField', rcAirplane: 'crissyField', rcHelicopter: 'crissyField' }, // by the Golden Gate: the airport is 20 km from it
  'hoover-dam': { helicopter: 'damCarPark' }, // its own spot is the airplane's, 300 m under where that flies: a steep slope, where it crashed again and again
};
/** The ids of every listed place, for the game's texts. */
export const LISTED_STARTS = [...new Set(Object.values(LISTED).flatMap((l) => l.map((s) => s.id)))];

/** What a runway's end is called in a choice: this and its number. */
export const RUNWAY = 'runway-';
/** How far past its threshold an aircraft stands on a runway, m; at most this part of a short one. */
const PAST_THRESHOLD = 30, OF_LENGTH = 0.05;

/** How an airplane flies where it starts in the air: m over the ground, m/s. */
const FLYING: SpawnOptions = { agl: 300, speed: 42 };

const hasRoom = ({ room }: Listed, kind: StartKind) => (room === 'air' ? kind === 'airplane' : room === 'water' || kind === 'seaplane' ? room === 'water' && kind === 'seaplane'
  : room === 'all' || isRc(kind) || (room === 'hover' && kind === 'helicopter'));

/** The named places of this map with room for this kind of aircraft: the listed ones, then (but for what floats) each runway from either end, the longest first. */
export function startPoints(map: FieldMap, kind: StartKind): StartPoint[] {
  const listed = (LISTED[map.id] ?? []).filter((l) => hasRoom(l, kind)).flatMap((l): StartPoint[] => {
    const at = 'local' in l.at ? l.at.local : map.origin && geoToLocal(map.origin, ...l.at.geo);
    return at ? [{ id: l.id, x: at[0], z: at[1], heading: l.heading_deg * DEG, ...(l.room === 'air' && { spawn: FLYING }) }] : [];
  });
  if (kind === 'seaplane') return listed;
  const runways = map.structures.filter((s) => s.kind === 'runway' && s.runway).sort((a, b) => b.length - a.length);
  return [...listed, ...runways.flatMap((s) => s.runway!.ends.map((end, i): StartPoint => {
    const heading = (s.heading ?? 0) + (i ? Math.PI : 0);
    const back = s.length / 2 - end.displacedThreshold_m - Math.min(PAST_THRESHOLD, s.length * OF_LENGTH);
    return { id: `${RUNWAY}${end.id}`, runway: end.id, x: s.x - Math.sin(heading) * back, z: s.z - Math.cos(heading) * back, heading };
  }))];
}

/** Whether this kind of aircraft can start anywhere on the map, not only at its named places. */
export const startsAnywhere = isRc;

/** Whether the choice is one for this map and this kind of aircraft, as far as is known without loading the map. */
export function startFits(map: string, kind: StartKind, choice: StartChoice | undefined): choice is StartChoice {
  if (choice?.map !== map) return false;
  if (!('id' in choice)) return startsAnywhere(kind);
  const listed = LISTED[map]?.find((l) => l.id === choice.id);
  return listed ? hasRoom(listed, kind) : kind !== 'seaplane' && choice.id.startsWith(RUNWAY);
}

/** Whether x, z is on the map: in its flying area, which has the airport's city too. */
export const onMap = (map: FieldMap, x: number, z: number): boolean => insideField(map, x, z);

/** Where the choice puts this kind of aircraft on this map; undefined: at its usual place (none chosen, for another map, or not for this kind). */
export function chosenStart(map: FieldMap, kind: StartKind, choice: StartChoice | undefined): MapAnchor | undefined {
  if (choice?.map !== map.id) return undefined;
  const place: Omit<StartPoint, 'id'> | undefined = 'id' in choice ? startPoints(map, kind).find((p) => p.id === choice.id)
    : startsAnywhere(kind) && onMap(map, ...choice.at) ? { x: choice.at[0], z: choice.at[1], heading: choice.heading } : undefined;
  if (!place) return undefined;
  const position: MapAnchor['position'] = [place.x, 0, place.z];
  return { position, heading: place.heading, ...(place.spawn && { spawn: place.spawn }), ...(isRc(kind) ? { pilot: pilotBeside(position, place.heading) } : {}) };
}

/** The usual place of this kind of aircraft on this map; undefined: the map's start. With no water to float on, or no runway, it starts flying. */
export function usualStart(map: FieldMap, kind: StartKind): MapAnchor | undefined {
  const named = USUAL[map.id]?.[kind];
  if (named) return chosenStart(map, kind, { map: map.id, id: named });
  const own = map.spots?.[kind as SpotKind];
  if (kind !== 'seaplane' && (kind !== 'airplane' || map.structures.some((s) => s.kind === 'runway'))) return own;
  const first = startPoints(map, kind)[0];
  return first ? { position: [first.x, 0, first.z], heading: first.heading, ...(first.spawn && { spawn: first.spawn }) }
    : { position: own?.position ?? map.start, heading: own?.heading ?? map.startHeading, spawn: FLYING };
}

/** Whether this kind starts on the water here: a seaplane, where the map has a place for it. */
export const onWater = (map: FieldMap, kind: StartKind): boolean => kind === 'seaplane' && startPoints(map, kind).length > 0;
/** What the height shown counts from (world y, m): the water where onWater, else the ground where it started (FlightSession.startGround), which may be well off the map's height 0. */
export const heightFrom = (map: FieldMap, kind: StartKind, start: number): number => (onWater(map, kind) ? -(map.origin?.elevation ?? 0) : start);

/** The same start picked, or none both times. */
export const sameStart = (a: StartChoice | undefined, b: StartChoice | undefined) => JSON.stringify(a) === JSON.stringify(b);

/** A stored choice, checked; undefined: none, or not one. */
export function readStart(raw: unknown): StartChoice | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const { map, id, at, heading } = raw as Record<string, unknown>;
  if (typeof map !== 'string' || !map) return undefined;
  if (typeof id === 'string' && id) return { map, id };
  return Array.isArray(at) && at.length === 2 && at.every(Number.isFinite) && Number.isFinite(heading)
    ? { map, at: [at[0] as number, at[1] as number], heading: heading as number } : undefined;
}
