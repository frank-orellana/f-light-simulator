// A place's settings: everything the builder needs beyond the public data (airport index, sources),
// one JSON file per place in place-settings/ (in Git: they are authored, like tracks). The UI's
// steps edit them; `pnpm places build <slug>` reads them. A field left out means Default: what the
// builder picks fresh for this kind of place at build time, never what an earlier build had, so a
// place on Default follows builder updates.
import { planAreas, validAreas, type SharpArea } from './sharpAreas.ts';
import { validFix, type SceneryFix } from './sceneryFixes.ts';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../paths.ts';
import { SPOT_KINDS, type SpotKind } from './simCore.ts';
import { BUILD_TARGETS } from './manifest.ts';
import type {
  BuildTarget, PlaceDetailPolygon, PlaceDetailTile, PlaceFlyingArea, PlaceManifest, PlaceTier,
} from './manifest.ts';

export const SETTINGS_DIR = process.env.F_LIGHT_PLACE_SETTINGS ?? join(ROOT, 'place-settings');
/** Download size budget of a place, MB (docs/todo/geodata.md, Decisions). */
export const DEFAULT_BUDGET_MB = 15;
/** World tiles baked around a place by default, km. */
export const DEFAULT_WORLD_KM = 10;

export const PLACE_KINDS = ['airport', 'nature', 'city', 'field'] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

/** A point given in a runway's axes: along metres from its middle, across to the right. */
export interface OnRunway { along: number; across: number }

/**
 * A start spot: on a runway, in its axes ('06/24': along points from 06 towards 24, facing that
 * way), or at points of the local frame (any place). The pilot is for RC kinds and drones; left
 * out, the builder puts it beside the start.
 */
export type SpotPlace =
  | { runway: string; start: OnRunway; pilot?: OnRunway & { height: number } }
  | { start: [number, number]; heading_deg: number; pilot?: [number, number] };
/** A kind's spot: its own, or the same as another kind's. */
export type SpotSetting = SpotPlace | { same: SpotKind };

/**
 * What a kind left on Default starts at: its own spot (the RC airplane beside the runway's first
 * end, the full-size airplane on its threshold), or the same as another kind's.
 */
export const DEFAULT_SPOT: Record<SpotKind, SpotKind | 'own'> = {
  rcAirplane: 'own', rcHelicopter: 'rcAirplane', drone: 'rcAirplane', airplane: 'own', helicopter: 'airplane',
};

/** The kind whose spot this one uses, following Same as and Default; throws if they go in a circle. */
export function spotSource(spots: Partial<Record<SpotKind, SpotSetting>> | undefined, kind: SpotKind): SpotKind {
  const seen: SpotKind[] = [];
  let k = kind;
  for (;;) {
    if (seen.includes(k)) throw new Error(`spots: ${[...seen, k].join(' → ')} go round in a circle`);
    seen.push(k);
    const s = spots?.[k];
    const next = s ? ('same' in s ? s.same : undefined) : DEFAULT_SPOT[k] === 'own' ? undefined : DEFAULT_SPOT[k] as SpotKind;
    if (!next) return k;
    k = next;
  }
}

/** A rectangle in the local frame: along and across a heading (deg from north), about centre. */
export interface AreaBox { centre: [number, number]; heading_deg: number; along: [number, number]; across: [number, number] }

