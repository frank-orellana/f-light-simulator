// Graphics and on-screen display (OSD) settings, saved in the profile. Every stored value is
// checked on load, so a corrupt or older profile falls back to defaults field by field.

/** Render resolution as a fraction of the screen's; 'auto' lets the renderer choose. */
export type RenderScale = 'auto' | 0.5 | 0.75 | 1;
export const RENDER_SCALES: RenderScale[] = ['auto', 0.5, 0.75, 1];

/** Frames drawn per second at most; 0 = no limit. Physics runs at its fixed rate regardless. */
export type FpsLimit = 0 | 30 | 60;
export const FPS_LIMITS: FpsLimit[] = [0, 30, 60];

/** Views whose field of view the player can widen or narrow. */
export const FOV_VIEWS = ['cockpit', 'onboard', 'chase'] as const;
export type FovView = typeof FOV_VIEWS[number];
/** Largest field-of-view change either way, in degrees. */
export const FOV_RANGE = 20;

export interface GraphicsSettings {
  renderScale: RenderScale;
  antialias: boolean;
  fpsLimit: FpsLimit;
  /** Degrees added to each view's own field of view. */
  fov: Record<FovView, number>;
}

export type Units = 'metric' | 'imperial' | 'knots';
export const UNITS: Units[] = ['metric', 'imperial', 'knots'];

// The stick positions are shown by the on-screen sticks (see Profile.touch), not the OSD.
// radioScreen: the screen of the radio in the pilot's hands, shown in the Ground view.
export const OSD_ITEMS = ['flightData', 'attitude', 'performance', 'radioScreen'] as const;
export type OsdItem = typeof OSD_ITEMS[number];

export const FLIGHT_DATA_FIELDS = ['height', 'speed', 'throttle'] as const;
export type FlightDataField = typeof FLIGHT_DATA_FIELDS[number];

/** Layouts follow the window's shape, so a narrow desktop window uses the portrait one. */
export type Orientation = 'landscape' | 'portrait';
export const ORIENTATIONS: Orientation[] = ['landscape', 'portrait'];

/**
 * Where an OSD element sits, as fractions of the screen (0..1). The same fraction of the
 * element's own size is its anchor, so x = 0 is flush left, 0.5 centred, 1 flush right.
 */
export interface OsdPlacement { x: number; y: number }

export interface OsdSettings {
  units: Units;
  /** How solid the elements' backgrounds are, 0 (clear) to 1; the text stays opaque. */
  opacity: number;
  show: Record<OsdItem, boolean>;
  flightData: Record<FlightDataField, boolean>;
  /** Only elements the player has moved; the others use the built-in default layout. */
  layouts: Record<Orientation, Partial<Record<OsdItem, OsdPlacement>>>;
}

export const defaultGraphics = (): GraphicsSettings => ({
  renderScale: 'auto', antialias: true, fpsLimit: 0, fov: { cockpit: 0, onboard: 0, chase: 0 },
});

export const defaultOsd = (): OsdSettings => ({
  units: 'metric',
  opacity: 0.25,
  show: { flightData: true, attitude: false, performance: false, radioScreen: true },
  flightData: { height: true, speed: true, throttle: false },
  layouts: { landscape: {}, portrait: {} },
});

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Obj : {});
const oneOf = <T>(v: unknown, allowed: readonly T[], fallback: T) => (allowed.includes(v as T) ? v as T : fallback);
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
const num = (v: unknown, min: number, max: number, fallback: number) =>
  (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);

/** Fills in every missing or invalid field with its default. */
export function normalizeGraphics(saved: unknown): GraphicsSettings {
  const s = obj(saved);
  const d = defaultGraphics();
  const fov = obj(s.fov);
  return {
    renderScale: oneOf(s.renderScale, RENDER_SCALES, d.renderScale),
    antialias: bool(s.antialias, d.antialias),
    fpsLimit: oneOf(s.fpsLimit, FPS_LIMITS, d.fpsLimit),
    fov: Object.fromEntries(FOV_VIEWS.map((v) => [v, num(fov[v], -FOV_RANGE, FOV_RANGE, 0)])) as Record<FovView, number>,
  };
}

/** Fills in every missing or invalid field with its default; drops unknown elements. */
export function normalizeOsd(saved: unknown): OsdSettings {
  const s = obj(saved);
  const d = defaultOsd();
  const show = obj(s.show);
  const fields = obj(s.flightData);
  const layouts = obj(s.layouts);
  const layout = (o: Orientation) => {
    const l = obj(layouts[o]);
    const out: Partial<Record<OsdItem, OsdPlacement>> = {};
    for (const item of OSD_ITEMS) {
      const p = obj(l[item]);
      if (typeof p.x === 'number' && typeof p.y === 'number') out[item] = { x: num(p.x, 0, 1, 0), y: num(p.y, 0, 1, 0) };
    }
    return out;
  };
  return {
    units: oneOf(s.units, UNITS, d.units),
    opacity: num(s.opacity, 0, 1, d.opacity),
    show: Object.fromEntries(OSD_ITEMS.map((i) => [i, bool(show[i], d.show[i])])) as Record<OsdItem, boolean>,
    flightData: Object.fromEntries(FLIGHT_DATA_FIELDS.map((f) => [f, bool(fields[f], d.flightData[f])])) as Record<FlightDataField, boolean>,
    layouts: { landscape: layout('landscape'), portrait: layout('portrait') },
  };
}
