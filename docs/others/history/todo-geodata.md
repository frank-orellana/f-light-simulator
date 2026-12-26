# History: docs/todo/geodata.md

Moved out of docs/todo/geodata.md on 2026-12-26: the whole file as it stood before it was compacted (main ca116ab3). Not default reading.

## To do: Geodata

Part of the to-do list: legend and the other areas in [TODO.md](../../TODO.md). Decisions to keep to: [DECISIONS.md](../../DECISIONS.md), section Maps and content. Finished items go to [DONE.md](../DONE.md).

## Frank's list of 2026-12-17
- All done (moved to done/2026-12.md).

## UI redesign (apps/tools/geodata/design/)
The new UI is built (Places, the seven place steps, Sources, Storage). What the design shows but
is not built yet is greyed out with "Later" in the UI:
- [P] Sharp areas as tiles (DECISIONS.md, Maps and content). Opt in by drawing or generating
      areas. Keep rings as the default until the following work is complete.
      - [ ] Performance gate. [Marshfield measurements and test setup](../../../apps/tools/geodata/docs/SHARP_AREAS.md).
        The trial reused local heights and reduced the package from 9.50 to 7.85 MB (rings 4.10 MB).
        Selected zooms now use 6.14 MB at full detail or 4.96 MB at the High starter targets.
        Repeat the phone runs below with the new selection and cache behaviour.
        Matched runs on Medium and BV4900 Pro Low in both orders saved 37.3 MB in textures.
        Profile the phone's flight p95 increase (22–22.8 → 27 ms) and check the cost of the
        eight edge terrain tiles on Quest before replacing rings. Keep the existing baseline.
      - [ ] After the gate replace schema 4 geometry arrays and rings with a single `areas` list,
        migrate every reader and writer and rebuild all places.
      - [ ] Make starter shapes live Auto rules with per-area reset, including airport aprons
        and taxiways when licensed. Current suggestions use runway buffers and are snapshots.
      - [ ] Share bundled tiles between overlapping places and show savings by area.
- [ ] Spots: several per kind for the player to choose from (named, one the default); one spot per
      kind of aircraft today (place.json `spots`). Slots from a race track's gates are in core
      (`race/startSpots.ts`); the track builder could offer them as a button. Named spots change
      the `spots` format, so they need the geodata map page and the game's start too.
- [ ] Scenery editing for roads, bridges and objects: in the map editor of the track builder, into
      the same objects file, not a second editor here (Frank, 2026-12-21; RACING.md, Map editor).
- [ ] Your own photos (drone orthophotos) as a Photos source.
- [ ] Storage: free single unused tiles of sources still in use; Delete everything also deletes
      cached tiles no other place uses.

## Next
- [ ] Places bundled per build, what is left (the rest, the picker in Release too, in
      done/2026-12.md): packaging for the iOS, Steam and Quest builds once they have scripts, and
      the budgets in core `placeBundles.ts` checked against each store (todo/platforms.md, Shared
      release checks).
      - [ ] Settle the place size budgets. Measured on the PC (2026-12-23), the places in
            `apps/web/public/places` as rebuilt that day with trees at 2.5 km; MB as
            `pnpm places:bundle` counts them (MiB), gzip as a download sees them:
            | Place | MB | gzip MB | trees.bin KB |
            | --- | --- | --- | --- |
            | KBOS | 8.4 | 5.6 | 92 |
            | KTVL | 7.8 | 6.3 | 1,721 |
            | KOWD | 5.1 | 3.9 | 777 |
            | Marshfield | 4.5 | 3.2 | 644 |
            | MSLP | 4.0 | 2.2 | 699 |
            Every build bundles all five today: web, Android and Windows each carry 29.7 MB (21.1 MB
            gzipped) of their 50, 150 and 500 MB budgets. No place passes 10 MB.
            Suggested (Frank agreed to the idea, 2026-12-23; not in code yet): keep 15 MB a place for
            every place a web, Android, iOS or Quest build bundles; a place only Windows or Steam
            bundles may set its `budget_mb` up to 40, for sharper imagery; keep the build totals.
      - [ ] A race package with only its race area: the ground, imagery, buildings and objects
            within the track's race radius of its course (RACING.md, "The race area").
