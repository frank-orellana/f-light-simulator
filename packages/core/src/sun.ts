// Where the sun is: at noon, due south of a northern map (north of a southern one), or at the hour that
// the map asks for; as high as the latitude and the season put it. Seasons as the scenery shows them.
import type { FieldMap } from './map.ts';
import type { Vec3 } from './math.ts';
import type { Season } from './settings.ts';

/** The sun's declination in the northern half's seasons, rad: how far north of the equator it is overhead. */
const DECLINATION: Record<Season, number> = {
  summer: 23.44 * Math.PI / 180, // midsummer
  autumn: -8.6 * Math.PI / 180, // mid-October, with the leaves turned
};

/** Unit vector towards the sun (x east, y up, z north) at this latitude (degrees). hour: by the sun itself, which is highest at 12. */
export function sunAt(latitude: number, season: Season, hour = 12): Vec3 {
  const lat = latitude * Math.PI / 180;
  const declination = DECLINATION[season] * (lat < 0 ? -1 : 1); // southern summers are in December
  const turn = (hour - 12) * Math.PI / 12, across = Math.cos(declination) * Math.cos(turn);
  return [
    -Math.cos(declination) * Math.sin(turn),
    Math.sin(lat) * Math.sin(declination) + Math.cos(lat) * across,
    Math.cos(lat) * Math.sin(declination) - Math.sin(lat) * across,
  ];
}

/** The sun for maps that are not real places: a summer noon at 45° north. */
const DEFAULT_LATITUDE = 45;

/** The sun over a map, at its own hour if it has one. */
export const sunOver = (map: Pick<FieldMap, 'origin' | 'sunHour'> | undefined, season: Season): Vec3 => sunAt(map?.origin?.lat ?? DEFAULT_LATITUDE, season, map?.sunHour);
