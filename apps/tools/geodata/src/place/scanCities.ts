// The cities read out of a public laser scan alone (scanModels.ts): an address, a box in core CITIES and what walls are like there.
import { sanFranciscoWalls } from './cityWalls.ts';
import { CITY_SCANS } from './cityScans.ts';
import { naipGreen } from './roofWitness.ts';
import { scanned, socrataOutlines, socrataYears } from './scanModels.ts';

const SF_OUTLINES = 'https://data.sf.gov/resource/ynuv-fyni.geojson';

/** Outlines and years: the city's, PDDL. */
export const sanFrancisco = scanned({
  name: 'sanfrancisco', scan: CITY_SCANS.sanfrancisco!.scan, spacing: 0.7, origin: CITY_SCANS.sanfrancisco!.origin,
  look: sanFranciscoWalls, outlines: socrataOutlines('sanfrancisco', SF_OUTLINES, 'shape'), greenAt: naipGreen('ca-2022'),
  years: socrataYears('sanfrancisco', { url: SF_OUTLINES, column: 'shape', parcel: 'mblr', idOf: (parcel) => parcel.replace(/^SF|\s/g, '') }, { url: 'https://data.sf.gov/resource/3tsw-4idn.csv', id: 'apn', year: 'yearbuilt' }),
});
