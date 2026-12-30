// Graphics and on-screen display (OSD) settings, saved in the profile. Every stored value is
// checked on load, so a corrupt or older profile falls back to defaults field by field.

import { AIRCRAFT_CATEGORIES, type AircraftCategory } from './aircraft.ts';
import { DETAILS, type Detail } from './levels.ts';

/**
 * Render resolution as a fraction of the screen's; 'auto' lets the renderer choose. Above 1
 * it is supersampling: drawn finer than the screen and scaled down, smoother edges (Ultra).
 */
export type RenderScale = 'auto' | 0.5 | 0.75 | 1 | 1.5;
export const RENDER_SCALES: RenderScale[] = ['auto', 0.5, 0.75, 1, 1.5];

/** Frames drawn per second at most; 0 = no limit. Physics runs at its fixed rate regardless. */
export type FpsLimit = 0 | 30 | 60;
export const FPS_LIMITS: FpsLimit[] = [0, 30, 60];

/**
 * Views whose field of view the player can widen or narrow. The ground's follows the aircraft's
 * distance by itself: its change multiplies that (groundZoom).
 */
export const FOV_VIEWS = ['ground', 'cockpit', 'onboard', 'chase'] as const;
export type FovView = typeof FOV_VIEWS[number];
/** Largest field-of-view change either way, in degrees. */
export const FOV_RANGE = 20;
/** How many times nearer the ground view shows things for a change in degrees: 4 at one end, 1/4 at the other. */
export const groundZoom = (degrees: number) => 2 ** (-degrees / 10);

/** How sharp and smooth the radio screen's video is; see render/radioScreen.ts. */
export type VideoQuality = 'low' | 'medium' | 'high';
export const VIDEO_QUALITIES: VideoQuality[] = ['low', 'medium', 'high'];

/** How much scenery is drawn: trees, and how far houses and trees show; see render/field.ts. */
export type SceneryDetail = Detail;
export const SCENERY_DETAILS: SceneryDetail[] = [...DETAILS];

/** What casts shadows in the sun: nothing, the aircraft only, or the scenery too; see render/sun.ts. */
export type ShadowDetail = 'off' | 'aircraft' | 'all';
export const SHADOW_DETAILS: ShadowDetail[] = ['off', 'aircraft', 'all'];

/**
 * Where distant trees are kept from flickering as the view turns, at some cost in fps; see
 * render/softEdges.ts. On a flat screen only with MSAA.
 */
export type SteadyTrees = 'off' | 'vr' | 'always';
export const STEADY_TREES: SteadyTrees[] = ['off', 'vr', 'always'];

/**
 * How jagged edges are smoothed: in the finished picture (fxaa, render/fxaa.ts), cheap where there are many trees on
 * most devices, or by drawing them with 4 samples a pixel (msaa), sharper on thin lines. Not fxaa in VR or goggles.
 */
export type Antialias = 'off' | 'fxaa' | 'msaa';
export const ANTIALIASES: Antialias[] = ['off', 'fxaa', 'msaa'];

/** The trees' colours. */
export type Season = 'summer' | 'autumn';
export const SEASONS: Season[] = ['summer', 'autumn'];

/**
 * For FPV goggles or a phone headset fed this screen (HDMI, or a phone in a headset): the view
 * drawn twice side by side, the same image (duplicate) or one for each eye (stereo). Not in
 * WebXR, which has its own two views. See render/goggles.ts.
 */
export type GogglesView = 'off' | 'duplicate' | 'stereo';
export const GOGGLES_VIEWS: GogglesView[] = ['off', 'duplicate', 'stereo'];

export interface GraphicsSettings {
  renderScale: RenderScale;
  antialias: Antialias;
  fpsLimit: FpsLimit;
  /** Degrees added to each view's own field of view. */
  fov: Record<FovView, number>;
  radioVideo: VideoQuality;
  scenery: SceneryDetail;
  shadows: ShadowDetail;
  steadyTrees: SteadyTrees;
  season: Season;
  goggles: GogglesView;
  /**
   * The game chose the preset (see presetOf) and may lower it if the game runs slowly, or raise it (autoPreset.ts).
   * False once the player changes any graphics setting.
   */
  autoPreset: boolean;
}

