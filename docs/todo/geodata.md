# To do: Geodata

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Maps and content. Finished items go to [DONE.md](../others/DONE.md).

## Frank's list of 2026-12-17
- [ ] Water by hand: draw "water" and "not water" areas of a place in the geodata map, kept in its
      place.json like the flying area, for what the land cover still gets wrong (streams, ponds).
- [ ] Water in the US from the USGS National Hydrography Dataset (public domain, surveyed outlines:
      `hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer`, layers 9 and 12; leave out marshes,
      FType 466). Its service answered some requests with 502 on 2026-12-17, so keep ESA to fall back on.

## UI redesign (apps/tools/geodata/design/)
The new UI is built (Places, the seven place steps, Sources, Storage). What the design shows but
is not built yet is greyed out with "Later" in the UI:
- [ ] Sharp areas as tiles (DECISIONS.md, Maps and content, 2026-12-18). Until done, Areas shows
      today's rings and streamed circle, and the area tools stay disabled with "Later":
      - [ ] Game: detail zoom past 15 (`MAX_DETAIL_ZOOM`, to the source's native max, at most 19);
        tiles finer than z15 drawn on their z15 ancestor's heights with few vertices (`TILE_K`).
      - [ ] Game: a place's bundled tiles read before streaming (the world loader already tries
        local `tiles/imagery/` first, render/worldTerrain.ts).
      - [ ] Builder: bake Bundled areas into the place, each at its level and every coarser level;
        terrain to z15.
      - [ ] `place.json`: one `areas` list (shape, level, bundled or streamed) in place of
        `imagery.rings`, `detailZones`, `detailPolygons` and `detailTiles`; schema bump, every
        place rebuilt.
      - [ ] Bench gate: one place built with rings and with tile areas; `pnpm bench` on Medium and
        on a Quest (draw calls, triangles, GPU memory, frame time). Remove the rings only if the
        tiles are within their cost; else cap levels per preset.
      - [ ] UI: draw areas (Polygon, Circle, Paint tiles, From spots), each Bundled or Streamed
        with its level; detail levels fill in the starting areas (design/README.md).
- [ ] Spots: a `spawns` list in `place.json` (kind, start, heading, pilot, range, default), with
      helpers from runway ends and gates; the game picks one by aircraft. Schema bump.
- [ ] Flying "Inside an area": every view kept inside a drawn area (the game limits only RC today).
- [ ] A game link that opens a place to fly outside the dev preview (`?place=`); the tool's
      "Fly in the game" uses the dev preview (`?preview=<slug>&fly`) for now.
- [ ] Size estimate per tile once sharp areas are world tiles (today it counts the rings).
- [ ] Scenery fixes saved in `place.json`: no buildings here, hide one, trees here / no trees
      here, water fixes (see Water by hand), roads and bridges, objects.
- [ ] Your own photos (drone orthophotos) as a Photos source.
- [ ] Storage: free single unused tiles of sources still in use; Delete everything also deletes
      cached tiles no other place uses.

## Next
- [ ] Places bundled per build (DECISIONS.md, Maps and content): a `bundleIn` list of build
      targets on each place, set in the geodata tool and written to `place.json` and the places
      index; each build's packaging copies only its places and checks its size budget; places
      left out stay downloadable from the remote index.
- [P] Airport imagery fetcher: fit additional aerial imagery around airports into the ground
      pipeline (`pnpm build-place`, cached in `data/cache/build`):
      - [P] Fit the extra imagery into the ground pipeline.
      - [ ] Verify each source's licence and attribution.
      - [ ] Use it for Plymouth and Boston (Maps).
- [ ] **POI detail tiers (Hero / High / Medium / Low) & streaming caps:** classify POIs by target
      fidelity so build time, bundle size, and runtime CDN streaming stay predictable:
      - *Hero*: auto-targets the sharpest native zoom available at the centre, custom/polygon
        high-detail footprint, full high-zoom streaming (`z15`–`z16`), rich features.
      - *High* (current default): auto-scaled imagery rings + `z14`/`z15` streaming detail zone.
      - *Medium / Low*: compact baked base with lower streaming zoom cap (`z13`–`z14`) to control
        bandwidth/storage costs (with optional higher-zoom streaming unlocked for supporter/paid
        tiers later).
      - [ ] Build settings per tier (imagery zoom, footprint, features).
      - [ ] Classify the existing POIs.
