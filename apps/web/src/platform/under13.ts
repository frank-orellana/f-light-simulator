// "I'm under 13" under the sign-in form (docs/ACCOUNTS.md, "Players under 13"). The answer stays here: it is not in the
// profile, which is synced, nor in a bug report or usage reports.
import { ref } from 'vue';

const KEY = 'f-light.under-13';
const kept = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };

/** While true, nobody signs in on this device. */
export const under13 = ref(kept());

export function setUnder13(on: boolean) {
  under13.value = on;
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch { /* storage blocked: until the game closes */ }
}

// Said in another window of the game.
globalThis.addEventListener?.('storage', (e) => { if (e.key === KEY || e.key === null) under13.value = kept(); });
