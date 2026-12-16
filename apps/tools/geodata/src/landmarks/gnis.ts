// US place names from USGS GNIS (public domain): the Domestic Names files, one pipe-delimited
// text file per state (DomesticNames_<ST>.txt, in DomesticNames_<ST>_Text.zip). Columns are found
// by name, so the older national file (FEATURE_ID, ELEV_IN_M …) reads too. Only the feature
// classes worth flying to are kept, as our kinds; streams, civil areas and the like are left out.
import { num, validPoint, type LandmarkRow } from './store.ts';

export const GNIS_SOURCE = 'us-usgs-gnis';

/** A state's Domestic Names download (USGS staged products). */
export const gnisStateUrl = (state: string) => {
  if (!/^[A-Z]{2}$/.test(state)) throw new Error(`gnis: state '${state}' is not a two-letter code like MA`);
  return `https://prd-tnm.s3.amazonaws.com/StagedProducts/GeographicNames/DomesticNames/DomesticNames_${state}_Text.zip`;
};

/** GNIS feature class to our kind, for the classes kept. */
export const GNIS_KINDS: Record<string, string> = {
  'Summit': 'mountain',
  'Ridge': 'ridge',
  'Range': 'range',
  'Gap': 'gap',
  'Valley': 'valley',
  'Cliff': 'cliff',
  'Arch': 'arch',
  'Pillar': 'pillar',
  'Crater': 'crater',
  'Glacier': 'glacier',
  'Falls': 'falls',
  'Lake': 'lake',
  'Reservoir': 'reservoir',
  'Bay': 'bay',
  'Island': 'island',
  'Cape': 'cape',
  'Beach': 'beach',
  'Populated Place': 'city',
};

/**
 * Landmark rows from a Domestic Names text file (its whole text), the classes in kinds only.
 * Rows without a usable point (GNIS writes 0, 0 when it has none) are left out.
 */
export function landmarksFromGnis(text: string, kinds: Record<string, string> = GNIS_KINDS): LandmarkRow[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const header = (lines.shift() ?? '').split('|').map((h) => h.trim().toLowerCase());
  const col = (...names: string[]) => {
    const i = header.findIndex((h) => names.includes(h));
    return i;
  };
  const ID = col('feature_id'), NAME = col('feature_name'), CLASS = col('feature_class');
  const LAT = col('prim_lat_dec'), LON = col('prim_long_dec'), ELEV = col('elev_in_m');
  if ([ID, NAME, CLASS, LAT, LON].some((i) => i < 0)) {
    throw new Error('gnis: not a Domestic Names file (needs feature_id, feature_name, feature_class, prim_lat_dec, prim_long_dec)');
  }
  const out: LandmarkRow[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const f = line.split('|');
    const kind = kinds[f[CLASS]?.trim()];
    if (!kind) continue;
    const id = f[ID]?.trim(), name = f[NAME]?.trim();
    const lat = num(f[LAT]), lon = num(f[LON]);
    if (!id || !/^\d+$/.test(id) || !name || !validPoint(lat, lon)) continue;
    out.push({
      id: `gnis:${id}`, name, kind, lat: lat!, lon: lon!,
      size_m: null, elevation_m: ELEV >= 0 ? num(f[ELEV]) : null, height_m: null, length_m: null,
    });
  }
  return out;
}
