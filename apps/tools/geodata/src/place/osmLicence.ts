// The notice that goes to the store beside the distant scenery: what in it is made from
// OpenStreetMap, under which licence, and that anyone may reuse those files (ODbL 1.0, 4.2 to 4.6).
export const LICENCE_KEY = 'packs/LICENCE.txt';

/** The lines a place's ATTRIBUTION.txt adds: which of its files are made with OpenStreetMap, and what may be done with them. */
export const placeOsmLicence = (files: readonly string[]) => `
  These files are databases derived from OpenStreetMap: ${files.join(', ')}
  (trees from land cover and cities' own lists, without those that would stand on OpenStreetMap's roads). They are made
  available under the Open Database License 1.0: https://opendatacommons.org/licenses/odbl/1-0/
  You may copy, change and reuse them under the same licence, with this credit:
  © OpenStreetMap contributors (https://www.openstreetmap.org/copyright). © OpenMapTiles
  (https://openmaptiles.org/). Source tiles: OpenFreeMap (https://openfreemap.org/).
  Its aerial photos (.jpg) had bridges, boats and shadows painted out with the help of OpenStreetMap's
  water and bridges. They and the place's other files keep their own licences.`;

export const LICENCE_TEXT = `Distant scenery of f-light simulator: licence of the files in this folder
========================================================================

Contains information from OpenStreetMap (https://www.openstreetmap.org/copyright),
which is made available here under the Open Database License (ODbL) 1.0:
https://opendatacommons.org/licenses/odbl/1-0/

© OpenStreetMap contributors. © OpenMapTiles (https://openmaptiles.org/), whose schema the source
tiles use. Source tiles: OpenFreeMap (https://openfreemap.org/).

The files are binary tiles named <kind>/<zoom>/<x>/<y>.bin in the usual web map grid (EPSG:3857), here in
packs of neighbours (.pack: "FLWP", the length of an index, the index as JSON with each tile's name and length,
then the tiles). This applies to these kinds of tile, all those in the packs of every features/ folder:

  buildings/  outlines and heights of buildings
  aeroways/   taxiways, aprons, helipads and gates of airports
  streets/    lines and classes of streets
  water/      where lakes, rivers and the sea are
  piers/      piers and docks, as boxes
  trees/      places of trees, from land cover (ESA WorldCover and others) and cities' lists of their trees,
              without those that would stand on OpenStreetMap's buildings and roads

They are databases derived from OpenStreetMap. You may copy, change and reuse them, free of charge,
under the same licence, with the credit above. What was changed: features outside these kinds were left out, and
shapes were simplified and rounded to be small to download.

The pictures in imagery/ (packs of photo/) are works produced with it: where OpenStreetMap has water, bridges and piers
says where bridges, boats and shadows were painted out of the photos. The other kinds, terrain/ (packs of
ground/) and city/, hold no OpenStreetMap data. These are not under this licence. Adapted from:

  imagery/  MassGIS (Commonwealth of Massachusetts), USDA NAIP, NASA Blue Marble, and Sentinel-2
            cloudless (https://s2maps.eu) by EOX IT Services GmbH (contains modified Copernicus
            Sentinel data 2016), CC BY 4.0; over Washington, the District of Columbia's Office of the
            Chief Technology Officer, 2025, CC BY 4.0; over Zurich, SWISSIMAGE, Source: Federal Office of
            Topography swisstopo (https://www.swisstopo.admin.ch/en/conditions-geodata)
  terrain/  Terrain Tiles by Mapzen, https://github.com/tilezen/joerd/blob/master/docs/attribution.md ;
            over the United States, USGS 3D Elevation Program (public domain);
            over Switzerland, swissALTI3D, Source: Federal Office of Topography swisstopo
  city/     Boston: the city's 3D model of its buildings (Boston Planning Department) and its property
            records (https://data.boston.gov), Public Domain Dedication and License (PDDL) 1.0:
            https://opendatacommons.org/licenses/pddl/1-0/ ; Logan Airport's buildings from the laser
            scan of the USGS 3D Elevation Program, 2021 (public domain); colours from MassGIS photos.
            Washington: the District of Columbia's 3D model of 2013, Office of Planning / CyberCity 3D, CC BY
            4.0 (faces turned, shapes simplified, coloured from its 2025 photo and USDA NAIP); Reagan
            National's buildings, the Pentagon, Rosslyn and the bridges from scans of the USGS 3D Elevation
            Program, 2014 to 2022 (public domain), the bridges in DC by the outlines of the Office of the
            Chief Technology Officer, CC BY 4.0. Zurich: swissBUILDINGS3D 3.0 and, for the
            bridges, swissSURFACE3D, Source: Federal Office of Topography swisstopo (shapes simplified,
            coloured from its photo). San Francisco and its airport: measured from the laser scans of the USGS
            3D Elevation Program, 2023 (public domain), the houses of a row told apart by the city's outlines
            (DataSF), PDDL 1.0; colours from USDA NAIP.
            Some landmarks of Washington and Boston are models of Tiltshift
            (https://github.com/tiltshift-maps/tiltshift), under the MIT License below (coloured for our light,
            what nobody sees left out). Those of Washington are adapted from Open Data DC, Office of the Chief
            Technology Officer and Office of Planning, CC BY 4.0, supplied without warranty; those of
            Boston from the city's 3D model, PDDL 1.0, and scans of the USGS 3D Elevation Program.

The land cover under trees/: © ESA WorldCover project 2021 (contains modified Copernicus Sentinel data
2021), CC BY 4.0. https://creativecommons.org/licenses/by/4.0/
Which trees those are: Copernicus Global Land Service, Land Cover 100 m, collection 3, 2019 (Buchhorn
et al., https://doi.org/10.5281/zenodo.3939050), CC BY 4.0.
Cities' own trees under trees/: Washington, District Department of Transportation, Urban Forestry Division
(DC GIS), CC BY 4.0 (thinned, some moved off streets and walls); Boston, Parks and Recreation Department
(https://data.boston.gov), and San Francisco, Public Works (DataSF), PDDL 1.0.

The landmarks of Tiltshift in city/:

MIT License

Copyright (c) 2026 Tiltshift contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;
