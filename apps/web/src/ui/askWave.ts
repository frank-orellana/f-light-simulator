const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * 0..1: how far a picture showing which way to move a control is now. It goes the way asked,
 * stays there a moment and starts again from the beginning: never the other way, which would
 * read as "move it there" too. Full, and still, for players who ask for less motion.
 */
export function askWave(): number {
  if (still) return 1;
  const s = (performance.now() / 1000) % 1.8;
  const x = Math.min(1, s / 1);
  return x * x * (3 - 2 * x);
}
