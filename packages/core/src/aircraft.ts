import { ComponentAirplane, type AirplaneSpec } from './airplane.ts';
import type { AircraftBrand } from './brand.ts';
import type { FlightModel } from './flightModel.ts';
import { Helicopter, type HeliSpec } from './helicopter.ts';
import { PISTON_TRAINER, SPORT_450 } from './helicopters.ts';
import { measureAirplane, pilotEye } from './model/aircraft.ts';
import cadetJson from './data/models/cadet.json' with { type: 'json' };
import { parseModel } from './model/model.ts';
import { Quadcopter, type QuadSpec } from './quadcopter.ts';

export type AircraftCategory = 'airplane' | 'helicopter' | 'drone';
export const AIRCRAFT_CATEGORIES: AircraftCategory[] = ['airplane', 'helicopter', 'drone'];
/** A model flown from the ground by radio, or a full-size aircraft flown from its seat. */
export type AircraftScale = 'rc' | 'fullSize';

/**
 * The kinds of aircraft a place gives its own start spot (FieldMap.spots, place.json spots):
 * RC and full-size airplanes and helicopters, and drones (all RC).
 */
export type SpotKind = 'rcAirplane' | 'rcHelicopter' | 'drone' | 'airplane' | 'helicopter';
export const SPOT_KINDS: readonly SpotKind[] = ['rcAirplane', 'rcHelicopter', 'drone', 'airplane', 'helicopter'];
/** The spot kinds of RC aircraft, whose pilot stands on the ground. */
export const RC_SPOT_KINDS: readonly SpotKind[] = ['rcAirplane', 'rcHelicopter', 'drone'];

export function spotKindOf(a: { category: AircraftCategory; scale: AircraftScale }): SpotKind {
  if (a.category === 'drone') return 'drone';
  if (a.scale === 'rc') return a.category === 'helicopter' ? 'rcHelicopter' : 'rcAirplane';
  return a.category;
}

export type FlightMode = 'training' | 'freeflight' | 'race' | 'mission';
export const FLIGHT_MODES: FlightMode[] = ['training', 'freeflight', 'race', 'mission'];
/** Modes that are playable today; the others are listed as coming soon. */
export const AVAILABLE_MODES: FlightMode[] = ['training', 'freeflight', 'race', 'mission'];

export type Rgb = [r: number, g: number, b: number];
/** From the RC pilot on the ground, the seat (or a drone's camera), an RC model's onboard camera, or behind. */
export type AircraftView = 'ground' | 'cockpit' | 'onboard' | 'chase';
export const AIRCRAFT_VIEWS: readonly AircraftView[] = ['ground', 'cockpit', 'onboard', 'chase'];
export type Vec3 = [x: number, y: number, z: number];

/** What the renderer needs of an aircraft, in metres. wingY > 0 is a high wing. */
export interface AirplaneLook {
  /**
   * The 3D model's name: models/<name>.glb, built by apps/tools/asset-pipeline/models. Its model file in
   * low detail stands in while it loads (model/flyable.ts).
   */
  model: string;
  span: number;
  length: number;
  chord: number;
  wingY: number;
  fuselage: Rgb;
  wing: Rgb;
  trim: Rgb;
  /**
   * Pilot's eye in the body frame (x right, y up, z forward) and the cockpit's inner width.
   * cabin: full size, with live instruments and controls in the cockpit of its model file;
   * panelX: how far aside of the eye the instruments stand, m.
   * fpv: no cockpit, a drone's FPV camera tilted up by tilt (rad), with a vertical field of
   * view fov (rad).
   */
  cockpit: { eye: Vec3; width: number; cabin?: boolean; panelX?: number; fpv?: { tilt: number; fov: number } };
  /**
   * Onboard camera, for the Onboard view and an airplane's picture on the radio's screen: an RC airplane's between
   * its wings (at the lens of its model's `wingCamera`), an RC helicopter's on top of its tail fin. eye in the body
   * frame, pitchDown in rad, and a horizontal field of view (rad), so the same width of wing shows on any screen
   * shape. camera: it is on the model, and the player sets its angle (setup.ts).
   */
  onboard: { eye: Vec3; pitchDown: number; fov: number; camera?: boolean };
  /**
   * A quadcopter, drawn as its frame, ducts and props instead of the airplane's boxes: motor
   * to motor across the diagonal and the ducts' diameter (0: open props), m, and the motor
   * bells' colour; prop: the props' colour, if not clear. The fuselage colour is its board,
   * the wing's its frame (or ducts), the trim its canopy.
   */
  quad?: { size: number; duct: number; motor: Rgb; prop?: Rgb };
  /** A helicopter, whose turning heads and blur `render/heli.ts` draws.
   *  The fuselage colour is its cabin, the wing's its blades, the trim its boom and skids. */
  heli?: HeliShape;
  /** Wing struts from the fuselage to the wing (strut-braced high wings). */
  struts?: boolean;
  /** Chase camera: how far behind and how high above the aircraft. */
  chase: { distance: number; height: number };
  /** The view an RC flight starts in; default 'ground', the model seen by its pilot (full size: startViewOf). */
  startView?: AircraftView;
  /** The views the view button goes through, in order; default all four (which aircraft have which: viewsOf). */
  views?: readonly AircraftView[];
}