- [ ] **Non-rectangular & tile-painted high-detail zones (`z15`–`z16+`):** extend `detailZones`
      beyond circles/squares so authors can draw polygons or paint specific `z15`/`z16` tiles in
      geodata (e.g., Logan Airport + downtown Boston skyline + harbor islands, without wasting tiles
      over open ocean or empty desert), stored as `detailPolygons` / `detailTiles` in `place.json`.
      - [ ] Draw polygons in the geodata UI.
      - [ ] Paint tiles in the geodata UI.
      - [P] Build and stream from them: streaming is in (core `tilesAround`, 2026-12-17); build
        (sharper baked imagery and terrain inside them) left.
- [ ] **High-detail local terrain (1–3 m LiDAR / regional DEMs) for terrain-critical POIs:** allow
      select mountain strips, canyons, islands, and sloped bush airfields to build `terrain.bin`
      (and high-zoom terrain tiles) from USGS 3DEP 1 m LiDAR or regional high-res DEMs instead of
      only AWS Terrarium (~10–30 m), preserving crisp ridge lines and real runway slope.
      - [ ] `terrain.bin` from them for the chosen POIs.
      - [ ] High-zoom terrain tiles from them.
- [ ] **Tree exclusion from buildings & streets (auto + manual):** coarse 10 m ESA WorldCover pixels
      can place trees inside buildings or on roads.
      - [ ] Roads for built places' trees too, from a source that may ship in place bundles (OSM
        is ODbL; see On-demand world tiles in prod).
      - [ ] Manual tree-exclusion polygon overrides per POI in `apps/tools/geodata` for
        flagship airports.
- [ ] **Airport details Phase 3:**
      - [ ] 3D taxiway designation signs (`A`, `N1`) & hold-short bars from `FLWA` `ref` labels.
      - [ ] Ramp/gate spawn selection from `FLWA` `gates[]`.
      - [ ] Cockpit radio/VOR integration using the published `airportMeta.frequencies` and
        `airportMeta.navaids`.
- [ ] Cross-airport tile streaming test: fly 10+ km between nearby POIs (e.g. KGHG ↔ KOWD / KPYM)
      to verify seamless terrain + imagery tile handoff, shared cache hits, and tile eviction.
- [ ] On-demand world tiles in prod (follow-up of the coarse world fallback, in DONE.md):
      - [ ] Replicate the write-through tile cache behind R2/CDN.
      - [ ] Review ODbL compliance, or add a public-domain/CC-BY building source for prod
        bundling.
      - [ ] Host the airport search index.
      - [ ] Sync status could then also compare against the remote prod R2 `index.json`.
- [ ] Landmarks (`pnpm landmarks`, DONE.md):
      - [ ] Run it on the local index (tried on a copy of it, 2026-12-16: both sources work).
- [ ] Production hosting (when prod is set up): Cloudflare R2 bucket behind CDN for built places
      and remote `places/index.json`, wired via `PLACES_BASE_URL` (which points to local geodata
      in dev so we can work end-to-end before prod exists).
      - [ ] Release › Online in prod: upload the build's files and its entry to the R2 index;
        Unpublish removes the entry (players keep cached copies). Today Online sets `online` in the
        place's settings and only geodata's dev index (`/places/index.json`) follows it.
      - [ ] Which environment a release goes to (dev index, staging, prod), shown in Release and
        the Places "Available" column, with the version each one has (prod may lag dev).
      - [ ] Online versions: in dev the index always serves the latest build; in prod "Newer than
        released" must compare against the remote index too.
- [ ] *(later)* Racemap generator: store race courses (gates, checkpoints, start/finish) as a
      separate overlay layer referencing `placeId` rather than baking them into place imagery or
      terrain, so one airport can host many race maps and imagery updates don't break them.

