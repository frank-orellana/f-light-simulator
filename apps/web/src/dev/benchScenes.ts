// The benchmark's scenes, a table for each map: for the page (bench.ts), and for pnpm bench, which finds the map a scene is on.
import type { View } from '../render/scene';

/** Looking at a spot on the map from away metres off and up above it; sun: where the sun is. */
interface Still { at: [number, number]; away: number; up: number; sun: 'ahead' | 'behind' | 'left' | 'right' }
/** The camera moves from one place to another by the same step each frame, looking ahead and down. */
interface Flight { from: [number, number]; to: [number, number]; up: number; frames: number }
/** The camera at a place, looking at another: x, y (up), z; fov: how much it sees from top to bottom, degrees. */
interface Look { eye: [number, number, number]; look: [number, number, number]; fov?: number }
/** From behind the aircraft where it starts and above it, both m, looking over it: for a map nobody chose a view of. */
interface Start { behind: number; above: number }
export type Scene = { view: View } | Still | Flight | Look | Start;

// Marshfield's densest spots, counted within 80 m: 54 houses; 240 trees; 24 houses and 90 trees.
const HOUSES: [number, number] = [950, 700];
const WOODS: [number, number] = [700, -250];
const HOUSES_IN_WOODS: [number, number] = [-75, 925];
const MARSHFIELD: Record<string, Scene> = {
  chase: { view: 'chase' },
  ground: { view: 'ground' }, // with the radio's screen: two cameras
  cockpit: { view: 'cockpit' },
  houses: { at: HOUSES, away: 60, up: 35, sun: 'ahead' },
  housesInWoods: { at: HOUSES_IN_WOODS, away: 60, up: 40, sun: 'ahead' },
  sunBehind: { at: HOUSES_IN_WOODS, away: 60, up: 40, sun: 'behind' },
  woods: { at: WOODS, away: 70, up: 30, sun: 'left' },
  inWoods: { eye: [730, 1.8, -230], look: [640, 4, -260] }, // among the trunks: leaves over one another all round
  overview: { at: [0, 600], away: 500, up: 350, sun: 'ahead' },
  flight: { from: [-75, -200], to: [-75, 1200], up: 40, frames: 700 },
};
/** With ?map=kbos: downtown Boston, the most buildings there are, streamed from the places server on this computer. */
const BOSTON: Record<string, Scene> = {
  bostonHarbour: { eye: [-2950, 110, -150], look: [-4300, 50, -500] },
  bostonDowntown: { eye: [-3600, 200, -150], look: [-4050, 0, -250] },
  bostonStreet: { eye: [-3700, 40, -700], look: [-3860, 5, -420] },
  bostonBackBay: { eye: [-4900, 170, -900], look: [-5150, 0, -1150] },
  /** Low over Commonwealth Avenue, between its rows of trees: a street where a city's own list has them. */
  bostonAvenue: { eye: [-5982, 22, -1271], look: [-5240, 8, -982] },
  bostonTerminals: { eye: [-560, 30, 640], look: [-760, 5, 480] },
  /** The city's three great bridges, each whole and near. */
  tobinBridge: { eye: [-3066, 90, 2676], look: [-3276, 45, 2612] },
  zakimBridge: { eye: [-5147, 110, 681], look: [-4682, 45, 642] },
  longfellowBridge: { eye: [-5971, 70, -391], look: [-5686, 10, -159] },
  bostonFlight: { from: [-3000, -300], to: [-5600, -1200], up: 220, frames: 900 },
};
/** With ?map=ksfo: San Francisco, out of its laser scan: the airport, and downtown and the two bridges 20 km from it. */
const SAN_FRANCISCO: Record<string, Scene> = {
  sanFranciscoTerminals: { eye: [-700, 45, -900], look: [-1050, 10, -350] },
  sanFranciscoAirport: { eye: [-300, 260, -1200], look: [-1050, 0, -350] },
  sanFranciscoDowntown: { eye: [-1500, 350, 18300], look: [-2150, 60, 19600] },
  /** Over the Mission's streets, with their listed trees. */
  sanFranciscoMission: { eye: [-4545, 95, 15500], look: [-4200, 15, 16000] },
  goldenGate: { eye: [-9040, 95, 21950], look: [-9085, 120, 22950] },
  /** From over the Golden Gate's south end, down to its toll plaza, whose photo is the finest there. */
  tollPlaza: { eye: [-8930, 130, 21450], look: [-8853, 60, 20950] },
  /** Low over the grass where drones and RC start, towards the bridge. */
  crissyField: { eye: [-7909, 12, 20555], look: [-8400, 5, 20642] },
  bayBridge: { eye: [200, 180, 19500], look: [-460, 70, 19640] },
  /** From the Mission's side over Market Street and through downtown, among its towers. */
  sanFranciscoFlight: { from: [-3600, 17600], to: [-1700, 19700], up: 220, frames: 900 },
};
/** With ?map=national-mall: Washington's Mall, seen as from the airplane's start, from the drone's, and along it. */
const NATIONAL_MALL: Record<string, Scene> = {
  mallFromAir: { eye: [-2000, 290, -22], look: [0, 60, 0] },
  lincolnMemorial: { eye: [-1195, 4, -24], look: [-1290, 12, -25] },
  mallMonument: { eye: [-700, 60, -22], look: [0, 60, 0] },
  mallCapitol: { eye: [900, 90, 0], look: [1980, 30, 20] },
  /** Low over the Reflecting Pool, towards Lincoln: the dearest view of the Mall, most trees and triangles. */
  mallPool: { eye: [-560, 25, -22], look: [-1200, -5, -22] },
  /** Over Georgetown's streets, the most trees a street has in any city. */
  georgetown: { eye: [-2700, 90, 1600], look: [-2600, 20, 2300] },
  /** The Potomac's two bridges, 2 and 3 km from the Monument. */
  arlingtonBridge: { eye: [-1890, 90, -667], look: [-1757, 8, -242] },
  keyBridge: { eye: [-2775, 90, 1080], look: [-2997, 15, 1437] },
  /** Along the Mall from Lincoln, past the Monument: what a moving camera costs, such as shadows drawn anew. */
  mallFlight: { from: [-1300, -70], to: [1400, -70], up: 60, frames: 900 },
};
/** With ?map=grand-canyon: from the South Rim's start, from the airplane's, by the river, and out over the rim. */
const GRAND_CANYON: Record<string, Scene> = {
  canyonRim: { eye: [2256.2, -178.8, -3674], look: [2398, -200, -3533] },
  canyonFromAir: { eye: [1300, -82, -4300], look: [1700, -682, 0] },
  canyonRiver: { eye: [900, -1628, 1340], look: [300, -1603, 1150] },
  canyonFlight: { from: [1300, -4300], to: [1900, -1000], up: 100, frames: 900 },
};
/** With ?map=monument-valley: from the visitor centre's start, from the airplane's, close to West Mitten, and past the three buttes. */
const MONUMENT_VALLEY: Record<string, Scene> = {
  valleyMittens: { eye: [-1494, 165, -1914], look: [900, 200, -1450] },
  valleyFromAir: { eye: [-3500, 520, -2800], look: [0, 250, -1200] },
  valleyWestMitten: { eye: [60, 110, -1330], look: [0, 140, -1130] },
  valleyFlight: { from: [-1400, -1700], to: [2200, -1700], up: 100, frames: 900 },
};
/** With ?map=hoover-dam: from the airplane's start, from over the river, from the car park, and down the lake over the dam. */
const HOOVER_DAM: Record<string, Scene> = {
  damFromAir: { eye: [1810, 300, 1725], look: [0, 0, 0] },
  damFace: { eye: [-290, 20, -270], look: [40, -20, 40] },
  damCarPark: { eye: [383, 49, -52], look: [60, 45, 125] },
  damFlight: { from: [900, 870], to: [-900, -870], up: 100, frames: 900 },
};
/** With ?map=lszh: over Zurich airport, towards the Alps, where there are distant mountains to draw. */
const ZURICH: Record<string, Scene> = {
  zurichSouth: { eye: [2816, 146, 168], look: [2470, 130, -4000] },
  zurichHigh: { eye: [2816, 1000, 168], look: [2470, 900, -4000] },
  zurichFlight: { from: [2800, 1500], to: [2550, -1500], up: 150, frames: 900 },
};
/** With ?map=town: the kart circuit, where most of the model library's objects stand. It needs no places server. */
const TOWN: Record<string, Scene> = {
  kartPits: { eye: [-112, 5, 104], look: [-112, 1.5, 82] },
  kartTrack: { eye: [-99, 2.2, 105], look: [-95, 0.5, 112] },
  /** All of it at once, from the air. */
  kartCircuit: { eye: [-170, 60, 40], look: [-95, 0, 120] },
  /** Low over it, from the pits' side to the far corner. */
  kartFlight: { from: [-150, 60], to: [-40, 170], up: 15, frames: 700 },
};
const BY_MAP: Record<string, Record<string, Scene>> = { town: TOWN,  kbos: BOSTON, ksfo: SAN_FRANCISCO, 'national-mall': NATIONAL_MALL, 'grand-canyon': GRAND_CANYON, 'monument-valley': MONUMENT_VALLEY, 'hoover-dam': HOOVER_DAM, lszh: ZURICH };
/** A map's scenes; one without its own has Marshfield's, which is also what there is without a map. */
export const scenesOf = (map: string | null | undefined) => BY_MAP[map ?? ''] ?? MARSHFIELD;

/** The map to measure these scenes on: the one asked for, or the one they are on; undefined: the usual. Throws where they are not all on one. */
export function mapOfScenes(names: readonly string[], asked?: string): string | undefined {
  const placeOf = (name: string) => Object.keys(BY_MAP).find((map) => Object.hasOwn(BY_MAP[map], name)), usual = (name: string) => Object.hasOwn(MARSHFIELD, name);
  const unknown = names.filter((name) => !usual(name) && !placeOf(name));
  if (unknown.length) throw new Error(`No scene ${unknown.join(', ')}; there are ${[MARSHFIELD, ...Object.values(BY_MAP)].flatMap((scenes) => Object.keys(scenes)).join(', ')}`);
  const map = asked ?? placeOf(names[0] ?? ''), scenes = scenesOf(map), elsewhere = names.filter((name) => !Object.hasOwn(scenes, name));
  if (elsewhere.length) {
    throw new Error(`Not on one map: ${elsewhere.map((name) => `${name} is ${usual(name) ? 'on the usual map (no --map)' : `on --map ${placeOf(name)}`}`).join(', ')}, and this run is on ${map ?? 'the usual map'}. Measure each map by itself`);
  }
  return map;
}