/**
 * Graphics presets: the settings that trade looks for speed. The frame-rate limit (battery)
 * and the field of view (taste) are the player's and are left alone. More settings join
 * the presets as the graphics grow (texture quality). The season is taste too, the goggles
 * the player's hardware, and steady trees are for whom the flicker bothers.
 * Ultra is for strong graphics cards: no device starts on it, and an automatic preset only reaches it where the
 * browser times the card and there is clear room (autoPreset.ts).
 */
export const GRAPHICS_PRESETS = ['low', 'medium', 'high', 'ultra'] as const;
export type GraphicsPreset = typeof GRAPHICS_PRESETS[number];
type PresetValues = Pick<GraphicsSettings, 'renderScale' | 'antialias' | 'radioVideo' | 'scenery' | 'shadows'>;
export const PRESETS: Record<GraphicsPreset, PresetValues> = {
  low: { renderScale: 'auto', antialias: 'off', radioVideo: 'low', scenery: 'low', shadows: 'off' },
  medium: { renderScale: 'auto', antialias: 'fxaa', radioVideo: 'medium', scenery: 'medium', shadows: 'aircraft' },
  high: { renderScale: 1, antialias: 'fxaa', radioVideo: 'high', scenery: 'high', shadows: 'all' },
  ultra: { renderScale: 1.5, antialias: 'msaa', radioVideo: 'high', scenery: 'ultra', shadows: 'all' },
};

/**
 * A preset's values on a phone or tablet: no supersampling. Its pixels are too small for it to be seen (100 and 150 %
 * looked the same on the S21 Ultra at three times the size), and it cost a third of Ultra's frames there. MSAA in
 * place of FXAA, which on their graphics chips is the slower of the two (docs/PERFORMANCE.md, "High's trees and FXAA").
 */
const onPhone = (p: GraphicsPreset): PresetValues =>
  ({ ...PRESETS[p], ...(PRESETS[p].renderScale === 1.5 && { renderScale: 1 }), ...(PRESETS[p].antialias === 'fxaa' && { antialias: 'msaa' }) });

/** The preset these settings match, on a computer or a phone, or custom when the player changed any of its values. */
export function presetOf(g: GraphicsSettings): GraphicsPreset | 'custom' {
  return GRAPHICS_PRESETS.find((p) => [PRESETS[p], onPhone(p)].some((values) => (Object.keys(values) as (keyof PresetValues)[])
    .every((k) => values[k] === g[k]))) ?? 'custom';
}
/** phone: the device is pointed at with a finger. */
export const withPreset = (g: GraphicsSettings, preset: GraphicsPreset, autoPreset: boolean, phone = false): GraphicsSettings =>
  ({ ...g, ...(phone ? onPhone(preset) : PRESETS[preset]), autoPreset });
/** The next preset down, or null at the lowest or when the settings are custom. */
export function lowerPreset(g: GraphicsSettings): GraphicsPreset | null {
  const i = GRAPHICS_PRESETS.indexOf(presetOf(g) as GraphicsPreset);
  return i > 0 ? GRAPHICS_PRESETS[i - 1] : null;
}

/**
 * Whether a device holds the frame rate at 30 (a phone in low-power mode): the averages
 * before and after lowering the quality are both that, so lowering it did not help.
 */
export function heldAt30(before: number, after: number) {
  const at30 = (fps: number) => fps >= 28 && fps <= 31;
  return at30(before) && at30(after);
}

/** Seconds of frame rates frameRateVerdict looks at, at most. */
const FRAME_RATE_SECONDS = 20;

/**
 * Whether an automatic graphics preset should step down, from the frame rates of the last
 * seconds (one a second, newest last): the average of the stretch judged, and slow when it was
 * too slow; undefined while too few seconds are in. From the quickest check:
 * - far too slow: each of the last 5 seconds under 24 fps, averaging under 15 (a budget phone
 *   that started on Medium at 4 to 18 fps);
 * - too slow to fly: the last 10 averaging under 20;
 * - slower than wanted: the last 20 averaging under `wanted` (40 fps, or most of a headset's).
 * One slow second among fast ones (a hitch, the scenery being built) never passes the first,
 * and is a tenth or less of the others.
 */
