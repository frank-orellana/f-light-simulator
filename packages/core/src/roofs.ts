// The shapes of roofs that are not flat, for what is solid (world.ts) and what is drawn (web houses.ts)
// alike: across the width they rise from the eaves (Structure.top) to the ridge, and along the length
// they are the same all the way.

/**
 * lean: one slope, from the eaves on the -x side up to the ridge on the +x side. round: an arch,
 * as of a Quonset hut, its ridge in the middle. A roof with a ridge that is neither has two slopes.
 */
export type RoofShape = 'lean' | 'round';

/** The flat faces an arch is made of: what is drawn is what one lands on. */
export const ARCH_FACES = 8;

/** A roof's corners from the -x wall to the +x wall: from the middle of the width, and up from the eaves, m. */
export function roofLine(shape: RoofShape | undefined, width: number, rise: number): [across: number, up: number][] {
  const half = width / 2;
  if (shape === 'lean') return [[-half, 0], [half, rise]];
  if (shape !== 'round') return [[-half, 0], [0, rise], [half, 0]];
  const radius = (half * half + rise * rise) / (2 * rise), turn = 2 * Math.atan(rise / half);
  return Array.from({ length: ARCH_FACES + 1 }, (_, i) => {
    const angle = turn * (2 * i / ARCH_FACES - 1);
    return i % ARCH_FACES ? [radius * Math.sin(angle), radius * Math.cos(angle) - radius + rise] : [i ? half : -half, 0];
  });
}

/** What roofOver found: how far above the eaves the roof is, m, and how steeply it goes up towards +x. */
export const over = { up: 0, slope: 0 };

/** The roof over a place across the width, into `over`: asked for at every contact, so it makes nothing. */
export function roofOver(shape: RoofShape | undefined, width: number, rise: number, across: number): void {
  const half = width / 2;
  if (shape === 'lean') {
    over.slope = rise / width;
    over.up = (across + half) * over.slope;
  } else if (shape === 'round') {
    const radius = (half * half + rise * rise) / (2 * rise), turn = 2 * Math.atan(rise / half);
    // The place's own angle on the arch. One of more than half a circle is not made (roofLine's corners would go back).
    const at = Math.asin(Math.max(-1, Math.min(1, across / radius)));
    const face = Math.max(0, Math.min(ARCH_FACES - 1, Math.floor((at / turn + 1) / 2 * ARCH_FACES)));
    const a = turn * (2 * face / ARCH_FACES - 1), b = turn * (2 * (face + 1) / ARCH_FACES - 1);
    const x = radius * Math.sin(a), y = radius * Math.cos(a) - radius + rise;
    over.slope = radius * (Math.cos(b) - Math.cos(a)) / (radius * Math.sin(b) - x);
    over.up = y + (across - x) * over.slope;
  } else {
    over.slope = (across < 0 ? 1 : -1) * rise / half;
    over.up = rise - Math.abs(across) * rise / half;
  }
}
