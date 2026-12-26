# History: apps/tools/geodata/docs/POI_MANIFEST.md

Moved out of apps/tools/geodata/docs/POI_MANIFEST.md on 2026-12-26. Not default reading.

## Lifecycle, Delivery & Cache

- **Authoring → Testing → Publishing:**
  1. **Draft:** Built locally into `apps/tools/geodata/data/places/<slug>/`. Served to `apps/web` in dev
     via Vite proxy (`/places-dev/*`), so airports can be flown and inspected immediately without
     copying files or touching production.
  2. **Bundled:** Flagship airports synced into `apps/web/public/places/` so they work offline on
     web, Capacitor, and desktop/Steam. Each build keeps only the places whose `bundleIn` names it
     (`pnpm places:bundle --target <t> --dist <build>`, run by `pnpm android` and the desktop builds).
  3. **Online (future prod):** Uploaded to Cloudflare R2 behind a CDN (`PLACES_BASE_URL`), with a
     remote `places/index.json`. Until prod exists, `PLACES_BASE_URL` points to local geodata in dev.
- **Catalog merge & OTA updates:** `apps/web` merges its bundled `places/index.json` with the remote
  `places/index.json`. When `remote.version > bundled.version` (and `remote.schema` is supported),
  the remote version overrides the bundled one and is cached locally.
- **Licence gate:** Geodata filters out non-recommended / non-commercial sources by default (with a
  toggle to reveal them for reference or future licensing). Places with `release.shippable === false`
  may be flown locally in dev but are blocked from bundling or publishing.
- **Size & cache budget:** Target `<= 15 MB` per built airport; client cache budget is **300 MB**
  with LRU eviction (bundled and pinned airports exempt).
- **Sharp area trial** (2026-12-19). The authoring list lives in place settings. Schema 5
  keeps the existing geometry arrays and `files[]` inventory. Each bundled area includes
  `tiles/imagery/z/x/y.jpg` through its level and `tiles/terrain/z/x/y.bin` through z15,
  starting at z9. Overlap shares files. Streamed areas add geometry only. The game looks up
  package files before shared world tiles. The trial omits photo rings in tile builds.
- **Two-tier ground & vegetation (POI core + world tiles):** `place.json` keeps compact close-in
  imagery rings (`pilot` 300 m, `near` 1,000 m; `far` 2,500 m until world imagery tiles replace it)
  for 15–30 cm/px offline runway/RC detail in one draw call, plus close-in `trees.bin` /
  `buildings.json`. Everything beyond streams on the shared Web Mercator `z/x/y` tile grid
  (`tiles/terrain/`, `tiles/imagery/`, and future per-tile vegetation) so nearby POIs share tiles
  and flights are never bounded by a green void.
- **Runways & race maps:** Runways are rendered procedurally in `apps/web` from `airport.runways[]`
  over the flattened terrain (not baked into aerial imagery). Future race courses (gates,
  checkpoints) are stored as separate overlays referencing `placeId`.
