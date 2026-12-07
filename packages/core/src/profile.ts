import type { FlightMode } from './aircraft.ts';
import { controllerKey } from './controllerInfo.ts';
import { DEFAULT_STICK_MODE, isStickMode, type Mapping, type StickMode } from './input.ts';
import { defaultKeys, normalizeKeys, type KeyBindings } from './keys.ts';
import {
  defaultGraphics, defaultOsd, normalizeGraphics, normalizeOsd, type GraphicsSettings, type OsdSettings,
} from './settings.ts';

export type TouchMode = 'auto' | 'on' | 'off';

/** Kinds of controller a calibration can be made for. Only 'radio' has a wizard so far. */
export type ControllerType = 'radio' | 'gamepad' | 'flightstick' | 'yoke';
export const CONTROLLER_TYPES: ControllerType[] = ['radio', 'gamepad', 'flightstick', 'yoke'];

/** A saved calibration for one controller model. */
export interface ControllerProfile {
  type: ControllerType;
  name?: string; // set by the player; a default is shown when missing
  mapping?: Mapping; // missing until calibrated
  mode?: StickMode; // where the mapping's controls physically are; missing means Mode 2
}

/** Everything that should follow a player between devices. */
export interface Profile {
  version: 2;
  updatedAt: number;
  language: string | null; // null = follow the browser
  touch: TouchMode;
  controllers: Record<string, ControllerProfile>; // keyed by controllerKey (the model)
  flight: { aircraft: string; mode: FlightMode }; // last choice on the start screen
  telemetry: boolean; // anonymous usage data; the player can turn it off
  graphics: GraphicsSettings;
  osd: OsdSettings;
  keys: KeyBindings;
  touchStickMode: StickMode; // the on-screen sticks' layout (controllers keep their own)
}

/** Async on purpose: an account-sync store can replace the local one later. */
export interface ProfileStore {
  load(): Promise<Profile>;
  save(profile: Profile): Promise<void>;
}

export const defaultProfile = (): Profile => ({
  version: 2, updatedAt: 0, language: null, touch: 'auto', controllers: {},
  flight: { aircraft: 'cadet', mode: 'freeflight' },
  telemetry: true,
  graphics: defaultGraphics(),
  osd: defaultOsd(),
  keys: defaultKeys(),
  touchStickMode: DEFAULT_STICK_MODE,
});

/** Re-keys saved controllers by model. Profiles saved before 0.3 used the raw Gamepad.id. */
const byModel = (controllers: Record<string, ControllerProfile>) =>
  Object.fromEntries(Object.entries(controllers).map(([id, c]) => [controllerKey(id), withValidMode(c)]));
/** Drops a stored mode that isn't one (it then reads as Mode 2). */
function withValidMode({ mode, ...c }: ControllerProfile): ControllerProfile {
  return isStickMode(mode) ? { ...c, mode } : c;
}

/** Brings a stored profile of any known version up to date; anything else gives the default. */
export function migrateProfile(saved: unknown): Profile {
  const p = saved as { version?: number; mappings?: Record<string, Mapping> } | null;
  if (p?.version === 2) {
    const saved = p as Partial<Profile>;
    return {
      ...defaultProfile(), ...saved, graphics: normalizeGraphics(saved.graphics), osd: normalizeOsd(saved.osd),
      keys: normalizeKeys(saved.keys), controllers: byModel(saved.controllers ?? {}),
      touchStickMode: isStickMode(saved.touchStickMode) ? saved.touchStickMode : DEFAULT_STICK_MODE,
    };
  }
  if (p?.version === 1) {
    const { mappings = {}, ...rest } = p;
    const controllers = byModel(Object.fromEntries(Object.entries(mappings)
      .map(([id, mapping]) => [id, { type: 'radio' as const, mapping }])));
    return { ...defaultProfile(), ...rest, version: 2, controllers };
  }
  return defaultProfile();
}
