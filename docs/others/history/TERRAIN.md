# History: docs/TERRAIN.md

Moved out of docs/TERRAIN.md on 2026-12-26. Not default reading.

## Plan: fly anywhere (the order once planned; all but the physics' floating origin is built)

Order: floating origin first (needed by everything else), then the global grid and
streaming with a coarse world, then POI packages.

## Plan, step 1: the imagery reasoning as first written

   *Imagery & vegetation on the same grid (two-tier ground):* rather than enlarging per-POI
   stitched JPEG rings (which loses resolution, duplicates coverage across nearby airports, and
   cannot scale to fly-anywhere) or stitching tile-aligned JPEGs that would still need a renderer
   rewrite, stream ground textures directly onto `worldTerrain.ts` tiles as
   `tiles/imagery/<z>/<x>/<y>.jpg` (UVs straight from the tile grid, with parent-tile fallback). From z12 on they are cleaned as they are
   baked (`place/cleanPhoto.ts`): no bridges, shadows or boats on the water, no copy of our own bridges under them.
   Open regional orthophotos (MassGIS, US NAIP, etc.) fill tiles where available, falling back to
   globally redistributable layers (ESA WorldCover / Sentinel-2 cloudless) everywhere else. Distant
   trees beyond the POI core follow the same `z/x/y` tile grid with per-tile local origins (safe
   for float32 thin-instances under floating origin).
