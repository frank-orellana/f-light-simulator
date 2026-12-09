// Lift and drag of one lifting panel, at any angle of attack: attached flow below the stall,
// a flat plate beyond it, blended smoothly (Beard & McLain, "Small Unmanned Aircraft", ch. 4).
// RC planes fly in both regimes: knife edge, harrier, hover, tail slides.

export interface Airfoil {
  /** Lift coefficient at zero angle of attack: the camber. */
  cl0: number;
  /** Stall angle of attack, rad, either way from zero: where the flow separates. Lift peaks a
   *  degree or two before it. */
  stall: number;
  /** Drag coefficient with no lift. */
  cd0: number;
}

/** Typical RC airfoils. Aircraft data names one. */
export const AIRFOILS = {
  /** Flat sheet: foamies and 3D planes. */
  flat: { cl0: 0, stall: 0.19, cd0: 0.03 },
  symmetric: { cl0: 0, stall: 0.26, cd0: 0.016 },
  semiSymmetric: { cl0: 0.15, stall: 0.25, cd0: 0.018 },
  /** Trainers: lots of lift at low speed, gentle stall. */
  flatBottom: { cl0: 0.3, stall: 0.24, cd0: 0.02 },
  /** Full-size light aircraft (NACA 2412): at their Reynolds numbers, far less drag. */
  naca2412: { cl0: 0.22, stall: 0.27, cd0: 0.008 },
} satisfies Record<string, Airfoil>;
export type AirfoilName = keyof typeof AIRFOILS;

/** Span efficiency (Oswald): how far from ideal the lift is spread along the span. */
const OSWALD = 0.8;
/** How sharply the flow separates at the stall, 1/rad. Higher is more abrupt. */
const SEPARATION = 60;
/** Flat plate drag broadside on; less than 2 (infinite plate) because air spills round the ends. */
const PLATE_DRAG = 1.3;

/** Lift slope of a finite surface, per rad: less than 2π as the aspect ratio falls. */
export const liftSlope = (aspect: number) => (2 * Math.PI * aspect) / (aspect + 2);

/**
 * How much of a control surface's deflection acts as angle of attack, from the fraction of the
 * chord that moves (thin airfoil theory). A quarter-chord aileron gives about 0.6.
 */
export function flapEffectiveness(chordFraction: number) {
  const theta = Math.acos(2 * chordFraction - 1);
  return 1 - (theta - Math.sin(theta)) / Math.PI;
}

/** 0 while the flow is attached, 1 once separated, either side of zero. */
export function separation(alpha: number, stall: number) {
  const above = Math.exp(-SEPARATION * (alpha - stall));
  const below = Math.exp(SEPARATION * (alpha + stall));
  return (1 + above + below) / ((1 + above) * (1 + below));
}

/**
 * Writes [lift, drag] coefficients into out. alpha in rad, any value. camber: lift added
 * while the flow is attached (flaps); the stall stays at the same angle of attack.
 */
export function coefficients(alpha: number, foil: Airfoil, aspect: number, out: [number, number], camber = 0) {
  const a = Math.atan2(Math.sin(alpha), Math.cos(alpha)); // -π..π
  const attached = foil.cl0 + camber + liftSlope(aspect) * a;
  const sin = Math.sin(a);
  const plateLift = 2 * sin * Math.cos(a);
  const sigma = separation(a, foil.stall);
  out[0] = (1 - sigma) * attached + sigma * plateLift;
  out[1] = foil.cd0 + (1 - sigma) * attached * attached / (Math.PI * OSWALD * aspect)
    + sigma * PLATE_DRAG * sin * sin;
  return out;
}