/** A helicopter's shapes for the renderer, body axes in metres: most of it from its flight data. */
export interface HeliShape {
  rotor: { radius: number; hub: Vec3; blades: number; turns: 'clockwise' | 'counterclockwise' };
  tail: { radius: number; at: Vec3 };
  /** The cabin: width, height and length, and its centre. */
  cabin: { size: Vec3; at: Vec3 };
}

export const heliShape = ({ rotor, tail }: HeliSpec, cabin: HeliShape['cabin']): HeliShape => ({
  rotor: { radius: rotor.radius, hub: rotor.hub, blades: rotor.blades, turns: rotor.turns },
  tail: { radius: tail.radius, at: tail.at },
  cabin,
});

/** Which flight model an aircraft uses, with its data. */
export type FlightSpec =
  | { model: 'airplane'; spec: AirplaneSpec }
  | { model: 'quad'; spec: QuadSpec }
  | { model: 'heli'; spec: HeliSpec };

/** Whether the aircraft has flaps for the flaps lever to move: only airplanes with them on the wing. */
export const hasFlaps = (flight: FlightSpec) => flight.model === 'airplane' && !!flight.spec.wing.flap;

/**
 * The flight model for an aircraft. battery: its pack or its fuel runs down as it flies (the
 * realistic flight time); off, the default, it never empties (capacity and fuel left out).
 */
export function createFlightModel(flight: FlightSpec, battery = false): FlightModel {
  const pack = <T extends { capacity?: number }>(b: T): T => (battery ? b : { ...b, capacity: undefined });
  switch (flight.model) {
    case 'quad': return new Quadcopter({ ...flight.spec, battery: pack(flight.spec.battery) });
    case 'heli': {
      const { drive } = flight.spec;
      return new Helicopter(drive.kind === 'electric' ? { ...flight.spec, drive: { ...drive, battery: pack(drive.battery) } } : flight.spec);
    }
    default: {
      const { motor } = flight.spec;
      if ('piston' in motor) {
        // Fuel, as a battery, only counts in the realistic setting.
        return new ComponentAirplane(battery ? flight.spec : { ...flight.spec, motor: { ...motor, piston: { ...motor.piston, fuel: undefined } } });
      }
      return new ComponentAirplane(flight.spec.battery ? { ...flight.spec, battery: pack(flight.spec.battery) } : flight.spec);
    }
  }
}

/**
 * Whoop 75: a 75 mm 1S brushless whoop, props in ducts. Its numbers are those of the popular
 * ones (about 20 g dry, 0802 25000 kV motors, 40 mm three-blade props, a 450 mAh 1S pack):
 * an indoor and backyard flyer, around 5:1 thrust to weight.
 */
export const WHOOP: QuadSpec = {
  mass: 0.0345, // weighed ready to fly, battery in
  size: 0.075,
  body: { width: 0.1, height: 0.03 },
  drag: { top: 1.2, side: 0.9 },
  // Fitted to a real one's blackbox (docs/FLIGHT_MODEL.md): rpm against motor output and
  // battery current, hovering at 27 % and 19 600 rpm, 38 500 rpm at full throttle on a sagging
  // pack, and an ESC that brakes the props down as quickly as it spins them up.
  motor: { kv: 20500, resistance: 0.215, idleCurrent: 0.05, inertia: 1e-9, braking: true },
  // 1.6 x 1.4 in, three blades, in a duct: what holds 34.5 g up at the logged hover rpm.
  prop: { diameter: 0.0406, pitch: 0.0356, blades: 3, coefficients: { thrust: 0.238, power: 0.184 } },
  // Each motor's model sees the pack alone: four times its resistance makes it sag as it
  // does for all four together.
  battery: { cells: 1, resistance: 0.12, capacity: 300 },
  // Its blackbox: Betaflight's Actual rates as the real one ships.
  rates: {
    type: 'actual',
    roll: { rcRate: 70, rate: 750, expo: 0.1 },
    pitch: { rcRate: 70, rate: 750, expo: 0.1 },
    yaw: { rcRate: 70, rate: 700, expo: 0.05 },
  },
  // ESTIMATE: a 35 g whoop in ducts shrugs off bumps and drops that would break a 5": it
  // survives a wall at a fast cruise, and only a hit near its top speed ends the flight.
  crash: { landing: 10, frame: 12 },
};

