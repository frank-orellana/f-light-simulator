// What the geodata UI keeps about a place between builds: its kind, the choices made in its steps,
// and the place itself before its first build. One JSON file per place in data/place-settings/.
// A field left out means Default: what the builder (recipe, region, tier) picks at build time,
// so a place on Default follows builder updates.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA } from '../paths.ts';
import type { PlaceTier } from './manifest.ts';

export const SETTINGS_DIR = join(DATA, 'place-settings');
/** Download size budget of a place, MB (docs/todo/geodata.md, Decisions). */
export const DEFAULT_BUDGET_MB = 15;

export const PLACE_KINDS = ['airport', 'nature', 'city', 'field'] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

export interface PlaceSettings {
  slug: string;
  kind: PlaceKind;
  name: string;
  /** Airport code the builder looks up (ICAO or FAA id); absent for other kinds. */
  code?: string;
  lat: number;
  lon: number;
  tier?: PlaceTier;
  /** Photo source id; '' builds without photos; absent: the recipe's or region's. */
  imagerySourceId?: string;
  /** World tiles baked around the place, km; absent: the recipe's worldReach. */
  worldReach_km?: number;
  /** Photo ring half sizes, m; absent: auto from the runway span. */
  rings?: { pilot?: number; near?: number; far?: number };
  /** Streamed detail zone; radius 0 turns it off. Absent: the builder's rule. */
  detailZone?: { radius_m?: number; maxZoom?: number };
  /** Build buildings, trees and water; absent: yes where the region has sources. */
  features?: boolean;
  /** Download budget, MB; 0: no limit; absent: the default (DEFAULT_BUDGET_MB). */
  budget_mb?: number;
  created: string;
  updated: string;
}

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

/** Problems with a settings change, in plain words; empty when it may be saved. */
export function checkSettings(s: Partial<PlaceSettings>): string[] {
  const errors: string[] = [];
  if (s.kind !== undefined && !(PLACE_KINDS as readonly string[]).includes(s.kind)) errors.push(`kind: one of ${PLACE_KINDS.join(', ')}`);
  if (s.lat !== undefined && !(Number.isFinite(s.lat) && Math.abs(s.lat) <= 85)) errors.push('lat: -85 to 85');
  if (s.lon !== undefined && !(Number.isFinite(s.lon) && Math.abs(s.lon) <= 180)) errors.push('lon: -180 to 180');
  if (s.code !== undefined && !/^[A-Z0-9-]{2,10}$/.test(s.code)) errors.push('code: 2 to 10 letters or digits');
  if (s.tier !== undefined && !['hero', 'high', 'medium', 'low'].includes(s.tier)) errors.push('tier: hero, high, medium or low');
  if (s.worldReach_km !== undefined && !(s.worldReach_km >= 0 && s.worldReach_km <= 60)) errors.push('worldReach_km: 0 to 60');
  for (const [k, v] of Object.entries(s.rings ?? {})) {
    if (v !== undefined && !(Number.isFinite(v) && v >= 100 && v <= 8000)) errors.push(`rings.${k}: 100 to 8000 m`);
  }
  const dz = s.detailZone;
  if (dz?.radius_m !== undefined && !(dz.radius_m >= 0 && dz.radius_m <= 10000)) errors.push('detailZone.radius_m: 0 to 10000');
  if (dz?.maxZoom !== undefined && !(Number.isInteger(dz.maxZoom) && dz.maxZoom >= 13 && dz.maxZoom <= 16)) errors.push('detailZone.maxZoom: 13 to 16');
  if (s.budget_mb !== undefined && !(s.budget_mb >= 0 && s.budget_mb <= 2000)) errors.push('budget_mb: 0 (no limit) to 2000');
  return errors;
}

/** Fields whose value is null in a patch are reset to Default (removed). */
export type SettingsPatch = { [K in keyof PlaceSettings]?: PlaceSettings[K] | null };

export function saveSettings(slug: string, patch: SettingsPatch, base?: Omit<PlaceSettings, 'created' | 'updated'>): PlaceSettings {
  const now = new Date().toISOString();
  const was = readSettings(slug);
  if (!was && !base) throw new Error(`no settings for ${slug}`);
  const next: Record<string, unknown> = { ...(was ?? { ...base, created: now }) };
  for (const [k, v] of Object.entries(patch)) {
    if (k === 'slug' || k === 'created' || k === 'updated') continue;
    if (v === null) delete next[k];
    else next[k] = v;
  }
  next.slug = slug;
  next.updated = now;
  const errors = checkSettings(next as Partial<PlaceSettings>);
  if (errors.length) throw new Error(errors.join('; '));
  mkdirSync(SETTINGS_DIR, { recursive: true });
  writeFileSync(fileOf(slug), JSON.stringify(next, null, 2) + '\n');
  return next as unknown as PlaceSettings;
}

export function deleteSettings(slug: string): void {
  rmSync(fileOf(slug), { force: true });
}
