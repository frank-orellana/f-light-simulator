// Deterministic profile merger for offline multi-device sync and guest-to-account sign-in.
// Rules per category:
// - progress (tutorials, achievements, race bests): always monotonic union via mergeProgress.
// - controllers & aircraft setups: 3-way key-wise merge with base (supports edits and deletes);
//   2-way union by key without base so guest calibrations/setups are never wiped on first sign-in.
// - showWelcome: stays dismissed once dismissed on either side (local && remote).
// - vrGuideSeen: seen once on either side is seen (local || remote).
// - preferences (scalar fields, active form layout, keys, keyRates): 3-way field-wise merge
//   when base is present; newer updatedAt wins on same-field conflict (local breaks ties).
import { type ControllerProfile, type Profile } from './profile.ts';
import { mergeProgress } from './progress.ts';
import type { AircraftSetup } from './setup.ts';

export interface MergeProfileOptions {
  /**
   * Last profile snapshot both sides agreed on (from the previous sync), when known.
   * Present for offline edits on an already-synced device; omitted for a 2-way merge
   * (such as a guest signing into an existing account for the first time).
   */
  base?: Profile;
  /** Optional minimum timestamp for the merged profile's updatedAt. */
  now?: number;
}

const equal = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)) as T);

/** Picks a value using 3-way merge when base is provided, else newer-wins (local breaks ties). */
function pick<T>(local: T, remote: T, base: T | undefined, localNewer: boolean): T {
  if (equal(local, remote)) return clone(local);
  if (base !== undefined) {
    const localChanged = !equal(local, base);
    const remoteChanged = !equal(remote, base);
    if (localChanged && !remoteChanged) return clone(local);
    if (remoteChanged && !localChanged) return clone(remote);
  }
  return clone(localNewer ? local : remote);
}

