# Terrain

How the ground's shape is made, loaded and drawn, and the plan for flying anywhere.

## Today: a terrain file per map

- **Source.** [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/)
  (Mapzen's terrarium PNGs: height = R·256 + G + B/256 − 32768 m). Free, no key, credit
  required (shown on the start screen; each region's statement in the place's ATTRIBUTION.txt,
  geodata `src/place/terrainCredit.ts`). In the US the data is USGS 3DEP (about 3–10 m);
  elsewhere SRTM and others (about 30–90 m). Where a country's own ground is better, `elevation()` takes
  that from zoom 12 on, for maps and world tiles alike: Switzerland's 2 m grid (`src/place/swissGround.ts`,
  4 m kept), and the United States' 10 m of today (`src/place/usgsGround.ts`: the USGS's files of a degree, read a piece
  at a time). Another country is one more such file.
- **Importer.** `pnpm build-place <ICAO>` in the geodata app (`src/place/terrain.ts`) runs on our
  machines only. Tiles are cached in its `data/cache/build`. Players get our file and never contact AWS.
- **Places that matter (POIs).** `FieldMap.pois` has a position and a radius for each. The
  terrain is sharpest over POIs and coarser with distance. Only airports have `flatten` and
  are levelled (with a `blend` ramp). Every other POI, such as a canyon or a mountain, keeps
  its shape.
- **Chunks.** The area is 28 × 28 chunks of 512 m. Each chunk has its own grid of
  2^k + 1 samples a side, and its own tolerance (how far the mesh may stray from the data):

  | Distance from the nearest POI | Sample spacing | Tolerance |
  | --- | --- | --- |
  | Over a POI | 4 m | 0.3 m |
  | Up to 1.5 km | 8 m | 0.3 m → 1.3 m |
  | Up to 4 km | 16 m | 2 m |
  | Farther | 32 m | 4 m |

- **Simplification.** RTIN (`core/rtin.ts`, the Martini method) leaves out as many samples
  as the tolerance allows. Each triangle's error is the worst of all the samples under it,
  so the tolerance is a true bound. The simplified surface is then written back into the
  grid (`flattenToMesh`), so the physics flies over exactly what is drawn.
- **Water.** Level samples (lakes, rivers, the sea) may stray 0.3 m at most, whatever the chunk's tolerance
  (`src/place/levelWater.ts`); the streamed tiles the same, and those coarser than z12 take the water's height
  from finer ones, as theirs has the banks averaged in. It costs up to a sixth more triangles in most tiles with
  water, two thirds in Boston's coarsest.
- **Format.** `core/terrain.ts` holds the chunk sizes and Int16 heights at a 1 cm step.
  Marshfield is 1.7 MB (0.7 MB gzipped) and 104k triangles.
- **Loading.** The app fetches the file before flying (`loadTerrain`), and `withTerrain`
  stands every structure on the ground under it. The browser meshes each chunk again at
  1 cm, which rebuilds the same mesh. It takes about 0.35 s for Marshfield on a desktop.
  The ground is 49 meshes (blocks of 4 × 4 chunks), with skirts where neighbouring chunks
  of different detail meet.

### Kept for later

- **Option 2: pre-built meshes.** If meshing at load is too slow on phones, the importer
  could also write each chunk's mesh (vertices and triangles), so the browser only uploads
  it. The file grows by roughly the size of the mesh. A Web Worker is a cheaper first step.
- **Better data where it exists.** USGS 3DEP 1 m lidar for US maps (shapes of runways,
  ditches and dunes). Copernicus DEM GLO-30 (30 m, free, with attribution) for the rest of
  the world, sharper and newer than SRTM.
- **Seams.** Neighbouring chunks are simplified separately, so their edge heights can
  differ by up to the coarser one's tolerance. Skirts hide this from the eye, but the
  physics sees a step that small. If it matters, simplify both edges together.

## Plan: fly anywhere

The goal: the whole world is flyable at coarse detail, finer terrain loads near a POI as
the aircraft approaches, and some POIs ship with the app.

