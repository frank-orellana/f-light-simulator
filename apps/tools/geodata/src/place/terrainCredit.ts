// What Terrain Tiles on AWS asks to be credited (Tilezen Joerd, docs/attribution.md, "Required
// attribution", read 2026-12-23; the source's terms_url): a statement for each region's data. The
// tiles mix them (GMTED2010 and ETOPO1 everywhere far out, the best regional data near the ground),
// so every place's ATTRIBUTION.txt carries the whole list, and its short credit (the game's start
// screen) names the data under it: 3DEP in the United States, the global sets elsewhere. Mapzen is
// to be credited only on Mapzen's own hosted service, which these tiles are not.

// The source: elevation.ts TERRAIN_SOURCE.

/** Joerd's required statements, one a region, as it words them. */
export const TERRAIN_TILES_ATTRIBUTION = [
  'ArcticDEM terrain data DEM(s) were created from DigitalGlobe, Inc., imagery and funded under National Science Foundation awards 1043681, 1559691, and 1542736',
  'Australia terrain data © Commonwealth of Australia (Geoscience Australia) 2017',
  'Austria terrain data © offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich',
  'Canada terrain data contains information licensed under the Open Government Licence – Canada',
  'Europe terrain data produced using Copernicus data and information funded by the European Union - EU-DEM layers',
  'Global ETOPO1 terrain data U.S. National Oceanic and Atmospheric Administration',
  'Mexico terrain data source: INEGI, Continental relief, 2016',
  'New Zealand terrain data Copyright 2011 Crown copyright (c) Land Information New Zealand and the New Zealand Government (All rights reserved)',
  'Norway terrain data © Kartverket',
  'United Kingdom terrain data © Environment Agency copyright and/or database right 2015. All rights reserved',
  'United States 3DEP (formerly NED) and global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey',
] as const;

/** The short credit of a place's terrain: in the United States (isUs), or elsewhere. */
export function terrainTilesCredit(isUs: boolean): string {
  return isUs
    ? 'United States 3DEP (formerly NED) and global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey; ETOPO1: U.S. NOAA; via Terrain Tiles on AWS'
    : 'Global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey; ETOPO1: U.S. NOAA; regional data as in ATTRIBUTION.txt; via Terrain Tiles on AWS';
}

/** The lines ATTRIBUTION.txt adds under the source: every region's statement. */
export const terrainTilesAttribution = () =>
  `\n  Required attribution (each region's data):${TERRAIN_TILES_ATTRIBUTION.map((line) => `\n    * ${line}`).join('')}`;
