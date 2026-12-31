// The cities read out of a public laser scan alone (scanModels.ts): an address, a box in core CITIES and what walls are like there.
import { sanFranciscoWalls } from './cityWalls.ts';
import { scanned, socrataOutlines, socrataYears } from './scanModels.ts';

const SF_OUTLINES = 'https://data.sf.gov/resource/ynuv-fyni.geojson';
const USGS = 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/';

/** San Francisco's own scan stops at the county's border: the second has the airport, both of 2023, the third Oakland's shore, 2021. Outlines and years: the city's, PDDL. */
export const sanFrancisco = scanned({
  name: 'sanfrancisco', scan: [`${USGS}CA_SanFrancisco_1_B23/`, `${USGS}CA_CaliforniaGaps_3_B23/`, `${USGS}CA_AlamedaCo_2_2021/`], spacing: 0.7, origin: { lat: 37.75, lon: -122.44 },
  look: sanFranciscoWalls, outlines: socrataOutlines('sanfrancisco', SF_OUTLINES, 'shape'),
  years: socrataYears('sanfrancisco', { url: SF_OUTLINES, column: 'shape', parcel: 'mblr', idOf: (parcel) => parcel.replace(/^SF|\s/g, '') }, { url: 'https://data.sf.gov/resource/3tsw-4idn.csv', id: 'apn', year: 'yearbuilt' }),
});