1. **Tiles on a global grid.** The same chunks, but addressed on a world grid (Web Mercator tile
   `z/x/y`) rather than per map. The coarsest level covers the world; a POI adds finer levels
   around itself. They are baked by the same importer and served from our host (e.g. Cloudflare R2
   behind a CDN), never from the data providers.
   *Started:* core `worldTiles.ts` (Web Mercator `z/x/y`, about square on the ground, axis-aligned
   in a map's frame; `tilesAround` picks them by a quadtree) and
   `pnpm world-terrain <ICAO | lat,lon> [km] [--out=dir]` in geodata, which bakes every tile a
   camera within that radius may draw into `apps/web/public/tiles/terrain` (not in git: 216 tiles,
   about 5 MB, for the 10 km square around Marshfield). Zoom 9 to 13 (a sample every 28 m), drawn
   to 12 km. For unbaked areas anywhere on Earth, `WORLD_TILES.minZoom` stays at `9` while
   `worldTerrain.ts` falls back to `COARSE_ZOOMS = [6, 3]`: it fetches the enclosing `z6` (server)
   or `z3` (bundled) terrain chunk and imagery tile, synthesizes a `z9` terrain chunk via
   `sampleSubChunk()`, and crops the coarse imagery tile's UVs—avoiding huge distorted meshes.
   `pnpm --filter geodata world-global <zooms> [--out=dir]` bakes global coarse levels (`z3`
   bundled is 64 tiles, ~1.2 MB total with NASA Blue Marble; `z6` for server/CDN is 4,096 tiles
   with EOX Sentinel-2 cloudless). On cache miss, geodata's
   `/places/tiles/{terrain,imagery,trees,buildings,aeroways,streets,water,piers,city}/` endpoint (`place/onDemandTiles.ts`)
   also bakes `z9–z13` terrain (AWS Terrarium), `z9–z13` imagery (MassGIS in MA, US NAIP across the
   US, EOX Sentinel-2 cloudless globally), `z14` trees (ESA WorldCover 10 m, conifers by Copernicus forest type 100 m, `FLWT` v1), `z14`
   buildings (OpenFreeMap MVT with real `render_height`, `FLWB` v2), and `z14` airport aeroways
   (OpenFreeMap MVT taxiway centrelines + `ref`, apron polygons, helipads, and gates with where an airliner stands at each, `FLWA` v2)
   dynamically on demand and writes them atomically to disk, so any searched airport upgrades from
   `z3`/`z6` to sharp imagery, elevation, trees, 3D buildings, and paved taxiways/aprons
   automatically without manual pre-baking. `z14` `streets` tiles (`FLST`, core `worldStreets.ts`) hold
   the streets past a place's own `streets.bin`. In Boston `z14` `city` tiles (`FLCM`, core `cityModels.ts`) hold the
   city's own 3D model (public domain), drawn in place of the OpenStreetMap buildings where it stands. Inside a map's `detailZones` (`place.json` /
   `FieldMap.detailZones`, configurable per POI in geodata), `tilesAround` splits terrain and
   imagery deeper up to **`z14`** (~3.5 m/px, 14 m DEM) or **`z15`** (~1.7 m/px, 7 m DEM) near
   the camera, streaming sharper imagery and elevation without bloating `place.json`. Built places
   also auto-scale imagery rings (`pilot`/`near`/`far`, up to 4096 px) for large multi-runway hubs
   while allowing manual half-size overrides in geodata. Streamed `FLWA` tiles also register surface checkers
   into `FieldMap.world` (`WorldGround.surfaceAt`) so wheels roll smoothly on asphalt/concrete and
   streamed trees stay clear of taxiways and aprons. OpenFreeMap layers (`FLWB`/`FLWA`, ODbL 1.0)
   remain cleanly separated from public-domain/CC-BY `place.json` manifests (Collective Database)
   with in-app OpenStreetMap attribution.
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
2. **Floating origin.** GPU positions are 32-bit, sharp to a few millimetres only within
   about 10 km of the origin. The physics keeps 64-bit positions in a local frame. When the
   aircraft goes far from the origin, that frame moves to a new origin (lat, lon) and
   every position shifts with it. Earth's curvature can be ignored within about 50 km of
   the origin.
   *Started:* the engine uses Babylon's large-world rendering (64-bit matrices, everything
   drawn relative to the camera), and the custom shaders take positions relative to
   `scene.floatingOriginOffset`. Terrain blocks hold vertices relative to their own centre.
   Still absolute float32: thin-instance matrices (trees, buildings), so each streamed
   tile must carry its own local origin.