## Decisions & constraints
- **Repository boundary & storage.** Code + `src/defaultSources.ts` seed live in Git; `data/` (or
  `F_LIGHT_DATA`) holds `index.sqlite`, caches, downloaded tiles, and local draft places.
  Flagship bundled places live in `apps/web/public/places/`; online places and OTA updates will
  live on Cloudflare R2 behind a CDN (`PLACES_BASE_URL`).
- **POI contract & `schema` versioning.** `place.json` carries a `schema` integer checked on load
  (`PLACE_SCHEMA` in `packages/core/src/place.ts` and `apps/tools/geodata/src/place/manifest.ts`). Expect
  frequent bumps during active development; once mobile/Steam builds ship, bump `schema` only on
  breaking changes so older clients fail gracefully or ignore incompatible remote entries.
- **ODbL Collective Database separation (OpenFreeMap / OSM).** Global streamed `z14` buildings
  (`FLWB`) and airport aeroways (`FLWA`: taxiways, aprons, helipads, gates) are decoded from
  OpenFreeMap MVT tiles (ODbL 1.0) in their own `tiles/{buildings,aeroways}/14/` world layer with
  in-app `© OpenStreetMap contributors (ODbL 1.0)` attribution, kept strictly separate from
  public-domain / CC BY 4.0 `place.json` manifests (FAA NASR, OurAirports, MassGIS, NAIP, EOX,
  ESA WorldCover, Terrarium). We explicitly skipped X-Plane Scenery Gateway `apt.dat` (GPLv2 +
  restrictive Gateway API terms for competing simulators).
- **Licence and attribution gate.** Non-recommended / non-commercial sources are filtered out by
  default in the geodata UI, but kept in `sources` (viewable via toggle) in case we license them
  later or need them for reference. Every built place records `sources[]` and `release.shippable`;
  non-commercial or unverified sources may be used for local testing but are blocked from bundling
  and publishing.
- **Download size & cache eviction.** Target `<= 15 MB` per built airport (WebP/KTX2 textures +
  gzipped terrain). Client-side cache budget: **300 MB** with LRU eviction for downloaded online
  places (bundled and user-pinned airports are exempt).
- **Ground imagery: a place is world tiles** (changed 2026-12-18, DECISIONS.md, Maps and content):
  sharp areas Bundled or Streamed on the Web Mercator `z/x/y` grid replace the stitched rings, once
  a bench shows them within the rings' cost. Still rejected: expanding rings to 5–10 km (lower
  resolution, bigger bundles, duplicates nearby airports).
- **Multiple vintages and overlapping POIs.** An airport may have a coarser wide surround (e.g.
  NAIP) plus a sharper inner core (e.g. MassGIS 15 cm or custom drone orthophoto). Model POIs as
  layered/composable footprints rather than unrelated download folders.
- **Beyond XYZ/WMS tile services.** Several high-value sources in `sources` are bulk COG/S3/STAC or
  GeoTIFF/JP2 archives (e.g. NAIP COGs, Colorado, LINZ, USGS 3DEP lidar, Sentinel-2). Keep the POI
  repo format agnostic to how tiles were acquired.

## POI imagery administrator
- [ ] Rename a place in the UI.
- [ ] Publish to the R2 bucket (see Production hosting).
- [ ] Support importing custom imagery (e.g. personal drone orthophotos such as El Salvador) into
      the same POI repository format with proper attribution metadata.

## Bugs and checks
- [ ] Tree types by region: ESA WorldCover only says "tree cover", so every place without a local
      source gets the same mix, 35% conifers (`ESA_WORLDCOVER_FOREST` in
      `apps/tools/geodata/src/place/recipes.ts`). Lake Tahoe (KTVL) should be almost all pine and fir:
      - [ ] Find a source of forest type that may ship (e.g. US LANDFIRE or NLCD, Copernicus elsewhere).
      - [ ] Built places' trees from it.
      - [ ] World tree tiles from it.
- [ ] Test remaining European/international WMS/WMTS sources to confirm magic-byte sniffing,
      blank-tile detection, and region bounds behave cleanly.