export interface PlaceSettings {
  includeIntermediateZooms?: boolean;
  sharpAreas?: SharpArea[];
  sceneryFixes?: SceneryFix[];
  slug: string;
  kind: PlaceKind;
  name: string;
  /** Airport code the builder looks up (ICAO or FAA id); airports only. */
  code?: string;
  /** Where the place is: the airport's reference point, or the point picked. */
  lat: number;
  lon: number;
  /** The local frame's origin when it must not be lat, lon (a map whose structures are measured from it). */
  origin?: { lat: number; lon: number; elevation_m: number };
  tier?: PlaceTier;
  /** Photo source baked into the place; absent: none, the game streams world photos (as for any airport). */
  imagerySourceId?: string;
  /** World tiles baked around the place, km; absent: DEFAULT_WORLD_KM. */
  worldReach_km?: number;
  /** Photo ring half sizes, m; absent: auto from the runway span. */
  rings?: { pilot?: number; near?: number; far?: number };
  /** Streamed detail zone; radius 0 turns it off. Absent: the builder's rule. */
  detailZone?: { radius_m?: number; maxZoom?: number };
  detailPolygons?: PlaceDetailPolygon[];
  detailTiles?: PlaceDetailTile[];
  /** Each kind of aircraft's start spot; a kind left out is on Default (DEFAULT_SPOT). */
  spots?: Partial<Record<SpotKind, SpotSetting>>;
  /** The RC pilot's square; absent: around the pilot. */
  flyingArea?: PlaceFlyingArea;
  /** The hour that it is always there, by the sun (highest at 12); absent: noon. */
  sunHour?: number;
  /** Build buildings, trees and water; absent: yes where the region has sources. */
  features?: boolean;
  /** Which buildings are the airport's, and where no trees grow; absent: near the runways. */
  featureAreas?: { airport?: AreaBox[]; treeless?: AreaBox[] };
  /** The laser scan that says what the airport's buildings look like: a project's name in USGS's public bucket, such as MA_CentralEastern_1_2021; absent: guessed from their size. */
  airportScan?: string;
  /**
   * How far the place's own trees go, m each way round the RC pilot; absent: the region's rule (2,500). The world's
   * thinner forest stands beyond: less where the place is mostly seen from the air.
   */
  treeReach_m?: number;
  /** Where the water comes from: OpenStreetMap has outlines, for pools seen close by; absent: the region's source. */
  waterSource?: 'openstreetmap';
  /** Download budget, MB; 0: no limit; absent: the default (DEFAULT_BUDGET_MB). */
  budget_mb?: number;
  /**
   * Published: listed in the places index every build downloads from. In dev that index is this tool's
   * (PLACES_BASE_URL); in prod it will be R2 behind the CDN. Absent: not published.
   */
  online?: boolean;
  /**
   * The builds whose package includes the place (DECISIONS.md, "Places bundled per build").
   * Absent or empty: online only, downloaded when flown. Only a shippable place may be bundled.
   */
  bundleIn?: BuildTarget[];
  created: string;
  updated: string;
}

/** The longest name a place may have. */
export const NAME_MAX = 100;

const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;

export function slugFor(text: string): string {
  return text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'place';
}

function fileOf(slug: string): string {
  if (!SLUG.test(slug)) throw new Error(`invalid place slug: ${slug}`);
  return join(SETTINGS_DIR, `${slug}.json`);
}

export function readSettings(slug: string): PlaceSettings | null {
  const f = fileOf(slug);
  if (!existsSync(f)) return null;
  return JSON.parse(readFileSync(f, 'utf8')) as PlaceSettings;
}

export function listSettings(): PlaceSettings[] {
  if (!existsSync(SETTINGS_DIR)) return [];
  return readdirSync(SETTINGS_DIR)
    .filter((n) => n.endsWith('.json'))
    .flatMap((n) => {
      try {
        return [JSON.parse(readFileSync(join(SETTINGS_DIR, n), 'utf8')) as PlaceSettings];
      } catch {
        return [];
      }
    });
}

/** The place whose slug or airport code this is ('KGHG', 'GHG', 'marshfield'); all: listSettings(), for many at once. */
export function findSettings(code: string, all = listSettings()): PlaceSettings | null {
  const c = code.trim().toUpperCase();
  const slug = code.trim().toLowerCase();
  return all.find((s) => s.slug === slug)
    ?? all.find((s) => s.code && (s.code === c || s.code === `K${c}` || `K${s.code}` === c))
    ?? null;
}

/** What a place's last build chose, as settings: for a place built before it had a settings file. */
export function settingsFromManifest(m: PlaceManifest): PlaceSettings {
  const zone = m.detailZones?.[0];
  const ring = (name: string) => m.imagery?.rings.find((r) => r.name === name)?.half_m;
  const rings = { pilot: ring('pilot'), near: ring('near'), far: ring('far') };
  const kind: PlaceKind = m.kind === 'airport' ? 'airport' : 'nature';
  return {
    slug: m.slug,
    kind,
    name: m.name,
    ...(m.airport?.icao ? { code: m.airport.icao } : {}),
    lat: m.origin.lat,
    lon: m.origin.lon,
    ...(m.tier ? { tier: m.tier } : {}),
    ...(m.imagery?.rings[0] ? { imagerySourceId: m.imagery.rings[0].sourceId } : {}),
    ...(m.worldReach_m ? { worldReach_km: m.worldReach_m / 1000 } : {}),
    ...(m.imagery ? { rings: Object.fromEntries(Object.entries(rings).filter(([, v]) => v !== undefined)) } : {}),
    ...(zone ? { detailZone: { radius_m: zone.radius_m, maxZoom: zone.maxZoom } } : {}),
    ...(m.detailPolygons?.length ? { detailPolygons: m.detailPolygons } : {}),
    ...(m.detailTiles?.length ? { detailTiles: m.detailTiles } : {}),
    ...(m.flyingArea ? { flyingArea: m.flyingArea } : {}),
    ...(m.sunHour !== undefined ? { sunHour: m.sunHour } : {}),
    ...(m.features ? {} : { features: false }),
    online: true, // every built place was in the dev index before places had settings
    ...(m.bundleIn?.length ? { bundleIn: m.bundleIn } : {}),
    created: m.built,
    updated: m.built,
  };
}

