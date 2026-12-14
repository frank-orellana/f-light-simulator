// Small shared bits of the manager's look.
import type { ControllerType } from '@f-light/core/profile';

/** A glyph per controller type, for cards and headers. */
export const TYPE_ICON: Record<ControllerType, string> = { radio: '📡', gamepad: '🎮', flightstick: '🕹️', yoke: '✈️', wheel: '🛞' };

/** Where a value sits on a channel's -1..1 range, as a bar from the middle (axes) or the left (buttons). */
export function meter(value: number, button: boolean): { left: string; width: string } {
  const v = Math.max(-1, Math.min(1, value));
  if (button) return { left: '0%', width: `${Math.round(Math.max(0, v) * 100)}%` };
  const from = Math.min(0, v), to = Math.max(0, v);
  return { left: `${Math.round((from + 1) * 50)}%`, width: `${Math.max(2, Math.round((to - from) * 50))}%` };
}