- [P] Airport imagery fetcher: fit additional aerial imagery around airports into the ground
      pipeline (`pnpm build-place`, cached in `data/cache/build`):
      - [P] Fit the extra imagery into the ground pipeline.
      - [ ] Verify each source's licence and attribution.
      - [ ] Use it for Plymouth and Boston (Maps).
- [ ] **POI detail tiers (Hero / High / Medium / Low) & streaming caps:** classify POIs by target
      fidelity so build time, bundle size, and runtime CDN streaming stay predictable:
      - *Hero*: auto-targets the sharpest native zoom available at the centre, custom/polygon
        high-detail footprint, high-zoom streaming (up to `z19`), rich features.
      - *High* (current default): up to `z18` in trial tile mode, otherwise auto-scaled rings and a streamed circle.
      - *Medium / Low*: compact baked base with lower streaming zoom cap (`z13`–`z14`) to control
        bandwidth/storage costs (with optional higher-zoom streaming unlocked for supporter/paid
        tiers later).
      - [ ] Build settings per tier (imagery zoom, footprint, features).
      - [ ] Classify the existing POIs.
- [ ] **High-detail local terrain (1–3 m LiDAR / regional DEMs) for terrain-critical POIs:** allow
      select mountain strips, canyons, islands, and sloped bush airfields to build `terrain.bin`
      (and high-zoom terrain tiles) from USGS 3DEP 1 m LiDAR or regional high-res DEMs instead of
      only AWS Terrarium (~10–30 m), preserving crisp ridge lines and real runway slope.
      - [ ] `terrain.bin` from them for the chosen POIs.
      - [ ] High-zoom terrain tiles from them.
- [ ] Streets past a map's own terrain (7 km each way), and on maps without one: `render/streets.ts` draws the
      world's street tiles on the map's own ground only. The streamed ground's meshes change as it sharpens, so
      streets on it must be laid again each time.
- [ ] **Airport details Phase 3:**
      - [ ] Ramp/gate spawn selection from `FLWA` `gates[]`.
      - [ ] Cockpit radio/VOR integration using the published `airportMeta.frequencies` and
        `airportMeta.navaids`.
- [ ] Cross-airport tile streaming test: fly 10+ km between nearby POIs (e.g. KGHG ↔ KOWD / KPYM)
      to verify seamless terrain + imagery tile handoff, shared cache hits, and tile eviction.
- [ ] On-demand world tiles in prod (follow-up of the coarse world fallback, in DONE.md):
      - [ ] Replicate the write-through tile cache behind R2/CDN.
      - [ ] OpenStreetMap layers for players (buildings, taxiways, trees cleared by them): Frank chose to
        use them, 2026-12-24. The credit, the notice and the reuse terms are in (CONTENT_RELEASES.md, Maps
        for players). Read: ODbL 4.2-4.8, OSMF's attribution guideline, openfreemap.org; not legal advice.
        - [ ] Frank: a lawyer looks at it with the LLC's terms of use. Those and store protection (Steam)
          must not restrict these tiles (ODbL 4.7).
      - [ ] Sync status could then also compare against the remote prod R2 `index.json`.
- [ ] Landmarks (`pnpm landmarks`, DONE.md):
      - [ ] Run it on the local index (tried on a copy of it, 2026-12-16: both sources work).
