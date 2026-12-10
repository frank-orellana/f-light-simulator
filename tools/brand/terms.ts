// The names the branding check looks for (check.ts). Kept out of the shipped code, since
// it spells them out; the policy itself is packages/core/src/brand.ts.

/**
 * Names that must not appear in anything shipped: full company and product names only, so
 * ordinary words (CSS's align-items, a bell icon) do not trip it. Case does not matter.
 */
export const FORBIDDEN_TERMS = [
  'robinson', 'r22', 'r44', 'r66', 'lycoming', 't-rex', 'trex', 'align trex', 'tarot', 'blade 130', 'goblin',
  'bell helicopter', 'bell 206', 'textron', 'jetranger', 'airbus', 'eurocopter',
];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Whole words only: a term inside a longer word ("fr220") does not count. */
const PATTERN = new RegExp(`(?<![\\p{L}\\p{N}])(?:${FORBIDDEN_TERMS.map(escape).join('|')})(?![\\p{L}\\p{N}])`, 'giu');

/** Each forbidden term found in a text, with its offset. */
export function findBrandTerms(text: string): { term: string; index: number }[] {
  return [...text.matchAll(PATTERN)].map((m) => ({ term: m[0], index: m.index }));
}
