// The profile a benchmark runs with (dev/bench.ts): the defaults with the preset and aircraft
// in the URL, whatever this browser has saved, and nothing is saved over it.
import { defaultProfile, type ProfileStore } from '@f-light/core/profile';
import { GRAPHICS_PRESETS, SEASONS, withPreset, type GraphicsPreset, type Season } from '@f-light/core/settings';

const params = new URLSearchParams(location.search);
if (params.has('bench')) performance.setResourceTimingBufferSize(3000); // the browser keeps 250 (bench.ts, loadingDetails)
const asked = params.get('preset') as GraphicsPreset;
export const benchPreset: GraphicsPreset = GRAPHICS_PRESETS.includes(asked) ? asked : 'high';
export const benchAircraft = params.get('aircraft') ?? 'tourer';

export const benchStore: ProfileStore = {
  async load() {
    const profile = defaultProfile(), season = params.get('season') as Season;
    return {
      ...profile, updatedAt: 1, telemetry: false, showWelcome: false, soundVolume: 0,
      graphics: { ...withPreset(profile.graphics, benchPreset, false), ...(SEASONS.includes(season) && { season }) },
      flight: { ...profile.flight, aircraft: benchAircraft, map: params.get('map') ?? 'marshfield' },
    };
  },
  async save() { /* the player's own profile stays as it is */ },
};