- [ ] Production hosting (release, undo and versioned folders work on a practice store since 2026-12-24;
      docs/CONTENT_RELEASES.md, Maps for players; the test store on R2 is connected, the public one is next): Cloudflare R2 bucket behind CDN for built places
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
  ESA WorldCover, Terrarium). Two files inside a built place are under ODbL as well since 2026-12-24 (Frank):
  `streets.bin`, and `trees.bin`, whose trees keep off those streets; its ATTRIBUTION.txt says so. We explicitly skipped X-Plane Scenery Gateway `apt.dat` (GPLv2 +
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
- [ ] Publish to the R2 bucket (see Production hosting).
- [ ] Support importing custom imagery (e.g. personal drone orthophotos such as El Salvador) into
      the same POI repository format with proper attribution metadata.

## Bugs and checks
- [ ] Test remaining European/international WMS/WMTS sources to confirm magic-byte sniffing,
      blank-tile detection, and region bounds behave cleanly.

## More realistic buildings for the top places (Frank asked, 2026-12-24)
- Boston is done: the city's own model, streamed as its own layer (`tiles/city`, `src/place/bostonModels.ts`, core
      `cityModels.ts`). Another city needs its bounds in `CITIES`, a reader
      (`CityReader`) and a line in `place/cities.ts`; Washington is the second (2026-12-25).
- Logan is measured: `scans/logan.json` says what is where, `pnpm scan-buildings logan` makes the buildings of it from the
      USGS laser scan (`src/scanBuildings.ts`, `place/scannedRoofs.ts`). The plan's `added` holds what was built after the scan. Another airport under a scan needs only its own file
      there: `scans/national.json` is Reagan National's. Chicago could be tried the same way.
- Boston's bridges that nobody surveyed are put at the height of the USGS laser scan's decks
      (`pnpm --filter geodata scan-bridge-heights`, `place/bridgeHeights.ts`). Left as the model has them: the Zakim with its
      stacked approaches, the Western Avenue and Anderson bridges (within 2 m), and the Charlestown Bridge.
- [ ] Boston: the Charlestown Bridge is the old one; the new one (North Washington Street) is in no model or scan yet.
- [ ] Boston: garden walls (left out, with its docks: 40% of the triangles; docks come from the map since).
- [ ] Boston: compare walls with photos (Frank offered his own) and correct the best-known buildings by hand
      (`KNOWN` in `bostonModels.ts`; so far the Custom House, which the records have as "Brick/Stone").
- [ ] The other main airports with their cities, in the order of [AIRPORTS.md](../../AIRPORTS.md) (25, by data, surroundings and
      importance; asked by Frank 2026-12-25). Washington National (KDCA) and San Francisco (KSFO) are built, not published; Zurich (LSZH) is begun.
- [ ] Washington: what its entry in AIRPORTS.md calls open (the river's two shades, a sharper airport photo, Terminal 2's vaults).
- [ ] San Francisco: the Golden Gate and Bay Bridge and the elevated roads, and what else its entry in AIRPORTS.md calls open.
      Some of downtown's towers are plain boxes from the open map, where the scan finds no roof (seen 2026-12-26, `pnpm shot --map ksfo
      --eye=-1500,350,18300 --look=-2150,60,19600`): find out why, the tallest first.
- [ ] Next out of unmarked scans, a line each: Seattle, Honolulu, Las Vegas, Los Angeles (AIRPORTS.md, "Out of an unmarked scan").
- [ ] New York: the city's 3-D Building Model (CityGML, 2014, some 100 landmarks with real roofs). The city's law lets it be
      used with credit ([AIRPORTS.md](../../AIRPORTS.md), 7); write to Gis-support@oti.nyc.gov before a release.
- [ ] Chicago: no open 3D model found. Outlines, with roofs from the public lidar (Cook County 2022, 20 points a m²) by
      `3DBAG/roofer` (GPL, used as a tool only; not tried).
- Not for us: Google's photorealistic 3D tiles (no offline use, no storing; $6 per 1,000 sessions after 1,000 free a
      month) and X-Plane's airports (their artwork may not be shared outside it).