/** Field-wise 3-way merge for plain records of known keys (graphics, osd, keys, keyRates, flight). */
function mergeObject<T extends object>(
  local: T,
  remote: T,
  base: T | undefined,
  localNewer: boolean,
): T {
  const keys = new Set<string>([
    ...Object.keys(local),
    ...Object.keys(remote),
    ...(base ? Object.keys(base) : []),
  ]);
  const out: Record<string, unknown> = {};
  const l = local as Record<string, unknown>;
  const r = remote as Record<string, unknown>;
  const b = base as Record<string, unknown> | undefined;
  for (const key of keys) {
    const lv = l[key];
    const rv = r[key];
    const bv = b?.[key];
    // Recurse one level for nested plain maps (e.g. graphics.fov, osd.show, osd.layouts, osd.flightData).
    if (isPlainObject(lv) && isPlainObject(rv)) {
      const merged = mergeObject(lv, rv, isPlainObject(bv) ? bv : undefined, localNewer);
      out[key] = merged;
    } else {
      const chosen = pick(lv, rv, b ? bv : undefined, localNewer);
      if (chosen !== undefined) out[key] = chosen;
    }
  }
  return out as T;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Merges saved controller calibrations by model key:
 * - With base (3-way): keeps additions on either side, honors deletions on one side when
 *   the other side did not edit that controller, and merges edits independently per key.
 * - Without base (2-way, e.g. guest sign-in): union of all controllers; on key collision,
 *   a calibrated profile beats an uncalibrated placeholder, otherwise newer wins.
 */
function mergeControllers(
  local: Record<string, ControllerProfile>,
  remote: Record<string, ControllerProfile>,
  base: Record<string, ControllerProfile> | undefined,
  localNewer: boolean,
): Record<string, ControllerProfile> {
  const keys = new Set([...Object.keys(local), ...Object.keys(remote)]);
  const out: Record<string, ControllerProfile> = {};

  for (const key of keys) {
    const l = local[key];
    const r = remote[key];
    const b = base?.[key];

    if (l && !r) {
      // Present only locally: deleted remotely if unchanged from base, else newly added/edited locally.
      if (base && b && equal(l, b)) continue;
      out[key] = clone(l);
      continue;
    }
    if (r && !l) {
      // Present only remotely: deleted locally if unchanged from base, else newly added/edited remotely.
      if (base && b && equal(r, b)) continue;
      out[key] = clone(r);
      continue;
    }
    if (!l || !r) continue;

    if (equal(l, r)) {
      out[key] = clone(l);
      continue;
    }
    if (base) {
      const lChanged = !equal(l, b);
      const rChanged = !equal(r, b);
      if (lChanged && !rChanged) { out[key] = clone(l); continue; }
      if (rChanged && !lChanged) { out[key] = clone(r); continue; }
    }
    // Both have different versions: prefer a calibrated controller over an uncalibrated one.
    const lHasMap = !!l.mapping && Object.keys(l.mapping).length > 0;
    const rHasMap = !!r.mapping && Object.keys(r.mapping).length > 0;
    if (lHasMap && !rHasMap) out[key] = clone(l);
    else if (rHasMap && !lHasMap) out[key] = clone(r);
    else out[key] = clone(localNewer ? l : r);
  }
  return out;
}

/** Merges a single aircraft's setup field-by-field (cameraTilt, cameraFov, rates, autoBrake). */
function mergeOneSetup(
  local: AircraftSetup,
  remote: AircraftSetup,
  base: AircraftSetup | undefined,
  localNewer: boolean,
): AircraftSetup {
  const fields: (keyof AircraftSetup)[] = ['cameraTilt', 'cameraFov', 'quadRates', 'stickRates', 'autoBrake'];
  const out: AircraftSetup = {};
  for (const f of fields) {
    const lv = local[f];
    const rv = remote[f];
    const bv = base?.[f];
    let chosen: unknown;
    if (base !== undefined) {
      chosen = pick(lv, rv, bv, localNewer);
    } else if (lv !== undefined && rv === undefined) {
      chosen = clone(lv);
    } else if (rv !== undefined && lv === undefined) {
      chosen = clone(rv);
    } else {
      chosen = clone(localNewer ? lv : rv);
    }
    if (chosen !== undefined) (out as Record<string, unknown>)[f] = chosen;
  }
  return out;
}

/** Merges aircraft setups by aircraft id (3-way with base, union without base). */
function mergeSetups(
  local: Record<string, AircraftSetup>,
  remote: Record<string, AircraftSetup>,
  base: Record<string, AircraftSetup> | undefined,
  localNewer: boolean,
): Record<string, AircraftSetup> {
  const keys = new Set([...Object.keys(local), ...Object.keys(remote)]);
  const out: Record<string, AircraftSetup> = {};

  for (const key of keys) {
    const l = local[key];
    const r = remote[key];
    const b = base?.[key];

    if (l && !r) {
      if (base && b && equal(l, b)) continue;
      out[key] = clone(l);
      continue;
    }
    if (r && !l) {
      if (base && b && equal(r, b)) continue;
      out[key] = clone(r);
      continue;
    }
    if (!l || !r) continue;
    const merged = mergeOneSetup(l, r, base ? b : undefined, localNewer);
    if (Object.keys(merged).length > 0) out[key] = merged;
  }
  return out;
}

/**
 * Merges a local and remote Profile into one consistent Profile.
 * Pure function; never mutates local, remote, or base.
 */
export function mergeProfile(
  local: Profile,
  remote: Profile,
  options: MergeProfileOptions = {},
): Profile {
  const { base } = options;
  const localNewer = local.updatedAt >= remote.updatedAt;
  const updatedAt = Math.max(local.updatedAt, remote.updatedAt, options.now ?? 0);

  return {
    version: 2,
    updatedAt,
    language: pick(local.language, remote.language, base?.language, localNewer),
    touch: pick(local.touch, remote.touch, base?.touch, localNewer),
    controllers: mergeControllers(local.controllers, remote.controllers, base?.controllers, localNewer),
    flight: clone(local.flight),
    setups: mergeSetups(local.setups, remote.setups, base?.setups, localNewer),
    views: mergeObject(local.views, remote.views, base?.views, localNewer),
    progress: mergeProgress(local.progress, remote.progress),
    telemetry: local.telemetry && remote.telemetry,
    graphics: clone(local.graphics),
    layoutsByForm: clone(remote.layoutsByForm),
    osd: mergeObject(local.osd, remote.osd, base?.osd, localNewer),
    keys: mergeObject(local.keys, remote.keys, base?.keys, localNewer),
    keyRates: mergeObject(local.keyRates, remote.keyRates, base?.keyRates, localNewer),
    stickMode: pick(local.stickMode, remote.stickMode, base?.stickMode, localNewer),
    restartInPlace: pick(local.restartInPlace, remote.restartInPlace, base?.restartInPlace, localNewer),
    // Once dismissed on any device, the welcome screen stays dismissed.
    showWelcome: local.showWelcome && remote.showWelcome,
    realBattery: pick(local.realBattery, remote.realBattery, base?.realBattery, localNewer),
    coldStart: pick(local.coldStart, remote.coldStart, base?.coldStart, localNewer),
    vrGuideSeen: local.vrGuideSeen || remote.vrGuideSeen,
    skipControlsIntro: pick(local.skipControlsIntro, remote.skipControlsIntro, base?.skipControlsIntro, localNewer),
    lessonStickHelp: pick(local.lessonStickHelp, remote.lessonStickHelp, base?.lessonStickHelp, localNewer),
    vrPower: pick(local.vrPower, remote.vrPower, base?.vrPower, localNewer),
    vibration: pick(local.vibration, remote.vibration, base?.vibration, localNewer),
    mouseFlight: pick(local.mouseFlight, remote.mouseFlight, base?.mouseFlight, localNewer),
    lookMode: pick(local.lookMode, remote.lookMode, base?.lookMode, localNewer),
    soundVolume: pick(local.soundVolume, remote.soundVolume, base?.soundVolume, localNewer),
    raceGuide: pick(local.raceGuide, remote.raceGuide, base?.raceGuide, localNewer),
    raceGhost: pick(local.raceGhost, remote.raceGhost, base?.raceGhost, localNewer),
    wind: pick(local.wind, remote.wind, base?.wind, localNewer),
  };
}

/**
 * What one browser tab should write when it saves, given what is stored now. Two tabs (or a tab
 * left open on older code) share one saved profile, and each holds its own copy in memory; a
 * plain write would undo whatever the other tab saved since. base is this tab's own profile as
 * it last loaded or saved it: if the stored one still equals it, nobody else wrote and mine goes
 * as it is; otherwise the two are merged 3-way, so each tab's changes since base are kept.
 * Unlike mergeProfile (built for devices), the fields mergeProfile takes from one side or joins
 * with "and" follow the same 3-way rule here, because both tabs are the same device.
 * Pure function; never mutates its arguments.
 */
export function mergeForSave(
  mine: Profile, stored: Profile | null, base: Profile | null, mode: 'merge' | 'replace' = 'merge',
): Profile {
  // An account change must discard the previous player's data, including edits from other tabs.
  if (mode === 'replace' || !stored || !base || equal(stored, base)) return clone(mine);
  const merged = mergeProfile(mine, stored, { base });
  const mineNewer = mine.updatedAt >= stored.updatedAt;
  // 3-way where base is known even when a value is undefined (pick takes that for no base).
  const three = <T>(a: T, b: T, from: T): T =>
    clone(equal(a, from) ? b : equal(b, from) ? a : mineNewer ? a : b);
  return {
    ...merged,
    flight: three(mine.flight, stored.flight, base.flight),
    graphics: mergeObject(mine.graphics, stored.graphics, base.graphics, mineNewer),
    layoutsByForm: three(mine.layoutsByForm, stored.layoutsByForm, base.layoutsByForm),
    telemetry: three(mine.telemetry, stored.telemetry, base.telemetry),
    showWelcome: three(mine.showWelcome, stored.showWelcome, base.showWelcome),
  };
}