export function frameRateVerdict(recent: readonly number[], wanted: number): { average: number; slow: boolean } | undefined {
  const average = (seconds: number) => recent.slice(-seconds).reduce((a, b) => a + b, 0) / seconds;
  if (recent.length >= 5 && Math.max(...recent.slice(-5)) < 24 && average(5) < 15) return { average: average(5), slow: true };
  if (recent.length >= 10 && average(10) < 20) return { average: average(10), slow: true };
  if (recent.length < FRAME_RATE_SECONDS) return undefined;
  const all = average(FRAME_RATE_SECONDS);
  return { average: all, slow: all < wanted };
}

export type Units = 'metric' | 'imperial' | 'knots';
export const UNITS: Units[] = ['metric', 'imperial', 'knots'];

// The stick positions are shown by the on-screen sticks (see Profile.touch), not the OSD.
// radioScreen: the screen of the radio in the pilot's hands, shown in the Ground view.
// homeArrow: points to the start from the screen's edge while it is out of sight; it is
// placed by where the start is, not by the layout.
// race: the race's clock, lap, gate and lap times, in races only.
// controls: an airplane's throttle lever, rudder pedals, and yoke or stick, as the pilot moves them.
// droneOsd: the OSD in an RC aircraft's video: a drone's or RC helicopter's FPV camera, an RC airplane's onboard one (horizon, crosshair, battery, mode, timer, warnings),
// in place of the attitude indicator.
export const OSD_ITEMS = ['flightData', 'attitude', 'performance', 'radioScreen', 'race', 'homeArrow', 'controls', 'droneOsd'] as const;
/** The elements the player places (see OsdSettings.layouts). */
export type PlacedOsdItem = Exclude<OsdItem, 'homeArrow'>;
export const PLACED_OSD_ITEMS = OSD_ITEMS.filter((i): i is PlacedOsdItem => i !== 'homeArrow');
export type OsdItem = typeof OSD_ITEMS[number];
/** Elements that belong to some kinds of aircraft only; the others are for every aircraft. */
export const OSD_ITEM_CATEGORIES: Partial<Record<OsdItem, AircraftCategory[]>> = {
  attitude: ['airplane', 'helicopter'], controls: ['airplane'], droneOsd: ['drone', 'helicopter', 'airplane'],
};
/** Whether an element is drawn for an aircraft of this category. */
export const osdItemFor = (item: OsdItem, category: AircraftCategory) => OSD_ITEM_CATEGORIES[item]?.includes(category) ?? true;

// distance: from the start, horizontally.
/** mode: the assist level flown, for aircraft that have them (assist.ts). */
// battery: volts under load and the charge left; current: amps drawn; rpm: the motor's or
// engine's. Shown for aircraft whose model has them (AircraftState.power); battery: electric only.
// timer: the flight timer, time flown with the throttle up (as a radio's or Betaflight's).
export const FLIGHT_DATA_FIELDS = ['height', 'speed', 'distance', 'throttle', 'mode', 'battery', 'current', 'rpm', 'timer'] as const;
export type FlightDataField = typeof FLIGHT_DATA_FIELDS[number];

/** Layouts follow the window's shape, so a narrow desktop window uses the portrait one. */
export type Orientation = 'landscape' | 'portrait';
export const ORIENTATIONS: Orientation[] = ['landscape', 'portrait'];

/**
 * Where an OSD element sits, as fractions of the screen (0..1). The same fraction of the
 * element's own size is its anchor, so x = 0 is flush left, 0.5 centred, 1 flush right.
 * The radio screen alone is placed by its middle, and has its size (OSD_SCALE) here too, each
 * window shape its own (apps/web ui/osd/radioPlace.ts); without a size it is at its default.
 */
export interface OsdPlacement { x: number; y: number; scale?: number }

/** One kind of aircraft's layout: where its elements sit, and how large they are drawn. */
export interface OsdLayout {
  /** Only elements the player has moved; the others use the built-in default layout. */
  places: Record<Orientation, Partial<Record<PlacedOsdItem, OsdPlacement>>>;
  /** Elements drawn larger or smaller than usual (OSD_SCALE, 1: as built); the others at 1. */
  itemScale: Partial<Record<PlacedOsdItem, number>>;
}
export const emptyOsdLayout = (): OsdLayout => ({ places: { landscape: {}, portrait: {} }, itemScale: {} });