const finite = (...v: unknown[]) => v.every((n) => typeof n === 'number' && Number.isFinite(n));

/** Problems with a settings change, in plain words; empty when it may be saved. */
export function checkSettings(s: Partial<PlaceSettings>): string[] {
  const errors: string[] = [];
  if (s.includeIntermediateZooms !== undefined && typeof s.includeIntermediateZooms !== 'boolean') errors.push('includeIntermediateZooms: expected a boolean');
  if (s.sharpAreas !== undefined && !validAreas(s.sharpAreas)) errors.push('sharpAreas: invalid shape, coordinates or zoom');
  if (s.sharpAreas?.length && !errors.length && s.imagerySourceId && s.lat !== undefined && s.lon !== undefined) {
    try {
      planAreas({ lat: s.origin?.lat ?? s.lat, lon: s.origin?.lon ?? s.lon, elevation: 0 }, s.sharpAreas, s.tier, 19, 0, s.includeIntermediateZooms);
    } catch (e) { errors.push((e as Error).message); }
  }
  if (s.sceneryFixes !== undefined && (!Array.isArray(s.sceneryFixes) || s.sceneryFixes.length > 256 || !s.sceneryFixes.every(validFix))) {
    errors.push('sceneryFixes: expected up to 256 polygons or building centres');
  }
  if (s.name !== undefined && !(typeof s.name === 'string' && s.name.trim() && s.name.length <= NAME_MAX)) errors.push(`name: 1 to ${NAME_MAX} characters`);
  if (s.kind !== undefined && !(PLACE_KINDS as readonly string[]).includes(s.kind)) errors.push(`kind: one of ${PLACE_KINDS.join(', ')}`);
  if (s.lat !== undefined && !(Number.isFinite(s.lat) && Math.abs(s.lat) <= 85)) errors.push('lat: -85 to 85');
  if (s.lon !== undefined && !(Number.isFinite(s.lon) && Math.abs(s.lon) <= 180)) errors.push('lon: -180 to 180');
  if (s.code !== undefined && !/^[A-Z0-9-]{2,10}$/.test(s.code)) errors.push('code: 2 to 10 letters or digits');
  if (s.kind === 'airport' && s.code === undefined && s.slug !== undefined) errors.push('code: an airport needs its code');
  if (s.tier !== undefined && !['hero', 'high', 'medium', 'low'].includes(s.tier)) errors.push('tier: hero, high, medium or low');
  if (s.sunHour !== undefined && !(s.sunHour >= 8 && s.sunHour <= 16)) errors.push('sunHour: 8 to 16');
  if (s.airportScan !== undefined && !/^\w{3,80}$/.test(s.airportScan)) errors.push('airportScan: the name of a USGS scan, such as MA_CentralEastern_1_2021');
  if (s.treeReach_m !== undefined && !(s.treeReach_m >= 300 && s.treeReach_m <= 2500)) errors.push('treeReach_m: 300 to 2500');
  if (s.waterSource !== undefined && s.waterSource !== 'openstreetmap') errors.push('waterSource: openstreetmap, or none for the region\'s own');
  if (s.worldReach_km !== undefined && !(s.worldReach_km >= 0 && s.worldReach_km <= 60)) errors.push('worldReach_km: 0 to 60');
  for (const [k, v] of Object.entries(s.rings ?? {})) {
    if (v !== undefined && !(Number.isFinite(v) && v >= 100 && v <= 8000)) errors.push(`rings.${k}: 100 to 8000 m`);
  }
  const dz = s.detailZone;
  if (dz?.radius_m !== undefined && !(dz.radius_m >= 0 && dz.radius_m <= 10000)) errors.push('detailZone.radius_m: 0 to 10000');
  if (dz?.maxZoom !== undefined && !(Number.isInteger(dz.maxZoom) && dz.maxZoom >= 13 && dz.maxZoom <= 16)) errors.push('detailZone.maxZoom: 13 to 16');
  if (s.origin !== undefined && !finite(s.origin.lat, s.origin.lon, s.origin.elevation_m)) errors.push('origin: lat, lon and elevation_m');
  if (s.flyingArea !== undefined && !(finite(s.flyingArea.x, s.flyingArea.z, s.flyingArea.half_m) && s.flyingArea.half_m > 0)) {
    errors.push('flyingArea: x, z and half_m');
  }
  for (const [kind, sp] of Object.entries(s.spots ?? {}) as [string, SpotSetting][]) {
    if (!(SPOT_KINDS as readonly string[]).includes(kind)) {
      errors.push(`spots: no aircraft kind ${kind}`);
      continue;
    }
    const ok = 'same' in sp
      ? (SPOT_KINDS as readonly string[]).includes(sp.same) && sp.same !== kind
      : 'runway' in sp
        ? typeof sp.runway === 'string' && finite(sp.start?.along, sp.start?.across)
          && (sp.pilot === undefined || finite(sp.pilot.along, sp.pilot.across, sp.pilot.height))
        : finite(...(sp.start ?? []), sp.heading_deg) && sp.start?.length === 2
          && (sp.pilot === undefined || (sp.pilot.length === 2 && finite(...sp.pilot)));
    if (!ok) errors.push(`spots.${kind}: the same as another kind, a runway with start along and across, or start and heading_deg`);
  }
  try {
    for (const k of SPOT_KINDS) spotSource(s.spots, k);
  } catch (e) {
    errors.push((e as Error).message);
  }
  if (s.bundleIn !== undefined && !(Array.isArray(s.bundleIn)
    && s.bundleIn.every((t) => (BUILD_TARGETS as readonly string[]).includes(t))
    && new Set(s.bundleIn).size === s.bundleIn.length)) {
    errors.push(`bundleIn: a list of build targets, each once (${BUILD_TARGETS.join(', ')})`);
  }
  if (s.budget_mb !== undefined && !(s.budget_mb >= 0 && s.budget_mb <= 2000)) errors.push('budget_mb: 0 (no limit) to 2000');
  return errors;
}