/**
 * Racer 5: a five-inch racing quad, built like the common ready-to-fly ones (a 210 mm X
 * frame, 2306 2400 kV motors, 5.1 x 4.3 three-blade props, 4S), 265 g dry and a 1500 mAh
 * pack. On the bench such a motor and prop give about 1.3 kg of thrust at 30 A or more:
 * eleven times its weight, hovering at a sixth of the throttle.
 */
export const RACER: QuadSpec = {
  mass: 0.45,
  size: 0.21,
  body: { width: 0.2, height: 0.07 },
  drag: { top: 1, side: 1 },
  motor: { kv: 2400, resistance: 0.06, idleCurrent: 1.1, inertia: 2.5e-6, braking: true },
  prop: { diameter: 0.1295, pitch: 0.109, blades: 3 },
  // A 100C pack, about 7 mΩ a cell; four times that, as the whoop's, since each motor's
  // model sees the pack alone.
  battery: { cells: 4, resistance: 0.03, capacity: 1300 },
};

/** Kestrel 160: a heavier low-wing trainer, semi-symmetric wing, 4S power. */
export const KESTREL: AirplaneSpec = {
  mass: 2.2,
  spoilers: { lift: 0.45, drag: 0.09 }, // steeper approaches on the sport model
  wing: {
    span: 1.6, chord: 0.27, at: [0, -0.05, 0], dihedral: 0.15, airfoil: 'semiSymmetric',
    aileron: { chord: 0.25, throw: 0.3 },
  },
  stabiliser: { span: 0.6, chord: 0.16, at: [0, 0.02, -0.7], incidence: -0.02, elevator: { chord: 0.4, throw: 0.3 } },
  fin: { height: 0.25, chord: 0.16, at: [0, 0.07, -0.7], rudder: { chord: 0.45, throw: 0.45 } },
  body: { length: 1.15, width: 0.15, height: 0.16 },
  motor: {
    kv: 600, resistance: 0.06, at: [0, 0, 0.58], prop: { diameter: 0.305, pitch: 0.152 },
    downThrust: 0.06, rightThrust: 0.012,
  },
  battery: { cells: 4, capacity: 2200 },
  gearHeight: 0.2,
  mixer: { differential: 0.3 },
};

/**
 * Tourer: a full-size four-seat high-wing tourer, about 11 m of span and a tonne, 172-class.
 * Its engine is the electric model scaled up (about 130 kW, a 1.9 m prop at 2,700 rpm) until
 * there is a piston engine model; it flies on the same physics as the RC models. Lifts off
 * at about 115 km/h, climbs about 3 m/s; hands off it flies at 110-180 km/h with power.
 */
export const TOURER: AirplaneSpec = {
  mass: 1000,
  spoilers: { lift: 0.25, drag: 0.05 }, // preserve lift on the flap-equipped wing
  wing: {
    span: 11, chord: 1.48, at: [0, 1, 0.1], incidence: 0.04, dihedral: 0.2, airfoil: 'naca2412',
    aileron: { chord: 0.25, throw: 0.3 },
    // 30°, simulated load relief. The glide ratios are measured (flapCalls.test.ts).
    flap: { chord: 0.3, throw: 0.52, speedLimits: [40, 55], glide: { speed: 30, ratios: [9.9, 8.9, 7.9, 7.1] } },
  },
  stabiliser: { span: 3.4, chord: 1.1, at: [0, 0.1, -4.6], incidence: -0.015, elevator: { chord: 0.4, throw: 0.3 } },
  fin: { height: 1.3, chord: 1.1, at: [0, 0.4, -4.8], rudder: { chord: 0.4, throw: 0.4 } },
  // The box is centred on the centre of gravity: its front is at the prop, as on the real one.
  body: { length: 6.4, width: 1.1, height: 1.4, frontDrag: 0.25 }, // cowled and faired: half a box's
  motor: {
    piston: { power: 120e3, ratedRpm: 2700, idleRpm: 600, fuel: 200 }, // 160 hp and 53 US gal usable, as the real one
    at: [0, 0, 3.1], prop: { diameter: 1.9, pitch: 1.4 },
    downThrust: 0.03, rightThrust: 0.02,
  },
  gearHeight: 1.3,
  gearTrack: 2.5,
  // The dihedral is far more than the real 1.7° (no fuselage or high-wing effects in the
  // model), and the mix stands in for rigging: hands off it flies nearly straight at cruise
  // power and drifts left at full power, as the real one does without right rudder.
  mixer: { throttleToRoll: 0.026 },
};

