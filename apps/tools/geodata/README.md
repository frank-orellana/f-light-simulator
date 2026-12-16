# f-light geodata

Real-world data for **f-light simulator**: a unified SQLite index (`data/index.sqlite`) of data
sources, FAA airports & runways, landmarks, and downloaded assets, paired with CLI lookup tools
and a local Web UI (Tile Fetcher) to probe coverage, preview imagery, estimate download sizes, and
save rate-limited tile pyramids for POIs.

Code only in Git: every download, cache, tile job, and `index.sqlite` live in `data/` (or in
`F_LIGHT_DATA`, e.g. another drive) and are never committed.

## Quick start

Requires **Node 24+** (built-in `node:sqlite` + native TypeScript) and **pnpm**.

```sh
pnpm install

# 1. Index FAA airports & runways (current 28-day NASR cycle) and seed sources if empty
pnpm airports

# 2. Launch the Tile Fetcher web UI (auto-reloads on code/UI/SQLite edits; or double-click start.bat)
pnpm dev
# open http://127.0.0.1:8790
# `pnpm start` remains an alias for the same dev server.

# 3. Search FAA airports/runways and downloaded assets from the CLI
pnpm places GHG                   # by FAA or ICAO id
pnpm places marshfield            # by name or city
pnpm places 42.0975 -70.673 15    # within 15 km of a point (R*Tree spatial index)
pnpm imagery-coverage KGHG        # which regional imagery sources cover each airport (table airport_imagery)

# Landmarks for place.json (table landmarks): Wikidata (CC0) and USGS GNIS place names (public domain)
pnpm landmarks wikidata                          # peaks, canyons, bridges, towers, dams, parks, lighthouses in the US
pnpm landmarks wikidata --bbox -71.5,41.5,-69.8,42.6 --kinds mountain,lighthouse
pnpm landmarks gnis MA RI                        # GNIS Domestic Names by state (or a downloaded .txt/.zip)

# 4. Build a place for f-light-simulator (docs/POI_MANIFEST.md) into data/places/<slug>/
pnpm build-place KPYM              # airport from the index + its recipe (src/place/recipes.ts)
pnpm build-place KGHG --offline    # only what is cached in data/cache/build
pnpm world-terrain KGHG            # shared world terrain tiles around it

# Optional: upsert/refresh the default source rows into data/index.sqlite
pnpm seed

# Type-check
pnpm build
```

## Web UI workflow (Tile Fetcher)

