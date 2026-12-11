# To do

Features still to build, roughly in order within each section. Ideas marked *(maybe)* may never be
built, but are listed so today's design doesn't rule them out.

## Next
- [ ] Coordinate with `f-light-simulator` (`../f-light-simulator`) on the best way to work together:
      align with its existing ground pipeline (`pnpm --filter @f-light/tools ground`, cached in
      `tools/.cache`), its world-tile / POI package plan (`docs/TERRAIN.md` "Plan: fly anywhere"),
      and the Plymouth (PYM) and Boston (BOS) maps listed in `f-light-simulator/docs/TODO.md`.
- [ ] Imagery coverage per airport: index which sources in `data/index.sqlite` cover each airport
      and at what resolution.
- [ ] Landmarks: populate the `landmarks` table via Wikidata SPARQL (US/world peaks, canyons,
      bridges, towers, dams, parks, with heights and lengths) and USGS GNIS for US place names.
- [ ] Build a place: generate ground imagery, elevation, footprints, and trees for an airport or
      landmark in the game's format (currently in `f-light-simulator/tools/maps`, to converge here).
- [ ] A CDN / R2 bucket for built places, so the game downloads POIs on demand.

## Decide early
Cheap to allow for now, expensive to retrofit. Check these before building nearby code.
- **Repository boundary & storage.** Code + `src/defaultSources.ts` seed live in Git; `data/` (or
  `F_LIGHT_DATA`) holds `index.sqlite`, caches, and downloaded tiles locally. Decide long-term
  binary storage (local drive, Cloudflare R2 behind CDN, or baked PMTiles/MBTiles/GeoTIFFs) for
  publishing to `f-light-simulator`.
- **POI contract with `f-light-simulator`.** Agree on a stable manifest/index schema (POI id,
  airport ICAO, bbox, zoom levels, source & vintage, licence, commercial-redistribution flag,
  attribution text, tile scheme / file paths) before baking many airports.
- **Licence and attribution gate.** Make commercial-redistribution status and required attribution
  text first-class metadata on every POI so `f-light-simulator` can automatically bundle
  `ATTRIBUTION` credits and block non-commercial / unverified / ODbL sources from release builds.
- **Multiple vintages and overlapping POIs.** An airport may have a coarser wide surround (e.g.
  NAIP) plus a sharper inner core (e.g. MassGIS 15 cm or custom drone orthophoto). Model POIs as
  layered/composable footprints rather than unrelated download folders.
- **Beyond XYZ/WMS tile services.** Several high-value sources in `sources` are bulk COG/S3/STAC or
  GeoTIFF/JP2 archives (e.g. NAIP COGs, Colorado, LINZ, USGS 3DEP lidar, Sentinel-2). Keep the POI
  repo format agnostic to how tiles were acquired.

## POI imagery administrator
- [ ] Manage POIs as first-class records (create, rename, inspect footprint on map, update,
      archive/delete) instead of raw timestamped download jobs.
- [ ] Edit and validate `sources` in `data/index.sqlite` from the admin UI (add sources, test
      endpoints, configure custom bounding boxes, record verification date and licence notes).
- [ ] Visual coverage map: show all existing POIs and their downloaded zoom levels/bboxes on the
      map so it's easy to see what airports already have imagery and at what resolution.
- [ ] One-click sync / publish to `f-light-simulator` (or trigger `@f-light/tools ground` / export
      a POI package directly into the simulator's expected path or R2 bucket).
- [ ] Support importing custom imagery (e.g. personal drone orthophotos such as El Salvador) into
      the same POI repository format with proper attribution metadata.
- [ ] Optional per-source `sample_bbox` overrides in `sources` for sub-regional or local sources
      beyond the built-in ISO region table.

## Bugs and checks
- [ ] Test remaining European/international WMS/WMTS sources to confirm magic-byte sniffing,
      blank-tile detection, and region bounds behave cleanly.
- [ ] *(maybe)* Split `public/index.html` JS/CSS into separate static files if the admin UI grows
      much further.

## Done
- [x] Made `data/index.sqlite` (`sources` table + `usable_imagery`/`needs_work` views) the single
      runtime source of truth, removed duplicate `catalog/imagery_sources*` CSV/schema files,
      verified licences for FAA NASR, MassGIS 2023/2025, Colorado, AWS Terrain Tiles, Poland GUGiK,
      NRW DOP, Ontario OGL, and NSW Spatial Services, verified MassGIS 2025 live up to z20, and
      renamed `data/tiles/README_FOR_CLAUDE_CODE.md` to `data/tiles/README.md`.
- [x] Merged `data/tile-fetcher` and `f-light-geodata` into one TypeScript project: unified
      `data/index.sqlite` syncing tile download jobs into `assets`, OurAirports global search
      enriched with FAA NASR runways in the Web UI, and no-op `index.json` diff avoidance.
- [x] FAA NASR 28-day cycle indexer (`pnpm airports`) and R*Tree CLI search (`pnpm places`).
- [x] Zero-extra-dependency local Node server + Leaflet UI for airport search, source coverage
      probing, tile-grid footprint selection, size estimation, and resumable tile downloads with
      `manifest.json`, `tiles.jsonl`, `missing.jsonl`, and `ATTRIBUTION.txt`.
- [x] Dynamic port fallback when `8787` is already in use, plus `start.bat` (`--open`) opening the
      actual bound port.
- [x] Image magic-byte sniffing (`sniffImageType`) so sources returning `application/octet-stream`
      (like MassGIS ArcGIS tiles) preview, probe, estimate, and download properly.
- [x] Blank solid-color JPEG detection (`isBlankTile` via scan-data entropy) so out-of-coverage
      WMS white tiles aren't misreported as imagery.
- [x] Region bounding-box geofencing across probes, tile previews (with Leaflet `bounds`),
      estimates, and downloads, plus optional `sample_bbox` override support.
- [x] Hover tooltips across controls, labels, policy/coverage badges, and job stats.
- [x] Automatic live reload (`node --watch` + `/api/live` SSE) for `src/server.ts`,
      `public/index.html`, and `data/index.sqlite` without opening duplicate browser tabs.