3. **Streaming.** A quadtree around each camera picks a level per tile: fine nearby,
   coarse far away. The physics never waits for a download: it reads the finest tile
   already loaded under the aircraft, and the coarse level is always loaded. Prefetch
   ahead along the velocity, and switch levels while well above the ground, so the ground
   never jumps under the wheels.
   *Started:* `render/worldTerrain.ts` draws tiles around the camera every half second. A
   loaded parent stands in for a tile still loading, the map's own terrain is drawn where it
   has some, and everything fades into haze from 6 km. Plain land and sea colours.
   The physics stands on the tiles shown: the renderer hands them to `FieldMap.world`
   (core `WorldGround`), whose sea counts as water, and whose lakes and rivers come from tiles of their own
   (`tiles/water/12`, core `worldWater.ts`, OpenStreetMap, some 4 KB each). `render/worldWater.ts` paints them on two
   pictures that go with the camera, read by the map's own ground and the world's alike; the map's own `water.json`
   (2.5 km, with the editor's corrections) goes over them. Where no tile is shown, the edge of the
   map's terrain carries on. At Marshfield the two were measured apart by 0.4 m on average
   (2.7 m at worst): the tiles ease into the terrain's edge over 250 m (`EDGE_BLEND`), and the
   physics stands on the eased tiles. A tile turning into its children can still shift the
   ground slightly.
   The views following the aircraft may fly as far as the world terrain is baked
   (`FieldMap.worldReach`, 10 km at Marshfield, which geodata's
   `pnpm world-terrain KGHG` bakes); the RC view keeps its line-of-sight limit. Not yet: a floating origin for the
   physics frame. Its 64-bit positions are precise anywhere; it matters once flights go far
   enough for the flat map frame to drift from the Earth (about 50 km).
4. **POI packages.** A POI is fine terrain plus close-in imagery, trees and structures (`place.json`).
   Close-in stitched rings (`pilot` at 300 m and `near` at 1,000 m; `far` at 2,500 m until world
   tile imagery covers 1–2.5 km+) deliver 15–30 cm/px runway/RC detail in one draw call and work
   100% offline for bundled airports, while `worldTerrain.ts` imagery tiles seamlessly cover the
   surroundings without a green void. A shipped POI is bundled in the app (`apps/web/public/places/`).
   Online POIs and updates to bundled POIs are listed in a remote `places/index.json` (served from
   `PLACES_BASE_URL`: local geodata via Vite proxy in dev, Cloudflare R2 behind a CDN in prod);
   remote entries override bundled ones when `remote.version > bundled.version`. Downloaded POIs
   are cached locally (Cache API on web, files on native) with a **300 MB** LRU eviction budget
   (bundled/pinned exempt) and a target size of `<= 15 MB` per airport. Runways are rendered
   procedurally from `place.json` over the flattened terrain.
5. **The rest of the world.** Terrain everywhere. Ground colour from land cover (ESA
   WorldCover, CC BY 4.0), because aerial photos usually cannot be redistributed. It looks
   plain but is flyable.
6. **Performance.** Mesh in a Web Worker, add level of detail by distance, and set a view
   distance with fog to hide where the terrain ends. Each level joins the graphics presets.

Order: floating origin first (needed by everything else), then the global grid and
streaming with a coarse world, then POI packages.
