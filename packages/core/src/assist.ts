// How much the aircraft helps its pilot: one level for every aircraft, each type doing what
// the level means for it (a quad's flight controller modes, quadcopter.ts; an airplane's
// stabiliser, stabiliser.ts). Below, as on a quad.
// - easy: for kids and a first flight. Sticks ask for a tilt (limited), the aircraft levels
//   and slows itself when they are let go, and a quad holds its height (throttle centred).
// - trainer: Angle. Sticks ask for a tilt, at most 55°; let go, it levels. Throttle is yours.
// - sport: Horizon. Like trainer near the centre; towards full stick, flips and rolls.
// - acro: Rate. Sticks ask how fast to turn; let go, it holds its attitude. No help.

export type AssistLevel = 'easy' | 'trainer' | 'sport' | 'acro';
export const ASSIST_LEVELS: AssistLevel[] = ['easy', 'trainer', 'sport', 'acro'];
export const DEFAULT_ASSIST: AssistLevel = 'trainer';
export const isAssistLevel = (v: unknown): v is AssistLevel => ASSIST_LEVELS.includes(v as AssistLevel);

/**
 * The level a three-position flight mode switch picks, as on a real quad: trainer, sport,
 * acro; -1, a stepping button's extra stop, is easy. Unbound (undefined): the level chosen
 * in the settings.
 */
export const assistFromSwitch = (position: number | undefined, chosen: AssistLevel): AssistLevel =>
  position === undefined ? chosen : ASSIST_LEVELS[Math.min(3, Math.max(0, Math.round(position) + 1))];
