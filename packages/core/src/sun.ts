// Where the sun is. Always noon for now: due south of a northern map (north of a southern
// one), as high as the latitude and the season put it. Seasons as the scenery shows them.
import type { Vec3 } from './math.ts';
import type { Season } from './settings.ts';

/** The sun's declination in the northern half's seasons, rad: how far north of the equator it is overhead. */
const DECLINATION: Record<Season, number> = {
  summer: 23.44 * Math.PI / 180, // midsummer
  autumn: -8.6 * Math.PI / 180, // mid-October, with the leaves turned
};

/** Unit vector towards the noon sun (x east, y up, z north) at this latitude (degrees). */
export function noonSun(latitude: number, season: Season): Vec3 {
  const lat = latitude * Math.PI / 180;
  const declination = DECLINATION[season] * (lat < 0 ? -1 : 1); // southern summers are in December
  const elevation = Math.PI / 2 - Math.abs(lat - declination);
  // The sun is south of the zenith when the map is north of where it is overhead.
  const south = lat >= declination ? -1 : 1;
  return [0, Math.sin(elevation), south * Math.cos(elevation)];
}

/** The sun for maps that are not real places: a summer noon at 45° north. */
export const DEFAULT_LATITUDE = 45;
