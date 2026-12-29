// Which of a tree's near models a scenery setting draws. Apart from trees.ts, which settings.ts's imports lead back to.
import { SCENERY_DETAILS, type SceneryDetail } from './settings.ts';

/** The level of a tree's near model to draw for a scenery setting: the nearest one it has, of two as near the lighter. */
export function levelFor(wanted: SceneryDetail, has: readonly SceneryDetail[]): SceneryDetail {
  const at = SCENERY_DETAILS.indexOf(wanted), steps = (level: SceneryDetail) => Math.abs(SCENERY_DETAILS.indexOf(level) - at);
  const [first, ...others] = SCENERY_DETAILS.filter((level) => has.includes(level));
  if (!first) throw new Error('a tree with no near model');
  return others.reduce((best, level) => steps(level) < steps(best) ? level : best, first);
}