export interface OsdSettings {
  units: Units;
  /** How solid the elements' backgrounds are, 0 (clear) to 1; the text stays opaque. */
  opacity: number;
  /** Elements whose background differs from opacity's (0..1); the others follow it. */
  itemOpacity: Partial<Record<PlacedOsdItem, number>>;
  show: Record<OsdItem, boolean>;
  flightData: Record<FlightDataField, boolean>;
  /**
   * Layouts per kind of aircraft (the user's decision of 2026-12-13): airplanes, helicopters
   * and drones each keep their own. Only kinds the player has laid out are here; the others
   * use their default layout.
   */
  layouts: Partial<Record<AircraftCategory, OsdLayout>>;
}

/** Medium until the web app guesses better for the device; see platform/device.ts. */
export const defaultGraphics = (): GraphicsSettings => ({
  ...PRESETS.medium, steadyTrees: 'vr', season: 'autumn', goggles: 'off', fpsLimit: 0, fov: { ground: 0, cockpit: 0, onboard: 0, chase: 0 }, autoPreset: true,
});

let frameRateByDefault = false;
/** Dev builds start with the frame rate shown (main.ts); the player can still turn it off. */
export function showFrameRateByDefault(on: boolean) {
  frameRateByDefault = on;
}

export const defaultOsd = (): OsdSettings => ({
  units: 'metric',
  opacity: 0.25,
  itemOpacity: {},
  show: { flightData: true, attitude: false, performance: frameRateByDefault, radioScreen: true, race: true, homeArrow: true, controls: false, droneOsd: true },
  flightData: { height: true, speed: true, distance: true, throttle: false, mode: true, battery: true, current: false, rpm: false, timer: false },
  layouts: {},
});

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Obj : {});
const oneOf = <T>(v: unknown, allowed: readonly T[], fallback: T) => (allowed.includes(v as T) ? v as T : fallback);
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
const num = (v: unknown, min: number, max: number, fallback: number) =>
  (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);

/** The sizes an OSD element can be drawn at, as a share of its usual size. */
export const OSD_SCALE = { min: 0.5, max: 3 } as const;
/** A kind of aircraft's layout: its own, else the empty one (every element in its default place). */
export const osdLayoutOf = (osd: OsdSettings, category: AircraftCategory): OsdLayout => osd.layouts[category] ?? emptyOsdLayout();
/** How large an element is drawn for a kind of aircraft: its own setting, else its usual size. */
export const osdScale = (osd: OsdSettings, category: AircraftCategory, item: PlacedOsdItem) =>
  osdLayoutOf(osd, category).itemScale[item] ?? 1;

/** Fills in every missing or invalid field with its default. */
export function normalizeGraphics(saved: unknown): GraphicsSettings {
  const s = obj(saved);
  const d = defaultGraphics();
  const fov = obj(s.fov);
  const renderScale = oneOf(s.renderScale, RENDER_SCALES, d.renderScale);
  const radioVideo = oneOf(s.radioVideo, VIDEO_QUALITIES, d.radioVideo);
  // Saved before scenery was a setting: the one of the preset the rest matches, so it stays that preset.
  const matching = GRAPHICS_PRESETS.find((p) => [PRESETS[p], onPhone(p)].some((v) => v.renderScale === renderScale && v.radioVideo === radioVideo)
    && (s.scenery === undefined || PRESETS[p].scenery === s.scenery));
  // Saved when it was only on (MSAA) or off: as it was.
  const antialias = typeof s.antialias === 'boolean' ? (s.antialias ? 'msaa' : 'off') : oneOf(s.antialias, ANTIALIASES, d.antialias);
  const scenery = oneOf(s.scenery, SCENERY_DETAILS, matching ? PRESETS[matching].scenery : d.scenery);
  // Likewise before shadows were.
  const kept = matching && PRESETS[matching].scenery === scenery;
  const shadows = oneOf(s.shadows, SHADOW_DETAILS, kept ? PRESETS[matching].shadows : d.shadows);
  return {
    renderScale,
    antialias,
    fpsLimit: oneOf(s.fpsLimit, FPS_LIMITS, d.fpsLimit),
    fov: Object.fromEntries(FOV_VIEWS.map((v) => [v, num(fov[v], -FOV_RANGE, FOV_RANGE, 0)])) as Record<FovView, number>,
    radioVideo,
    scenery,
    shadows,
    steadyTrees: oneOf(s.steadyTrees, STEADY_TREES, d.steadyTrees),
    season: oneOf(s.season, SEASONS, d.season),
    goggles: oneOf(s.goggles, GOGGLES_VIEWS, d.goggles),
    // Settings saved before presets existed were the player's own: leave them alone.
    autoPreset: bool(s.autoPreset, saved === undefined),
  };
}