/**
 * Tourer on floats: the Tourer with two floats for wheels, as such tourers fly in Alaska: 180 hp and a propeller
 * of a finer pitch to get over the hump, heavier, slower for the floats' drag. The two hold up 1.9 times its weight.
 */
export const TOURER_FLOATS: AirplaneSpec = {
  ...TOURER,
  mass: 1100,
  body: { ...TOURER.body, frontDrag: 0.37 },
  motor: { ...TOURER.motor, piston: { power: 134e3, ratedRpm: 2700, idleRpm: 600, fuel: 200 }, prop: { diameter: 1.9, pitch: 1.2 } },
  gearHeight: 1.9,
  floats: { track: 2.3, keel: 1.9, bow: 2.6, step: -0.3, stern: -2.8, beam: 0.76, height: 0.6 },
};

/** The Cadet's flight data, measured from its model file (docs/MODELS.md, "Aircraft") when first asked for. */
let measuredCadet: { spec: AirplaneSpec; eye: Vec3 } | undefined;
function cadet() {
  if (measuredCadet) return measuredCadet;
  const model = parseModel(cadetJson);
  return measuredCadet = { spec: measureAirplane(model), eye: pilotEye(model)! };
}
/** Cadet 140: a high-wing trainer with a flat-bottom wing and a little dihedral. */
export const cadetSpec = (): AirplaneSpec => cadet().spec;

/** A catalogue entry. Names and descriptions live in the locales under `aircraft.<id>`. */
export interface AircraftSpec {
  id: string;
  category: AircraftCategory;
  scale: AircraftScale;
  span: number; // m, for the spec line
  mass: number; // kg
  /** Generic unless licensed (brand.ts); missing: generic. Its name is t.aircraft[id]. */
  brand?: AircraftBrand;
  /** The modes it is offered in; missing: every mode. */
  modes?: FlightMode[];
  /** It floats: it may start on water, take off from it and land on it. */
  floats?: true;
  /** Missing until the aircraft has a flight model; shown as coming soon. */
  flight?: FlightSpec & { look: AirplaneLook };
}

/**
 * The views the view button goes through: the look's list, never the RC pilot's ground view for
 * a full-size aircraft (it has no RC pilot: it is flown from the seat). The onboard camera is an RC
 * airplane's or helicopter's: a drone has its FPV, a real aircraft its cockpit.
 */
export function viewsOf(a: Pick<AircraftSpec, 'category' | 'scale' | 'flight'>): readonly AircraftView[] {
  const views = a.flight?.look.views ?? AIRCRAFT_VIEWS;
  if (a.scale === 'fullSize') return views.filter((v) => v !== 'ground' && v !== 'onboard');
  return a.category === 'drone' ? views.filter((v) => v !== 'onboard') : views;
}

/** The view a flight starts in: a full-size aircraft from the seat, else the look's (default ground). */
export const startViewOf = (a: Pick<AircraftSpec, 'scale' | 'flight'>): AircraftView =>
  a.scale === 'fullSize' ? 'cockpit' : a.flight?.look.startView ?? 'ground';

/** The view a race starts in: the last one the pilot chose on that aircraft, else chase. */
export function raceViewOf(a: Pick<AircraftSpec, 'category' | 'scale' | 'flight'>, last?: AircraftView): AircraftView {
  const views = viewsOf(a);
  return [last, 'chase' as const].find((v) => v && views.includes(v)) ?? startViewOf(a);
}

/** The last view chosen on each aircraft, from a saved profile. */
export function normalizeViews(saved: unknown): Record<string, AircraftView> {
  if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) return {};
  return Object.fromEntries(Object.entries(saved).filter(([, v]) => AIRCRAFT_VIEWS.includes(v)));
}

