import type { PresetTrials } from '@f-light/core/autoPreset';

// Beside the profile, which follows the player to other devices. For one release (0.2.0, not each
// build of it) on one graphics card: either changing may change what is fast enough.
const KEY = 'f-light.presetTrials';
const release = () => __APP_VERSION__.split('+')[0];

export function loadTrials(gpu: string): PresetTrials {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { release?: string; gpu?: string; trials?: PresetTrials };
    if (saved.release === release() && saved.gpu === gpu) return saved.trials ?? {};
  } catch { /* storage blocked, or broken */ }
  return {};
}

export function saveTrials(gpu: string, trials: PresetTrials) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ release: release(), gpu, trials }));
  } catch { /* blocked or full: useFrameTelemetry remembers it for this visit */ }
}