/** Fields whose value is null in a patch are reset to Default (removed). */
export type SettingsPatch = { [K in keyof PlaceSettings]?: PlaceSettings[K] | null };

export function saveSettings(slug: string, patch: SettingsPatch, base?: Omit<PlaceSettings, 'created' | 'updated'> & Partial<PlaceSettings>): PlaceSettings {
  const now = new Date().toISOString();
  const was = readSettings(slug);
  if (!was && !base) throw new Error(`no settings for ${slug}`);
  const next: Record<string, unknown> = { ...(was ?? { created: now, ...base }) };
  for (const [k, v] of Object.entries(patch)) {
    if (k === 'slug' || k === 'created' || k === 'updated') continue;
    if (v === null) delete next[k];
    else next[k] = v;
  }
  next.slug = slug;
  next.updated = now;
  const errors = checkSettings(next);
  if (errors.length) throw new Error(errors.join('; '));
  mkdirSync(SETTINGS_DIR, { recursive: true });
  writeFileSync(fileOf(slug), JSON.stringify(next, null, 2) + '\n');
  return next as unknown as PlaceSettings;
}

export function deleteSettings(slug: string): void {
  rmSync(fileOf(slug), { force: true });
}

/** Where a place is, for the world-tile tools: its code, slug, frame origin and world reach, m. */
export function placeLocation(code: string, all?: PlaceSettings[]) {
  const s = findSettings(code, all);
  return s && {
    icao: s.code ?? code,
    slug: s.slug,
    origin: s.origin ?? { lat: s.lat, lon: s.lon, elevation_m: 0 },
    worldReach_m: (s.worldReach_km ?? DEFAULT_WORLD_KM) * 1000,
    imagerySourceId: s.imagerySourceId,
    kind: s.kind,
    spots: s.spots,
    name: s.name,
  };
}