/** How solid an element's background is: its own setting, else the one for all. */
export const osdOpacity = (osd: OsdSettings, item: PlacedOsdItem) => osd.itemOpacity[item] ?? osd.opacity;

/** One layout, checked: unknown elements and invalid places or sizes dropped. */
function normalizeLayout(places: unknown, itemScale: unknown): OsdLayout {
  const all = obj(places);
  const scales = obj(itemScale);
  const layout = (o: Orientation) => {
    const l = obj(all[o]);
    const out: Partial<Record<PlacedOsdItem, OsdPlacement>> = {};
    for (const item of PLACED_OSD_ITEMS) {
      const p = obj(l[item]);
      if (typeof p.x !== 'number' || typeof p.y !== 'number') continue;
      out[item] = { x: num(p.x, 0, 1, 0), y: num(p.y, 0, 1, 0) };
      if (item === 'radioScreen' && typeof p.scale === 'number') out[item].scale = num(p.scale, OSD_SCALE.min, OSD_SCALE.max, 1);
    }
    return out;
  };
  return {
    places: { landscape: layout('landscape'), portrait: layout('portrait') },
    itemScale: Object.fromEntries(PLACED_OSD_ITEMS.filter((i) => typeof scales[i] === 'number')
      .map((i) => [i, num(scales[i], OSD_SCALE.min, OSD_SCALE.max, 1)])),
  };
}
const isEmptyLayout = (l: OsdLayout) => !Object.keys(l.itemScale).length
  && ORIENTATIONS.every((o) => !Object.keys(l.places[o]).length);

/**
 * Fills in every missing or invalid field with its default; drops unknown elements. Settings
 * saved before layouts were per kind of aircraft had one layout: it becomes each kind's own,
 * so nothing the player placed moves.
 */
export function normalizeOsd(saved: unknown): OsdSettings {
  const s = obj(saved);
  const d = defaultOsd();
  const show = obj(s.show);
  const fields = obj(s.flightData);
  const itemOpacity = obj(s.itemOpacity);
  const layouts: Partial<Record<AircraftCategory, OsdLayout>> = {};
  const savedLayouts = obj(s.layouts);
  if ('landscape' in savedLayouts || 'portrait' in savedLayouts || 'itemScale' in s) {
    // Saved before layouts were per kind of aircraft: { landscape, portrait } and one itemScale.
    const legacy = normalizeLayout(savedLayouts, s.itemScale);
    if (!isEmptyLayout(legacy)) for (const c of AIRCRAFT_CATEGORIES) layouts[c] = normalizeLayout(savedLayouts, s.itemScale); // a fresh copy each: src/ has no structuredClone (ES2022 only)
  } else {
    for (const c of AIRCRAFT_CATEGORIES) {
      const l = obj(savedLayouts[c]);
      const layout = normalizeLayout(l.places, l.itemScale);
      if (!isEmptyLayout(layout)) layouts[c] = layout;
    }
  }
  return {
    units: oneOf(s.units, UNITS, d.units),
    opacity: num(s.opacity, 0, 1, d.opacity),
    itemOpacity: Object.fromEntries(PLACED_OSD_ITEMS.filter((i) => typeof itemOpacity[i] === 'number')
      .map((i) => [i, num(itemOpacity[i], 0, 1, d.opacity)])),
    show: Object.fromEntries(OSD_ITEMS.map((i) => [i, bool(show[i], d.show[i])])) as Record<OsdItem, boolean>,
    flightData: Object.fromEntries(FLIGHT_DATA_FIELDS.map((f) => [f, bool(fields[f], d.flightData[f])])) as Record<FlightDataField, boolean>,
    layouts,
  };
}
