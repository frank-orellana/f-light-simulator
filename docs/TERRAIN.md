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
- **Importer.** `pnpm places build <ICAO>` (`src/place/terrain.ts`) runs on our
  machines only. A place gets ground photos of its own only if `place-settings/<slug>.json` names an `imagerySourceId`
  (`us-naip` in the United States); without one the build says nothing, and the ground up close is the blurred world photo.
  After adding it: `--only=ground`. Tiles are cached in its `data/cache/build`. Players get our file and never contact AWS.
- **Places that matter (POIs).** `FieldMap.pois` has a position and a radius for each. The
  terrain is sharpest over POIs and coarser with distance. Only airports have `flatten` and
  are levelled (with a `blend` ramp), but for the water beside them, which keeps its own height
  (`levelChunk`: where the place's `water.json` has water, so the terrain is built after it; a
  runway stays level over water, 75 m to each side and 60 m past its ends; banks lie in the water, in squares of 16 m). Every other POI, such as a canyon or a mountain, keeps
  its shape.
- **Chunks.** The area is 28 × 28 chunks of 512 m. Each chunk has its own grid of
  2^k + 1 samples a side, and its own tolerance (how far the mesh may stray from the data, square to the ground:
  up and down it would keep a cliff exact at any distance, core `squareTo`):

  | Distance from the nearest POI | Sample spacing | Tolerance |
  | --- | --- | --- |
  | Over a POI | 4 m | 0.3 m |
  | Up to 1.5 km | 8 m | 0.3 m → 1.3 m |
  | Up to 4 km | 16 m | 2 m |
  | Farther | 32 m | 4 m |

  A chunk with more than 2 % of its ground steeper than 41° (canyon walls, buttes) gets a step finer, but no finer than its heights know: 8 m in the United States,
  4 m in Switzerland, 16 m elsewhere (`finerForWalls` in `place/terrain.ts`). Where the tolerance is 2 m or more it doubles: a wide grid steps over
  what lies between, so the finer one is nearer to the ground all the same. The Grand Canyon's walls against their 1 m heights, square to the ground:

  | Chunk | Grid, tolerance | Triangles a chunk | Off by, mean | worst hundredth |
  | --- | --- | --- | --- | --- |
  | Farther than 4 km | 32 m, 4 m | 295 | 2.60 m | 18.7 m |
  | | **16 m, 8 m** | 333 | 2.45 m | 11.9 m |
  | | 16 m, 6 m | 450 | 2.03 m | 10.3 m |
  | Up to 4 km | 16 m, 2 m | 1,018 | 1.26 m | 8.1 m |
  | | **8 m, 4 m** | 1,157 | 1.13 m | 4.5 m |
  | | 8 m, 2 m | 2,233 | 0.72 m | 3.1 m |