1. **Location**: search worldwide airports (OurAirports, enriched with FAA NASR runway & elevation data from `data/index.sqlite`), click a red airport dot (zoom 8+), geocode a place (Enter), type `lat, lon`, or switch the map to *Pick point* and click. External Google/OSM/Bing links are view-only; Google/Bing imagery is never downloaded.
2. **Source**: loaded directly from the `sources` table in `data/index.sqlite` (edits in SQLite/DBeaver reload automatically). *Check coverage here* skips out-of-region sources locally, fetches 1 sample tile per in-region source, sniffs image magic bytes, and rejects 404s or blank solid-color tiles. Pick one to overlay a live preview on the map. Badges show automation policy (green ok, amber fair-use/unknown, red blocked).
3. **Area**: choose the selection tile level (z8–z14; z12 tiles are ~7 km wide at 42°N), switch to *Select tiles*, click tiles, Shift+drag to add, Shift+Alt+drag to remove, or use *Radius km around location*.
4. **Levels & size**: choose min and max z (capped at the source's native max) and press *Estimate size* to count tiles per zoom level and sample up to 10 tiles at the top level.
5. **Download**: label it and press *Download*. Progress, cancel, resume, and *Preview on map* live in the Jobs list.

### Safety rails
- Sources whose `automated_download` is `no` or `tool_only` are blocked (explicit override checkbox if you have written permission).
- Per-source concurrency, delay, and tile caps follow the policy (`yes`: 6 parallel up to 250k; fair-use/unknown: 1–2 parallel with delay and 5k–20k caps).
- Jobs auto-abort if errors exceed successes (`failed >= 30 && failed > ok`). Resume skips tiles already on disk and known 404s in `missing.jsonl`.
- Licence, `commercial_redistribution`, and attribution text are copied into every `manifest.json` and `ATTRIBUTION.txt`.

## Directory layout

```text
src/
  paths.ts                      ROOT, DATA (F_LIGHT_DATA), INDEX_DB, CACHE, TILES_DIR
  csv.ts                        RFC 4180 CSV parser (used for FAA NASR & OurAirports)
  defaultSources.ts             Built-in seed list of 54 verified sources (used to bootstrap an empty DB or via `pnpm seed`)
  sources.ts                    SQLite source loader, region bbox geofencing, automation policy
  imageryCoverage.ts, coverage.ts   airport_imagery: regional imagery sources per airport (pnpm imagery-coverage)
  landmarks.ts, landmarks/      pnpm landmarks: Wikidata SPARQL and USGS GNIS into the landmarks table
  db.ts                         SQLite schema & helpers (sources, usable_imagery/needs_work views, airports + R*Tree, runways, runway_ends, landmarks, assets)
  seed.ts                       CLI: upsert DEFAULT_SOURCES into data/index.sqlite
  tiles.ts                      Web Mercator tile math, magic-byte sniffing, blank-tile check, probe & estimate
  jobs.ts                       Resumable tile download engine + manifest/index.json/SQLite assets sync
  ourairports.ts                Global OurAirports search + FAA NASR runway enrichment (SQLite fallback if offline)
  server.ts                     Local HTTP server, API routes, SSE live reload, dynamic port fallback
  airports.ts                   CLI: fetch current 28-day FAA NASR cycle into data/index.sqlite
  places.ts                     CLI: query airports, runways, and downloaded assets
  buildPlace.ts                 CLI: build a place (place.json, imagery, terrain, features) + places/index.json
  worldTerrain.ts               CLI: shared world terrain tiles around a place or point
  place/                        The place builder (moved from the simulator's old tools/maps): manifest types,
                                recipes, ground, terrain, features, world tiles; simCore.ts imports the
                                simulator's frame, FLTR encoder and mesh code from ../../../../../packages/core
public/
  index.html                    Leaflet Tile Fetcher UI
start.bat                       Windows one-click launcher (`node --watch src/server.ts --open`)

data/                           (gitignored; or point F_LIGHT_DATA to another drive)
  index.sqlite                  Unified SQLite database (single runtime source of truth)
  cache/                        airports.csv (OurAirports), *_APT_CSV.zip (FAA NASR), .opened
    build/                      place builder downloads: tiles/<source>/z/y/x, footprints/, landcover/
  places/                       built places (or F_LIGHT_PLACES): index.json, <slug>/place.json …, tiles/terrain/
  tiles/                        Downloaded tile jobs (or override with DOWNLOAD_DIR)
    index.json                  All tile jobs (rewritten only when changed)
    README.md                   Consumer instructions
    <timestamp>_<label>_<source_id>/
      manifest.json             Source, licence, attribution, bbox, zoom range, stats
      tiles/{z}/{x}/{y}.{ext}   XYZ, EPSG:3857, 256 px, y down (OSM scheme)
      tiles.jsonl               One line per tile on disk
      missing.jsonl             Known 404/204 tiles
      ATTRIBUTION.txt           Required credit text
```

## SQLite views

Open `data/index.sqlite` in DBeaver or `sqlite3` — two built-in views help manage the catalog:
- `usable_imagery`: commercially redistributable, automatable primary/fallback imagery sources.
- `needs_work`: sources still flagged `unknown` / `check` / `partial` / `unverified`.

## Env vars

- `F_LIGHT_DATA`: base directory for `index.sqlite`, `cache/`, and `tiles/` (default: `./data`).
- `PORT`: local web UI port (default: `8790`, automatically increments if in use).
- `DOWNLOAD_DIR`: override directory for tile jobs (default: `<DATA>/tiles`).
- `F_LIGHT_BUILD_CACHE`: place builder cache (default: `<DATA>/cache/build`).
- `F_LIGHT_PLACES`: built places (default: `<DATA>/places`).
