# f-light geodata

Real-world data for **f-light simulator**: a unified source catalog (`catalog/imagery_sources.csv`),
a local SQLite index (`data/index.sqlite`) of airports, runways, sources and downloaded assets,
CLI lookup tools, and a local Web UI (Tile Fetcher) to probe coverage, preview imagery, estimate
download sizes, and save rate-limited tile pyramids for POIs.

Code and catalog only in Git: every download, cache, tile job, and `index.sqlite` live in `data/`
(or in `F_LIGHT_DATA`, e.g. another drive) and are never committed.

## Quick start

Requires **Node 24+** (built-in `node:sqlite` + native TypeScript) and **pnpm**.

```sh
pnpm install

# 1. Index FAA airports & runways (current 28-day NASR cycle) + sync catalog into SQLite
pnpm airports

# 2. Launch the Tile Fetcher web UI (auto-reloads on code/catalog edits; or double-click start.bat)
pnpm start
# open http://127.0.0.1:8787

# 3. Search FAA airports/runways and downloaded assets from the CLI
pnpm places GHG                   # by FAA or ICAO id
pnpm places marshfield            # by name or city
pnpm places 42.0975 -70.673 15    # within 15 km of a point (R*Tree spatial index)

# Type-check
pnpm build
```

## Web UI workflow (Tile Fetcher)

1. **Location**: search worldwide airports (OurAirports, enriched with FAA NASR runway & elevation data from `data/index.sqlite`), click a red airport dot (zoom 8+), geocode a place (Enter), type `lat, lon`, or switch the map to *Pick point* and click. External Google/OSM/Bing links are view-only; Google/Bing imagery is never downloaded.
2. **Source**: *Check coverage here* skips out-of-region sources locally, fetches 1 sample tile per in-region source, sniffs image magic bytes, and rejects 404s or blank solid-color tiles. Pick one to overlay a live preview on the map. Badges show automation policy (green ok, amber fair-use/unknown, red blocked).
3. **Area**: choose the selection tile level (z8–z14; z12 tiles are ~7 km wide at 42°N), switch to *Select tiles*, click tiles, Shift+drag to add, Shift+Alt+drag to remove, or use *Radius km around location*.
4. **Levels & size**: choose min and max z (capped at the source's native max) and press *Estimate size* to count tiles per zoom level and sample up to 10 tiles at the top level.
5. **Download**: label it and press *Download*. Progress, cancel, resume, and *Preview on map* live in the Jobs list.

### Safety rails
- Sources whose `automated_download` is `no` or `tool_only` are blocked (explicit override checkbox if you have written permission).
- Per-source concurrency, delay, and tile caps follow the catalog policy (`yes`: 6 parallel up to 250k; fair-use/unknown: 1–2 parallel with delay and 5k–20k caps).
- Jobs auto-abort if errors exceed successes (`failed >= 30 && failed > ok`). Resume skips tiles already on disk and known 404s in `missing.jsonl`.
- Licence, `commercial_redistribution`, and `attribution_text` are copied into every `manifest.json` and `ATTRIBUTION.txt`.

## Directory layout

```text
catalog/
  imagery_sources.csv           Canonical source catalog (imagery, DEM, landcover, airports, buildings, landmarks)
  imagery_sources.schema.sql    SQLite / PostgreSQL DDL + views (usable_imagery, needs_work)
  imagery_sources.schema.txt    Column data dictionary
src/
  paths.ts                      ROOT, DATA (F_LIGHT_DATA), CACHE, TILES_DIR, CATALOG_CSV
  csv.ts                        RFC 4180 CSV parser
  sources.ts                    Catalog loader, region bbox geofencing, automation policy
  db.ts                         SQLite index (sources, airports + R*Tree, runways, runway_ends, landmarks, assets)
  tiles.ts                      Web Mercator tile math, magic-byte sniffing, blank-tile check, probe & estimate
  jobs.ts                       Resumable tile download engine + manifest/index.json/SQLite assets sync
  ourairports.ts                Global OurAirports search + FAA NASR runway enrichment (SQLite fallback if offline)
  server.ts                     Local HTTP server, API routes, SSE live reload, dynamic port fallback
  airports.ts                   CLI: fetch current 28-day FAA NASR cycle into data/index.sqlite
  places.ts                     CLI: query airports, runways, and downloaded assets
public/
  index.html                    Leaflet Tile Fetcher UI
start.bat                       Windows one-click launcher (`node --watch src/server.ts --open`)

data/                           (gitignored; or point F_LIGHT_DATA to another drive)
  index.sqlite                  Unified SQLite database
  cache/                        airports.csv (OurAirports), *_APT_CSV.zip (FAA NASR), .opened
  tiles/                        Downloaded tile jobs (or override with DOWNLOAD_DIR)
    index.json                  All tile jobs (rewritten only when changed)
    README_FOR_CLAUDE_CODE.md   Consumer instructions
    <timestamp>_<label>_<source_id>/
      manifest.json             Source, licence, attribution, bbox, zoom range, stats
      tiles/{z}/{x}/{y}.{ext}   XYZ, EPSG:3857, 256 px, y down (OSM scheme)
      tiles.jsonl               One line per tile on disk
      missing.jsonl             Known 404/204 tiles
      ATTRIBUTION.txt           Required credit text
```

## Approach

- **Index everything, fetch on demand.** The catalog and SQLite index track what exists where; tiles are fetched only for places we build and cached so nothing is fetched twice.
- **Licences first.** Commercial redistribution status and attribution text are tracked in `catalog/imagery_sources.csv` and carried into every download manifest and `ATTRIBUTION.txt`. Share-alike sources (e.g. OSM/Overture ODbL) are flagged `check` on purpose.
- **National/global baseline, state/regional where sharper.** FAA NASR + OurAirports for airports, USGS NAIP / 3DEP / Sentinel-2 for broad coverage, and high-res regional orthos (MassGIS 15 cm, PDOK, SWISSIMAGE, BD ORTHO, GUGiK, etc.) where sharper.
- **Be polite.** Rate-limited, retry with backoff, descriptive User-Agent, region-geofenced probes, and automatic abort on sustained errors.

## Env vars

- `F_LIGHT_DATA`: base directory for `index.sqlite`, `cache/`, and `tiles/` (default: `./data`).
- `PORT`: local web UI port (default: `8787`, automatically increments if in use).
- `DOWNLOAD_DIR`: override directory for tile jobs (default: `<DATA>/tiles`).
- `SOURCES_CSV`: override path to `imagery_sources.csv` (default: `./catalog/imagery_sources.csv`).