- **Steep ground in the United States: 1 m heights** (`place/usgsFine.ts`), on top of the USGS's 10 m ones, which round a cliff off. The same agency's lidar
  (3DEP, "Digital Elevation Model (DEM) 1 meter", public domain, credit as for the 10 m heights), found through its
  [index](https://tnmaccess.nationalmap.gov/api/v1/products) by itself, for any place; only the pieces that are needed are read, into the shared build cache. They count from a slope of
  19° on and wholly from 31°, worked out every second of arc and evened out between, and not where nobody measured: so no step shows where they
  start or end. A sample is their mean over a square twice as wide as its grid's spacing (once as wide left the edges of ledges and roads a saw), not the height at one spot: that is a ledge's top or its foot by chance (up to
  11 m from the mean at 16 m apart), and straight edges came out as rows of teeth. On an edge between two grids both take the wider one's (`cellAt`). For a map's grids of 16 m and finer (SIGHTS.md); the streamed ground, a sample every 60 m, stays by the 10 m ones. Covered: all of the Grand Canyon's
  steep ground within 7 km of the middle; of Monument Valley's a third, as the lidar ends at the state line (37.0): the mesas in Utah, not the Mittens and Merrick Butte in Arizona.
  The whole files of these two places, with their addresses and SHA-256, are on Frank's PC (`data/usgs-1m/`).

- **Simplification.** RTIN (`core/rtin.ts`, the Martini method) leaves out as many samples
  as the tolerance allows. Each triangle's error is the worst of all the samples under it,
  so the tolerance is a true bound. The simplified surface is then written back into the
  grid (`flattenToMesh`). The file rounds it to 1 cm, and the game meshes it again within 2 cm: once it has (`terrainSteps`), the
  terrain's heights are that mesh's, and `terrainHeight` takes the triangle drawn there (`heightInCell`), not a mean of the cell's four
  corners, which was metres off on a canyon's walls. So the physics stands on what is drawn, to a tenth of a millimetre.
- **Seams.** Each chunk is simplified by itself, often from heights of another zoom than its neighbour's, so left at that their edges differ by up to both tolerances: a step
  that stops a taxiing model (0.35 m in Logan's south apron), or 50 m in a cliff. So the builder first simplifies each edge once for the two chunks (`place/terrainSeams.ts`),
  between samples that both have and with the coarser one's heights, and both meshes keep to that line. Only rounding is left, the file's 1 cm and the game's 2.
  `pnpm places check-seams [slug ...]` measures it in built maps, as the game draws and flies them.
- **Water.** Level samples (lakes, rivers, the sea) may stray 0.3 m at most, whatever the chunk's tolerance
  (`src/place/levelWater.ts`); the streamed tiles the same, and those coarser than z12 take the water's height
  from finer ones, as theirs has the banks averaged in. It costs up to a sixth more triangles in most tiles with
  water, two thirds in Boston's coarsest.
- **Format.** `core/terrain.ts` holds the chunk sizes and Int16 heights at a 1 cm step.
  Marshfield is 1.7 MB (0.7 MB gzipped) and 104k triangles.
- **Loading.** The app fetches the file before flying (`loadTerrain`), and `withTerrain`
  stands every structure on the ground under it. The browser meshes each chunk again at
  1 cm, which rebuilds the same mesh. It takes about 0.35 s for Marshfield on a desktop.
  The ground is some 200 blocks of 2 × 2 chunks (1 km) in a few shared buffers (`render/pool.ts`), so two to four draws, with skirts only where neighbouring chunks
  of different detail do not fit, seen from one side. Coarser versions for far away come later, in the background (`farBlock`): they measure
  their error square to the ground, so on a wall their skirts reach as much deeper as that error is straight down, or the sky shows through.
  A skirt's corners are its own, marked by a normal half as long: the game draws it as far back as the ground it hangs from (`render/groundOffset.ts`), or its edge shows
  through taxiways seen along the ground, as dashes one pixel high.
  Paving (`render/worldAeroways.ts`) and streets (`render/streetRibbons.ts`) are laid on the ground's triangles, so they have the steps that the ground has where two parts meet
  (decimetres in the streamed tiles, a centimetre or two in a map's own ground: "Seams" above) and would have nothing in them: their higher side
  gets an upright edge there, down to the lower ground (`render/seams.ts`), lit as the street it goes on from. They are never raised to close them: aircraft stand on the ground drawn.
  A streamed neighbour that changes level and so its height by over 1 cm has the paving laid again, edge and all. Streets lie on a map's own ground only, which never changes.
- **Tunnels** are exceptions to the one height a place (core `tunnels.ts`): some numbers each (mouths, width, vault, cuttings). The world's ground is cut
  where it crosses their space, and there the physics has air, road, walls and vault. Drawn by `render/worldTunnels.ts`. Only through the world's tiles so far, not
  a map's own terrain file.

### Kept for later

- **Option 2: pre-built meshes.** If meshing at load is too slow on phones, the importer
  could also write each chunk's mesh (vertices and triangles), so the browser only uploads
  it. The file grows by roughly the size of the mesh. A Web Worker is a cheaper first step.
- **Better data where it exists.** USGS 3DEP 1 m lidar on level ground too (shapes of runways,
  ditches and dunes; steep ground has it). Copernicus DEM GLO-30 (30 m, free, with attribution) for the rest of
  the world, sharper and newer than SRTM.

## Distant mountains

The ground fades into the haze from 6 to 11.5 km. A place whose skyline has mountains beyond that gets them as one
coarse mesh with one small photo, drawn on High and Ultra. A flat place gets no file, so no request and no draw.

- **The rule** (geodata `src/place/farMountains.ts`, core `farMountains.ts`), at the build, never in the game: from 150 m
  over the field, at its middle and 4 km to each side, the skyline of the ground 12 to 120 km out, over all
  nearer ground, with the earth's curve and the air's bending of light taken off. A stretch at least 2° wide that stands
  0.75° or more over the flat horizon is kept, out to where it falls under 0.4°. How much of the skyline reaches 0.75°:

  | Place | Of the bearings | Highest | Kept |
  | --- | --- | --- | --- |
  | Zurich (lszh) | 32 % | 1.90° at 62 km | 3 stretches, 5,107 triangles, 112 kB |
  | El Salvador (mslp) | 40 % | 3.84° at 28 km | 2, 5,408 triangles, 90 kB |
  | Lake Tahoe (ktvl) | 43 % | 4.19° at 15 km | 6, 5,227 triangles, 117 kB |
  | Boston (kbos) | 0 | 0.09° | none |
  | Washington (kdca) | 0 | 0.12° | none |
  | Grand Canyon | from 2,218 m: 24 % | | 1, 5,497 triangles, 111 kB |
  | Grand Canyon | from 2,400 m, as built | | none |
  | Monument Valley | from 1,550 m | | 4, 5,178 triangles, 118 kB |

- **"The field" is the origin's height** (`origin.elevation_m` in the place's settings), and the mesh fades towards its foot from there too. Where the ground at the
  origin lies deep, as in a canyon, set it to the height people fly from, or a bit above: else a rim's foot is faded and its top floats.
  The haze round RC flying (`render/boundary.ts`) does not depend on it: it reaches down under the lowest ground along the area's edge, wherever that is, and up to 800 m over
  the highest there, at most over the origin's (`render/wallExtent.ts`). Its far haze ends
  softly from 20 to 270 m under the origin's height, so a canyon keeps its colours; deeper down it shows only within 250 m of the aircraft, with the grid. It fades over the last 100 m before the edge and is not seen from outside.
- **Heights** come from zoom 11 and count only where zoom 10 agrees within 250 m: each has false peaks, of
  kilometres, where the other has none.
- **Files** of the place, named in place.json (`mountains`), so they come and stay offline with it: `mountains.bin` (FLMT) and
  `mountains.jpg` (1024 × 512, the cloudless Sentinel-2 mosaic, credited with the map's pictures).
  For a place already built: `pnpm places build <ID> --only=mountains` changes nothing else in it.
- **Drawing** (`render/farMountains.ts`): one draw, no lights, no shadows, not in the physics. They are where they really are on the
  screen, but in the depth buffer they stand at about 11.2 km, and they are drawn after the ground, the very last of what is solid (`drawnLate(mesh, true)`): they
  write no depth, so ground drawn after them would paint its faded shape over them, a range cut off in mid-air. So nearer ground hides them,
  while ground beyond, faded to the sky's colour, does not cut its shape out of them, and the cameras' far end
  (and with it the depth's precision) stays as it is.
- **Haze** of their own, towards `scene.fogColor`: with distance they lose contrast (to a third every 90 km) and, sooner,
  colour (20 km); what is darker than the haze keeps 60 % of the difference, so a wood far off is blue, not black. It is in their colour alone.
- **Fade**, in how far they are seen through (or a near ridge, faded, cuts its shape out of those behind), by whichever is least of:
  - the skyline's height as seen from the eye now, for 256 bearings round the eye, 8 a frame (after a jump all at once): from the top of the faded ground (9 to 11.5 km), at most
    0.05 (rise over distance) under the eye's level, up to 90 % of the skyline there. The skyline is evened out over 10°, and one that
    rises less than 0.03 fades as a whole, wholly under 0.006: so no small top stands alone over the haze;
    one that rises less than 0.02 over the field (150 m over the origin's height, seen from there) fades as a whole too, wholly under 0.013: of a far, flat rim only
    a hairline along its top would float in the sky (core `skylineClear`);
  - the height over the field, whatever the eye's, up to 0.03: from high up it looks over the low country the file leaves out;
  - the distance, from 11.5 to 18 km from the eye, and from 12 to 16 km from the place's origin, where the file begins; and the last 5° at the ends of a stretch.
- **No sharp ends:** how clear they are as a whole changes by at most an eighth from a bearing (1.4°) to the next (core `tapered`), so a range that ends, or goes behind
  a fogged hill, thins out over 11°.
- **After a change look from elsewhere than the field too:** `pnpm shot --map ktvl --eye 0,300,31000 --look 5600,100,36600` (Lake Tahoe). Keep the point looked at
  within 12 km of the eye and below it: the free camera comes no farther from it, and stands somewhere else without a word.
- **The triangles face the other way** from Babylon's default (`sideOrientation`): without it only the slopes turned away are drawn, each
  range cut off below in a straight line.

## Skylines

A city's own 3D model streams (below, `tiles/city`). Its tall buildings also come with the place, so that downtown Boston
stands across the harbour from Logan before the tiles arrive, and without a connection.
- **The rule** (geodata `src/place/skyline.ts`), at the build, for any place with a city model near by: what is taller than 60 m
  (core `LANDMARK`, what the streamed skyline shows on every preset) within 7 km of the field (High's skyline), each as the shape that
  stands for it far away in the streamed tile, unchanged. No such building, no file.
- **The file**, named in place.json (`skyline`): `skyline.bin`, gzip over one pack (FLWP) of the same `FLCM` tiles, 25 kB of cover each before
  gzip. Its cover is only the ground under those buildings, so the map's own houses beside them stay. Logan: 149 buildings in 8 tiles,
  38,000 triangles, 372 kB. From 40 m up it would be 0.7 MB, from 100 m up 0.15 MB with 51 buildings; what is long but low
  (High's skyline shows that too) comes to 1.2 MB, for piers and terminals that hardly show.
- For a place already built: `pnpm places build <ID> --only=skyline` changes nothing else in it. Again after the city's tiles are made anew.
- **Drawing** (`render/worldBuildings.ts`): a tile of the file is a city's tile that is there at once, with the same facades, night, seasons, and
  walls to crash into. When the streamed one comes, its meshes are built out of sight and take over in one frame (`cityMeshes`'
  `before`); if it is there first, the file's is not built. Seen from close by, a tower of the file stays its far shape.
- **Its cost** at Logan with nothing streamed: 2 to 4 draws and 13,000 to 28,000 triangles more, no textures. With the city streamed and
  standing still, the same triangles as without the file (`pnpm bench --against`) and at most one or two draws more; in flight up to 6,000 triangles more.

## Plan: fly anywhere

The goal: the whole world is flyable at coarse detail, finer terrain loads near a POI as
the aircraft approaches, and some POIs ship with the app.

1. **Tiles on a global grid.** The same chunks, addressed on a world grid (Web Mercator `z/x/y`)
   rather than per map. The coarsest level covers the world; a POI adds finer levels round itself.
   Baked by the same importer and served from our host (Cloudflare R2 behind
   a CDN), never from the data providers.
   *Built:* core `worldTiles.ts` (tiles about square on the ground, axis-aligned in a map's frame;
   `tilesAround` picks them by a quadtree). `pnpm --filter geodata world-terrain <ICAO | lat,lon> [km] [--out=dir]`
   bakes every tile a camera within that radius may draw into
   `apps/web/public/tiles/terrain` (not in git; 216 tiles, about 5 MB, for the 10 km square round
   Marshfield): zoom 9 to 13 (a sample every 28 m), drawn to 12 km.
   - *False peaks:* the source's zooms 9 to 11 have spikes and pits up to kilometres high that zoom 12 lacks, so each of
     their pixels is kept within the zoom 12 ground there (geodata `place/elevation.ts`; a zoom 9 tile reads some 64
     tiles of zoom 12, kept in the download cache). `pnpm --filter geodata world-terrain --check` lists the baked tiles that stand over 40 m
     off that ground, `--check --fix` bakes just those again; `--out=dir` for another folder than `data/places/tiles/terrain`.
   - *Anywhere unbaked:* `WORLD_TILES.minZoom` stays `9`; `worldTerrain.ts` falls back to
     `COARSE_ZOOMS = [6, 3]`: it fetches the enclosing `z6` (server) or `z3` (bundled) chunk and
     imagery tile, makes a `z9` chunk with `sampleSubChunk()` and crops the coarse tile's UVs, so
     no huge distorted meshes. `pnpm --filter geodata world-global <zooms> [--out=dir]` bakes the
     global levels (`z3` bundled: 64 tiles, about 1.2 MB, NASA Blue Marble; `z6` for the
     server/CDN: 4,096 tiles, EOX Sentinel-2 cloudless).
   - *On demand:* on a cache miss geodata's
     `/places/tiles/{terrain,imagery,trees,buildings,aeroways,streets,water,piers,city}/` endpoint
     (`place/onDemandTiles.ts`, in a process apart: geodata README, "What the server may do itself") bakes the tile and
     writes it atomically to disk: `z9–z13` terrain
     (AWS Terrarium) and imagery (MassGIS in MA, US NAIP in the US, EOX Sentinel-2 cloudless
     elsewhere), `z14` trees (ESA WorldCover 10 m, conifers by Copernicus forest type 100 m,
     `FLWT` v1), `z14` buildings (OpenFreeMap MVT with real `render_height`, `FLWB` v2), `z14`
     aeroways (OpenFreeMap taxiway centrelines and `ref`, aprons, helipads, gates with where an
     airliner stands, `FLWA` v2). So any searched airport gets sharp imagery, elevation, trees,
     buildings and taxiways with no baking by hand. `z14` `streets` tiles (`FLST`, core
     `worldStreets.ts`) hold streets past a place's own `streets.bin`; both say which are unpaved, by OpenStreetMap's
     `surface` (OpenFreeMap passes it on as paved or unpaved). A street without one is paved: in the 24 km square round Marshfield that is 1,392 km of 1,772, and a
     guess from the small roads within 1 km of it makes dirt of 14 to 36 of the 193 km there known to be paved. Tracks (`highway=track`) are not streets: the photo alone shows them. In Boston `z14` `city`
     tiles (`FLCM`, core `cityModels.ts`) hold the city's own 3D model (public domain), drawn in
     place of the OpenStreetMap buildings where it stands.
   - *Detail zones:* inside a map's `detailZones` (`place.json` / `FieldMap.detailZones`, set per
     POI in geodata) `tilesAround` splits terrain and imagery deeper near the camera, to `z14`
     (about 3.5 m/px, 14 m DEM) or `z15` (about 1.7 m/px, 7 m DEM), with nothing added to `place.json`. Built places scale their
     imagery rings (`pilot`/`near`/`far`, up to 4096 px) for large hubs; half sizes can be set by
     hand in geodata.
   - Streamed `FLWA` tiles register surface checkers in `FieldMap.world` (`WorldGround.surfaceAt`),
     so wheels roll on asphalt and concrete and streamed trees stay off taxiways and aprons.
   - Licences: OpenFreeMap layers (`FLWB`/`FLWA`, ODbL 1.0) stay separate from the public-domain
     and CC-BY `place.json` manifests (Collective Database), with OpenStreetMap credited in the app.
   - *Imagery on the same grid (two-tier ground):* ground pictures stream onto the
     `worldTerrain.ts` tiles as `tiles/imagery/<z>/<x>/<y>.jpg` (UVs from the tile grid, a parent
     tile stands in), instead of ever larger stitched rings per POI, which lose resolution,
     overlap between airports and cannot fly anywhere. From z12 on they are cleaned as baked
     (`place/cleanPhoto.ts`): no bridges, shadows or boats on the water, no copy of our own
     bridges under them, and lawns that were pale that day are green (`place/photoLawns.ts`),
     as is, in patches, the grass of airfields (`place/photoAirfields.ts`); in photos of early spring
     yards turn to grass and the ground of woods to litter (`place/photoYards.ts`). Open regional orthophotos (MassGIS, US NAIP and others) where there are
     some, else globally redistributable layers (ESA WorldCover, Sentinel-2 cloudless). Far trees
     use the same grid with a local origin per tile (safe for float32 thin instances under a
     floating origin).
2. **Floating origin.** GPU positions are 32-bit, sharp to a few millimetres only within
   about 10 km of the origin. The physics keeps 64-bit positions in a local frame; when the
   aircraft goes far, that frame moves to a new origin (lat, lon) and every position shifts with
   it. Earth's curvature can be ignored within about 50 km of the origin.
   *Built for drawing:* Babylon's large-world rendering (64-bit matrices, everything drawn
   relative to the camera); custom shaders take positions relative to
   `scene.floatingOriginOffset`; a map's terrain is placed from its origin, at most 7 km away.
   Still absolute float32: thin-instance matrices (trees, buildings), so each streamed tile
   carries its own local origin. *Not yet:* a floating origin for the physics frame. Its 64-bit
   positions are precise anywhere; it matters once flights go far enough for the flat map frame
   to drift from the Earth (about 50 km).
   *Depth:* the ground is drawn some steps of the depth buffer back, under its streets and
   aeroways (`render/groundOffset.ts`). Past 3.5 km, where none are drawn, that fades out: a near
   plane of 0.02 m leaves about 25 steps at 10 km, and ground pushed to the far end all has one
   depth, so what is behind a ridge shows through. New ground materials use `setBack`.
   What lies on the ground is cut along its triangles (`render/onGround.ts`), half a millimetre to 2 mm above them (`LIFTS`): a large flat
   triangle sinks into the ground between its corners, and no offset hides that everywhere.
   A map's own taxiways and aprons are slabs over its terrain (Marshfield's): they are ground to lay on too (`slabTop`).
   Nothing is drawn higher over what the physics stands on: a whoop's rings are 1 cm high. Near by those lifts keep the layers apart, from some metres on their
   depth offsets do. A painted runway is at its structure's very top, 5 cm over the ground; where two cross only the upper is drawn (`render/runwayPieces.ts`).
3. **Streaming.** A quadtree around each camera picks a level per tile: fine nearby,
   coarse far away. The physics never waits for a download: it reads the finest tile
   already loaded under the aircraft, and the coarse level is always loaded. Prefetch
   ahead along the velocity, and switch levels while well above the ground, so the ground
   never jumps under the wheels.
   *Built:* `render/worldTerrain.ts` draws tiles round the camera every half second. A loaded
   parent stands in for a tile still loading, the map's own terrain is drawn where it has some,
   and everything fades into haze from 6 km.
   - The physics stands on the tiles shown, on their very triangles (core `layOnMesh`, `heightInCell`): the heights a tile's
     mesh is made from are up to 2 cm off it, and a whoop's lens, 2 cm up, was in the ground. The renderer hands them to `FieldMap.world` (core
     `WorldGround`), whose sea counts as water; lakes and rivers come from tiles of their own
     (`tiles/water/12`, core `worldWater.ts`, OpenStreetMap, some 4 KB each).
     `render/worldWater.ts` paints them on two pictures that go with the camera, read by the
     map's own ground and the world's alike; the map's own `water.json` (2.5 km, with the
     editor's corrections) goes over them. In it a reservoir is as low as the day its ground was measured, not
     as full as its outline (geodata `place/lakeShore.ts`): where half of a body of water lies within 1 m of one
     height, its cells more than 3 m over that are dry. Rivers have no such height and stay as drawn, and so does
     the sea (a level of 2 m or less): it was measured at low water, with its flats bare.
   - Where no tile is shown, the edge of the map's terrain carries on. At Marshfield the two
     differ by 0.4 m on average (2.7 m at worst): the tiles ease into the terrain's edge over
     250 m (`EDGE_BLEND`), and the physics stands on the eased tiles. A tile turning into its
     children can still shift the ground slightly.
   - The views following the aircraft may fly as far as world terrain is baked
     (`FieldMap.worldReach`, 10 km at Marshfield, baked by `pnpm --filter geodata world-terrain KGHG`), and over
     the whole of the city the map lies in, where it has one of its own (`cityArea`); the RC
     view keeps its line-of-sight limit.
4. **POI packages.** A POI is fine terrain plus close-in imagery, trees and structures
   (`place.json`). Stitched rings (`pilot` 300 m, `near` 1,000 m, `far` 2,500 m until world
   tile imagery covers 1 to 2.5 km and more) give 15 to 30 cm/px runway detail in one draw call
   and work offline for bundled airports; `worldTerrain.ts` imagery covers the surroundings.
   Runways are drawn procedurally from `place.json` over the flattened terrain.
   - A shipped POI is bundled in the app (`apps/web/public/places/`). Online POIs and updates to
     bundled ones are listed in a remote `places/index.json` (from `PLACES_BASE_URL`: local
     geodata through the Vite proxy in dev, Cloudflare R2 behind a CDN in production); a remote
     entry wins when `remote.version > bundled.version`.
   - Target `<= 15 MB` per airport. Downloads are cached (Cache API on web, files on native), 300 MB
     budget, bundled and kept maps exempt (CONTENT_RELEASES.md, Downloads and offline maps).
5. **The rest of the world.** Terrain everywhere. Ground colour from land cover (ESA
   WorldCover, CC BY 4.0), because aerial photos usually cannot be redistributed. It looks
   plain but is flyable.
6. **Performance.** Mesh in a Web Worker, add level of detail by distance, and set a view
   distance with fog to hide where the terrain ends. Each level joins the graphics presets.
