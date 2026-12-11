// The sources we know of and may use. Licence first: only public domain or CC0 go into the
// game's own files; anything share-alike (OpenStreetMap's ODbL) is kept out on purpose.
export interface Source {
  id: string; name: string; kind: string; coverage: string; licence: string;
  credit?: string; endpoint?: string; resolution_m?: number; notes?: string;
}

export const SOURCES: Source[] = [
  {
    id: 'faa-nasr', name: 'FAA NASR 28-day subscription', kind: 'airports', coverage: 'US', licence: 'public domain',
    endpoint: 'https://www.faa.gov/air_traffic/flight_info/aeronav/aero_data/NASR_Subscription/',
    notes: 'Airports, runways, runway ends (coordinates, headings, elevations, displaced thresholds).',
  },
  {
    id: 'massgis-ortho-2025', name: 'MassGIS 2025 aerial imagery', kind: 'imagery', coverage: 'US-MA', licence: 'public domain',
    credit: 'MassGIS (Bureau of Geographic Information), Commonwealth of Massachusetts EOTSS',
    endpoint: 'https://tiles.arcgis.com/tiles/hGdibHYSPO59RG1h/arcgis/rest/services/Massachusetts_Aerial_Imagery_2025/MapServer/tile/{z}/{y}/{x}',
    resolution_m: 0.15, notes: 'Web Mercator tile cache, 256 px, zoom 0-23. Spring (leaves off).',
  },
  {
    id: 'massgis-structures', name: 'MassGIS Building Structures (2-D)', kind: 'buildings', coverage: 'US-MA', licence: 'public domain',
    credit: 'MassGIS (Bureau of Geographic Information), Commonwealth of Massachusetts EOTSS',
    endpoint: 'https://services1.arcgis.com/hGdibHYSPO59RG1h/ArcGIS/rest/services/Building_Structures/FeatureServer/0',
    notes: 'Footprint polygons, no heights. ArcGIS query, 2000 features a page.',
  },
  {
    id: 'ccap-ma-2016', name: 'NOAA C-CAP high-resolution land cover 2016 (Massachusetts)', kind: 'landcover', coverage: 'US-MA',
    licence: 'public domain', resolution_m: 1,
    endpoint: 'https://gis.eea.mass.gov/imgsvr/rest/services/Hosted/Massachusetts_C_CAP_Land_Cover_High_Res_2016/ImageServer',
    notes: 'Classes: 9 deciduous forest, 10 evergreen forest, 13 palustrine forested wetland, 2 impervious ...',
  },
  {
    id: 'usgs-naip', name: 'USDA NAIP imagery (via USGS)', kind: 'imagery', coverage: 'US', licence: 'public domain',
    endpoint: 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer',
    resolution_m: 0.6, notes: 'Whole country, summer (leaves on), every 2-3 years. The default where no state imagery.',
  },
  {
    id: 'usgs-3dep', name: 'USGS 3D Elevation Program', kind: 'elevation', coverage: 'US', licence: 'public domain',
    endpoint: 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer',
    resolution_m: 1, notes: 'Bare-earth elevation (DEM), 1 m where lidar exists, 10 m everywhere. Hills, valleys, canyons.',
  },
  {
    id: 'usgs-nlcd', name: 'USGS National Land Cover Database', kind: 'landcover', coverage: 'US', licence: 'public domain',
    resolution_m: 30, notes: 'Forest, water, developed ... everywhere; coarse, for trees beyond high-res coverage.',
  },
  {
    id: 'wikidata', name: 'Wikidata', kind: 'landmarks', coverage: 'world', licence: 'CC0',
    endpoint: 'https://query.wikidata.org/sparql',
    notes: 'Landmarks with coordinates, kinds, heights, lengths: bridges, towers, peaks, canyons, parks.',
  },
  {
    id: 'usgs-gnis', name: 'USGS Geographic Names Information System', kind: 'landmarks', coverage: 'US', licence: 'public domain',
    notes: 'Every named feature: summits, rivers, lakes, parks ...',
  },
];
