// Key names shown on screen next to what they do, on computers.
import { shallowRef } from 'vue';
import type { KeyBindings } from '@f-light/core/keys';
import { t } from '../i18n';

/** The player's keys while they should be shown on screen; null on touch devices. */
export const keyHints = shallowRef<KeyBindings | null>(null);

/** What lowers the flaps, by name: the controller's button or lever while it flies, else the key; '' for the buttons on the screen. */
export const flapsInput = shallowRef('');

const ARROWS: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };

// Chromium can tell what the keyboard layout prints on each key ("KeyW" is Z on AZERTY).
const layout = shallowRef<Map<string, string>>();
type LayoutApi = { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } };
(navigator as LayoutApi).keyboard?.getLayoutMap?.().then((m) => { layout.value = m; }, () => {});

/** A short label for a KeyboardEvent.code: "W", "↑", "Space", "Shift". */
export function keyLabel(code: string): string {
  if (ARROWS[code]) return ARROWS[code];
  const printed = layout.value?.get(code);
  if (printed && printed.trim()) return printed.toUpperCase();
  const base = code.replace(/^(Key|Digit)/, '').replace(/(Left|Right)$/, '');
  return t.keyNames[base] ?? base;
}