export const AIRCRAFT: AircraftSpec[] = [
  {
    id: 'cadet', category: 'airplane', scale: 'rc', span: 1.4, mass: 1.5,
    flight: {
      model: 'airplane', get spec() { return cadetSpec(); },
      look: {
        model: 'aircraft/cadet',
        span: 1.4, length: 1, chord: 0.24, wingY: 0.057,
        fuselage: [0.95, 0.95, 0.95], wing: [0.85, 0.1, 0.1], trim: [0.85, 0.1, 0.1],
        // High wing: the pilot sits in the cabin under the wing, eyes just above the cowl.
        cockpit: { get eye() { return cadet().eye; }, width: 0.12 },
        onboard: { eye: [0, 0.126, 0], pitchDown: 0.12, fov: 2.1, camera: true },
        chase: { distance: 5, height: 1.6 },
      },
    },
  },
  {
    id: 'kestrel', category: 'airplane', scale: 'rc', span: 1.6, mass: 2.2,
    flight: {
      model: 'airplane', spec: KESTREL,
      look: {
        model: 'aircraft/kestrel', // drawn to these sizes; its flight data stays KESTREL (modelAircraft.test.ts)
        span: 1.6, length: 1.15, chord: 0.27, wingY: -0.05,
        fuselage: [0.15, 0.3, 0.7], wing: [0.95, 0.8, 0.15], trim: [0.15, 0.3, 0.7],
        // Low wing: the pilot sits above the fuselage, looking over the nose.
        cockpit: { eye: [0, 0.11, 0.1], width: 0.13 },
        // On the canopy's front, high enough to look over it at the nose; the low wing is out of sight below.
        onboard: { eye: [0, 0.191, 0.08], pitchDown: 0.2, fov: 2.1, camera: true },
        chase: { distance: 5, height: 1.75 },
      },
    },
  },
  {
    id: 'tourer', category: 'airplane', scale: 'fullSize', span: 11, mass: 1000,
    flight: {
      model: 'airplane', spec: TOURER,
      look: {
        model: 'aircraft/tourer', struts: true, // its look only, as the drones' and helicopters': the flight data is TOURER
        span: 11, length: 8.6, chord: 1.48, wingY: 1,
        fuselage: [0.95, 0.95, 0.95], wing: [0.92, 0.92, 0.92], trim: [0.12, 0.22, 0.5],
        // In the cabin under the wing, looking over the cowl.
        cockpit: { eye: [0, 0.85, 0.4], width: 1.1, cabin: true },
        onboard: { eye: [0, 3.2, -8], pitchDown: 0.18, fov: 1.6 },
        chase: { distance: 24, height: 6 },
      },
    },
  },
  {
    // The Tourer on floats, for water only: no wheels in them.
    id: 'floatplane', category: 'airplane', scale: 'fullSize', span: 11, mass: TOURER_FLOATS.mass, floats: true,
    modes: ['freeflight'],
    flight: {
      model: 'airplane', spec: TOURER_FLOATS,
      look: {
        model: 'aircraft/floatplane', struts: true,
        span: 11, length: 8.6, chord: 1.48, wingY: 1,
        fuselage: [0.95, 0.95, 0.95], wing: [0.92, 0.92, 0.92], trim: [0.12, 0.22, 0.5],
        cockpit: { eye: [0, 0.85, 0.4], width: 1.1, cabin: true },
        onboard: { eye: [0, 3.2, -8], pitchDown: 0.18, fov: 1.6 },
        chase: { distance: 24, height: 6 },
      },
    },
  },
  {
    // A 450-class flybarless RC helicopter (helicopters.ts).
    id: 'heliTrainer', category: 'helicopter', scale: 'rc', span: 0.71, mass: SPORT_450.mass,
    modes: ['freeflight', 'training', 'race'],
    flight: {
      model: 'heli', spec: SPORT_450,
      look: {
        model: 'aircraft/heliTrainer',
        heli: heliShape(SPORT_450, { size: [0.07, 0.09, 0.2], at: [0, 0.01, 0.05] }),
        span: 0.71, length: 0.64, chord: 0.07, wingY: 0,
        fuselage: [0.95, 0.72, 0.1], wing: [0.08, 0.08, 0.09], trim: [0.16, 0.16, 0.18],
        // An FPV camera on the canopy's nose, under the rotor, tilted up a little for forward flight.
        cockpit: { eye: [0, 0.072, 0.1], width: 0.06, fpv: { tilt: 10 * Math.PI / 180, fov: 1.6 } },
        // On top of the tail fin, behind the rotor and level with it, so its blur does not cover the picture.
        onboard: { eye: [0, 0.12, -0.42], pitchDown: 0.2, fov: 1.8 },
        chase: { distance: 2.2, height: 0.7 },
        // An RC model: its pilot's view, its FPV camera, its onboard camera, then behind and above it.
        views: ['ground', 'cockpit', 'onboard', 'chase'],
      },
    },
  },
  {
    // A two-seat piston trainer helicopter (helicopters.ts).
    id: 'heliPiston', category: 'helicopter', scale: 'fullSize', span: 7.67, mass: PISTON_TRAINER.mass,
    modes: ['training', 'freeflight', 'mission'],
    flight: {
      model: 'heli', spec: PISTON_TRAINER,
      look: {
        model: 'aircraft/heliPiston',
        heli: heliShape(PISTON_TRAINER, { size: [1.1, 1.5, 2.4], at: [0, 0.2, 0.5] }),
        span: 7.67, length: 6.24, chord: 1.1, wingY: 0,
        fuselage: [0.72, 0.78, 0.84], wing: [0.18, 0.18, 0.2], trim: [0.12, 0.3, 0.52],
        // In the right seat, looking out over the low panel through the bubble.
        cockpit: { eye: [0.25, 0.55, 0.85], width: 1.05, cabin: true, panelX: -0.14 },
        onboard: { eye: [0, 2.6, -3.5], pitchDown: 0.2, fov: 1.6 },
        chase: { distance: 14, height: 4 },
        views: ['cockpit', 'chase'], // the seat, then outside
      },
    },
  },
  {
    id: 'whoop', category: 'drone', scale: 'rc', span: 0.1, mass: 0.0345,
    flight: {
      model: 'quad', spec: WHOOP,
      look: {
        // Pale aqua ducts, teal motor bells and a frosted canopy, like the user's own.
        model: 'aircraft/whoop',
        quad: { size: 0.075, duct: 0.048, motor: [0.08, 0.5, 0.58] },
        span: 0.1, length: 0.1, chord: 0.1, wingY: 0,
        fuselage: [0.05, 0.07, 0.06], wing: [0.4, 0.78, 0.8], trim: [0.86, 0.93, 0.92],
        // The FPV camera at the front of the canopy, tilted up for flying forward fast.
        cockpit: { eye: [0, 0.007, 0.024], width: 0.03, fpv: { tilt: 20 * Math.PI / 180, fov: 1.6 } },
        onboard: { eye: [0, 0.12, -0.35], pitchDown: 0.3, fov: 1.6 },
        chase: { distance: 0.7, height: 0.25 },
        startView: 'cockpit', // flown through its camera, like the real ones with goggles
      },
    },
  },
  {
    id: 'racer', category: 'drone', scale: 'rc', span: 0.21, mass: 0.45,
    flight: {
      model: 'quad', spec: RACER,
      look: {
        // Carbon frame, black canopy pod, black bells on red LED bases, red props.
        model: 'aircraft/racer',
        quad: { size: 0.21, duct: 0, motor: [0.05, 0.05, 0.055], prop: [0.95, 0.12, 0.08] },
        span: 0.21, length: 0.2, chord: 0.2, wingY: 0,
        fuselage: [0.06, 0.06, 0.065], wing: [0.07, 0.07, 0.075], trim: [0.09, 0.085, 0.085],
        // The FPV camera at the front of the pod, 5 mm over the props so the front ones show low
        // in its view, tilted up for flying fast; racers fly 25 to 40°.
        cockpit: { eye: [0, 0.027, 0.059], width: 0.04, fpv: { tilt: 30 * Math.PI / 180, fov: 1.6 } },
        onboard: { eye: [0, 0.25, -0.75], pitchDown: 0.3, fov: 1.6 },
        chase: { distance: 1.6, height: 0.45 },
        startView: 'cockpit',
      },
    },
  },
];

export const findAircraft = (id: string) => AIRCRAFT.find((a) => a.id === id);
export const isFlyable = (a: AircraftSpec) => !!a.flight;
/** Whether it is offered in this mode (flyable or not). */
export const offeredIn = (a: AircraftSpec, mode: FlightMode) => !a.modes || a.modes.includes(mode);
