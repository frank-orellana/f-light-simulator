// The profile a benchmark runs with (dev/bench.ts): the defaults with the preset and aircraft
// in the URL, whatever this browser has saved, and nothing is saved over it.
import { defaultProfile, type ProfileStore } from '@f-light/core/profile';
import { ANTIALIASES, GRAPHICS_PRESETS, SEASONS, STEADY_TREES, withPreset, type Antialias, type GraphicsPreset, type Season, type SteadyTrees } from '@f-light/core/settings';
import { prefersTouch } from '../platform/device';

const params = new URLSearchParams(location.search);
if (params.has('bench')) performance.setResourceTimingBufferSize(3000); // the browser keeps 250 (bench.ts, loadingDetails)
const asked = params.get('preset') as GraphicsPreset;
export const benchPreset: GraphicsPreset = GRAPHICS_PRESETS.includes(asked) ? asked : 'high';
export const benchAircraft = params.get('aircraft') ?? 'tourer';

export const benchStore: ProfileStore = {
  async load() {
    const profile = defaultProfile(), season = params.get('season') as Season, steadyTrees = params.get('steady') as SteadyTrees, antialias = params.get('antialias') as Antialias;
    return {
      ...profile, updatedAt: 1, telemetry: false, showWelcome: false, vrGuideSeen: true, soundVolume: 0,
      graphics: { ...withPreset(profile.graphics, benchPreset, false, prefersTouch()), ...(SEASONS.includes(season) && { season }), ...(STEADY_TREES.includes(steadyTrees) && { steadyTrees }), ...(ANTIALIASES.includes(antialias) && { antialias }) },
      flight: { ...profile.flight, aircraft: benchAircraft, map: params.get('map') ?? 'marshfield' },
    };
  },
  async save() { /* the player's own profile stays as it is */ },
};
