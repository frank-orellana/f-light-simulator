// The levels of detail scenery is drawn in, and which of its own a model shows in each.

export const DETAILS = ['low', 'medium', 'high', 'ultra'] as const;
export type Detail = typeof DETAILS[number];

/** The level to draw of those there are: the nearest to the wanted one, of two as near the lighter. */
export function levelFor(wanted: Detail, has: readonly Detail[]): Detail {
  const at = DETAILS.indexOf(wanted), steps = (level: Detail) => Math.abs(DETAILS.indexOf(level) - at);
  const [first, ...others] = DETAILS.filter((level) => has.includes(level));
  if (!first) throw new Error('no level of detail');
  return others.reduce((best, level) => (steps(level) < steps(best) ? level : best), first);
}
