// What the player chose about usage reports on this device, in the strip that asks or with the switch in Settings, and the
// server's answer to whether they must be asked (core usageConsent.ts). The choice stays here: it is not in the profile.
import { ref } from 'vue';
import type { UsageChoice } from '@f-light/core/usageConsent';
import { API } from './api';

const KEY = 'f-light.usage-choice';
const kept = (): UsageChoice | null => {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'yes' || value === 'no' ? value : null;
  } catch { return null; }
};

export const usageChoice = ref(kept());

export function chooseUsage(choice: UsageChoice) {
  usageChoice.value = choice;
  try { localStorage.setItem(KEY, choice); } catch { /* storage blocked: until the game closes */ }
}

// Chosen in another window of the game.
globalThis.addEventListener?.('storage', (e) => { if (e.key === KEY) usageChoice.value = kept() ?? usageChoice.value; });

/** No reports from this page, whatever was chosen: a track being tried (useRace.ts). */
export const usagePaused = ref(false);
export const pauseUsageReports = () => { usagePaused.value = true; };

/** Must the player be asked first? null: no answer, or their country is not known. A build with no API sends nothing: no. */
export async function askWhetherToAsk(): Promise<boolean | null> {
  if (!API) return false;
  try {
    const res = await fetch(`${API}/v1/usage/ask-first`, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(10_000) });
    const { ask } = await res.json() as { ask?: unknown };
    return res.ok && typeof ask === 'boolean' ? ask : null;
  } catch { return null; } // offline, or a server without it: asked again at the next start
}
