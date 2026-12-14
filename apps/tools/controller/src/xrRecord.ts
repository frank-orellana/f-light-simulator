// What the hand remotes sent in the last VR session, per remote and channel: where it rested,
// how far it went and the levels it held. Kept in this browser for the controller manager,
// which shows it next to the expected xr-standard names and saves what the owner confirms.
import type { XrRemote } from '@web/input/xrRead';

export interface XrChannelSeen { rest: number; min: number; max: number }
export interface XrSeen {
  key: string;
  profiles: string[];
  axes: number;
  buttons: number;
  channels: XrChannelSeen[];
  at: string; // YYYY-MM-DD
}

const STORE = 'controllerDb.xrSeen';
const seen = new Map<string, XrSeen>();
let saved = 0;

export function recordXr(remotes: readonly XrRemote[]) {
  for (const r of remotes) {
    let s = seen.get(r.key);
    if (!s || s.channels.length !== r.values.length) {
      s = { key: r.key, profiles: r.profiles, axes: r.axes, buttons: r.buttons, at: new Date().toISOString().slice(0, 10),
        channels: r.values.map((v) => ({ rest: v, min: v, max: v })) };
      seen.set(r.key, s);
    }
    r.values.forEach((v, i) => {
      const c = s!.channels[i];
      c.min = Math.min(c.min, v);
      c.max = Math.max(c.max, v);
    });
  }
  const now = performance.now();
  if (seen.size && now - saved > 2000) { // at most every two seconds, and it survives a crash
    saved = now;
    try { localStorage.setItem(STORE, JSON.stringify([...seen.values()])); } catch { /* full or blocked */ }
  }
}

export function lastXrSeen(): XrSeen[] {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
export const clearXrSeen = () => localStorage.removeItem(STORE);
