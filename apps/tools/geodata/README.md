# Cadet Flight geodata

Real-world data for **Cadet Flight**: a unified SQLite index (`data/index.sqlite`) of data
sources, FAA airports & runways, landmarks, and downloaded assets, paired with CLI lookup tools
and a local Web UI to make places for the game: pick an airport, choose its photos, set its areas,
build it, check its licences and release it into the app.

Code only in Git: every download, cache, tile job, and `index.sqlite` live in `data/` (or in
`F_LIGHT_DATA`, e.g. another drive) and are never committed.

## Quick start

Requires **Node 24+** (built-in `node:sqlite` + native TypeScript) and **pnpm**.

```sh
pnpm install

# 1. Index FAA airports & runways (current 28-day NASR cycle) and seed sources if empty
pnpm airports

# 2. Launch the web UI (server restarts on code edits, the UI hot-reloads; or double-click start.bat)
pnpm dev
# open http://127.0.0.1:8790
# from a phone on the LAN: http://<this PC>:8790, once paired in the developer dashboard (Devices)
# `pnpm start` remains an alias for the same dev server. Without --dev the server serves the
# built UI from dist/ (`pnpm build:ui`); `pnpm serve` does that.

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
pnpm places build plymouth          # a place by slug or airport code, from place-settings/<slug>.json
pnpm places build KPYM              # a new airport gets a settings file, all on Default
pnpm places build KGHG --offline    # only what is cached in data/cache/build; fails where one piece is not (new 1 m heights, after a change of the ground): then once without it
pnpm world-terrain KGHG            # shared world terrain tiles around it
pnpm world-terrain --check --fix   # finds baked tiles with false peaks or holes, and bakes those again
pnpm scan-buildings logan          # an airport's buildings from a public laser scan: scans/logan.json -> logan.solids.json (in Git)
                                   # a scan that marks no buildings: "unmarked": true (place/unmarkedRoofs.ts); a whole city of one: place/scanCities.ts
pnpm city-tiles KSFO               # the city tiles round a place beforehand, three at once: out of a scan each takes a minute or two
                                   # or round a point: pnpm city-tiles 37.79,-122.4 3
pnpm check-bridges KSFO            # looks under the bridges of the built city tiles round a place (without one: all of them)
pnpm check-bridges ends boston     # where its roads go onto a deck or off it: gaps and steps, worst first
pnpm check-seams kbos              # steps between the chunks of a built place's own ground (without one: all places)

# Optional: upsert/refresh the default source rows into data/index.sqlite
pnpm seed
# a changed credit or licence reaches a built place without baking it again: seed, then only its manifest and
# ATTRIBUTION.txt are written (a new version of the place, the other files as they are)
pnpm places build LSZH --only= --offline

# Type-check
pnpm build
```

## Web UI workflow

The UI is a Vue app in `src/ui` (design: `design/geodata-ui.html` and `design/README.md`). Its words are
in `src/i18n/locales` (English and Spanish); every button and label has a tooltip.

- **Places** (home): every place with its build status (Up to date, Built with old builder, Newer than
  released, Not released, Not built), detail level, where it is available and its size against its
  budget. "Fix all" rebuilds old builds and releases newer ones; rows can be rebuilt or released in batch.
  *New place* searches airports as you type, towns and addresses on Enter (Nominatim), or `lat, lon`.
- **A place** has seven steps over one map with a Layers panel:
  1. *Overview*: the current build, size, availability, licences, race tracks, airport data, files; Rebuild,
     Delete build (archived to `data/places-archive/`) and Delete everything.
  2. *Photos*: coverage is checked automatically; sources that can ship first, sharpest first; the
     selected one is used by the next build. Map, Compare (slider) and Photos-only views.
  3. *Areas* controls RC range, detail, photo coverage and size budget. To try tile coverage,
     choose **Use suggested areas** or draw the first circle, polygon or set of painted tiles.
     **From spots** adds circles at distinct starts and pilot positions. Choose a photo source
     first for bundled areas. Default photos stream. Rebuild to apply the changes.
  4. *Spots*: where each kind of aircraft starts (RC and full-size airplanes and helicopters, drones)
     and its RC pilot stands: Default, placed on the map, or the same as another kind.
  5. *Scenery*: toggle local features, draw water or dry ground, plant or clear trees, or
     remove buildings. Tap corners inside the dashed boundary, undo as needed and save.
     **Hide one** selects a building from the current build. Select a saved edit to locate it.
     Rebuild after adding or deleting edits.
  6. *Build*: the next build's settings (changes marked), Advanced options, live progress and log.
  7. *Release*: the licence checklist and putting the build into the app (`apps/web/public/places/`).
- **Sources**: every source with its region, sharpness and whether it can ship; a drawer edits one and
  tests a tile.
- **Storage**: what `data/` holds, the tile cache by source (with the places using it; unused sources
  can be deleted), and optional raw tile downloads (estimate, download, resume).

A place's settings live in `place-settings/<slug>.json`, in Git (they are authored, like tracks): only
what differs from Default, which is the builder's fresh pick (never an earlier build's). `build-place`
reads them. Default photos bake nothing: the game streams world photos there. Any kind of place builds:
an airport from its code, any other around its point (pilot on the point, start 20 m north).

Tile coverage (`sharpAreas` in place settings) is opt-in during performance testing. The first area
replaces the rings and the automatic streaming circle on rebuild; removing the last restores them.
Suggestions are snapshots of the current spots, runways, tier and kind: adjust them after moving a
start. The builder packs the selected photo levels and uses shared world imagery for other distances.
Overlapping shapes share each z/x/y once; finer tiles replace a coarser one only if they cover it
completely. High suggestions target the ring resolutions at z15, z16 and z18; manual zooms use full
tile resolution.

**Include intermediate zoom levels** (Areas or Build) saves `includeIntermediateZooms: true` for the
place, CLI and batch rebuilds included: every bundled area also gets all coarser photo levels through
z9 (z18 brings z17 to z9) for offline views, at a larger package. Streamed areas and elevation are
unchanged. The count and size estimate use the same unique tiles as the builder.

A trial build takes at most 4,096 bundled photo tiles: over that, a lower zoom, a smaller area or
streaming. World terrain tiles wholly inside `terrain.bin` are left out by the estimate and the
builder ([Marshfield comparison](docs/SHARP_AREAS.md)). Tile-mode CLI builds must include the ground
step; `--world` still builds shared surroundings.

Scenery edits live in `sceneryFixes` in those settings, in metres east and north of the origin.
They apply in order within each layer. Water tests the centres of 5 m cells after automatic cleanup.
Buildings use the rounded footprint centre, including for individual selections. Trees use the
regional upland mix and stay off buildings and drawn water. Edits affect the local build only.
The game consumes the results in `water.json`, `buildings.json` and `trees.bin` via the existing
manifest. The editable outlines stay in Git and survive clean builds.

### An airport's own buildings from a laser scan

`airportScan` in a place's settings names a USGS 3DEP scan (public domain; the names are the folders of
`s3://usgs-lidar-public`, such as `MA_CentralEastern_1_2021`). With it, the build looks at each building of the airport
(footprints marked as its own; not the town's) and gives it the shape and paint it has, instead of a guess from its size:

- `place/roofFit.ts` finds the walls' height, the ridge and the roof's kind (gable, flat, lean-to, arch) from the scan's
  points in the outline, less the ground round it, and splits a building of several roofs into a few boxes. Trees
  over it and masts are left out. A roof the points do not agree on is not believed: that building keeps the guess.
- `place/airportRoofs.ts` reads the roof's paint from the place's photo (the lit half's median, away from the edges, to
  the nearest of core's `ROOF_PAINTS`), and picks walls and doors that go with it, by the building's number: always
  the same. Which side the doors are on is worked out in core (`hangars.ts`): the one that faces paving.

Only the scan's pieces over those buildings are fetched, and kept in the build cache (`lidar/<scan>/`). The result is in
`buildings.json`, so the picture and the collisions share it. It works for any airport with a scan; without the setting a
build is as before.

### Scans

Laser scans say what stands in a city to a few centimetres, so faults of our tiles are found by a command and not by eye:

```sh
pnpm places scan at 38.8819,-77.0112              # one place: ground, tops, what differs, two sections, in words; and a picture
pnpm job run scan-dc --heavy -- pnpm places scan rank washington --lanes 4   # the city's worst faults first, each with its `pnpm shot`
```

- **Which scan:** `src/place/cityScans.ts` has one table by city, used by every tool that reads scans. A place that a newer
  scan of USGS covers gets that one (their public list of outlines, cached); elsewhere in America the newest there is. Where the
  newest saw only a part, the next one says the rest.
- **What counts:** what one sees from 300 m: 6 m across and 3 m high, and less for a bridge's deck. The score is the face one
  would see, more for what looks broken. Trees, cranes, cars and ships don't count. "Maybe changed since" marks what the open
  map or the city's model knows and an older scan does not (or the other way round); it counts a quarter.
- **What is kept:** of each tile the scan as a grid of 1 m (about 10 MB, in the build cache under `scan-seen`) and its faults, which are
  used again until the tile, the scan or the rules change. Lists and pictures go to `data/scans-compared/`.
- **On another computer** (a city keeps four cores busy for 10 to 40 minutes): send it `tiles/{city,buildings,water,piers,terrain}` and the maps'
  `place.json` from the live places folder (600 MB), and `scan-seen` from the build cache where a city was ranked before; then
  `--places THAT_FOLDER` and `F_LIGHT_BUILD_CACHE`.
- **What it cannot see:** anything under trees; what is narrower than 6 m (piers, footbridges, masts); walls, windows and colours; a map's
  own finer ground (it looks at the world tiles); and, where a city's buildings were made from the same scan
  (San Francisco), what the finder of roofs misses in both.
- The Washington scan of 2014 marks overlapping passes with 17 and 18 (elsewhere bridges and noise): `overlaps` in `cityScans.ts`.

### Safety rails
- Sources whose `automated_download` is `no` or `tool_only` are blocked (explicit override checkbox if you have written permission).
- Per-source concurrency, delay, and tile caps follow the policy (`yes`: 6 parallel up to 250k; fair-use/unknown: 1–2 parallel with delay and 5k–20k caps).
- Jobs auto-abort if errors exceed successes (`failed >= 30 && failed > ok`). Resume skips tiles already on disk and known 404s in `missing.jsonl`.
- Licence, `commercial_redistribution`, and attribution text are copied into every `manifest.json` and `ATTRIBUTION.txt`.

## What the server may do itself

`server.ts` has one thread: while it computes, the game, the benches and the panel all wait. So it only reads and answers, and
gives anything longer than about 50 ms to another process:

- Builds are programs of their own (`buildPlace.ts`, `rebuildPlaces.ts`).
- Tiles made when asked for, and releases, drafts, undo and take down, go to a lane (`lanes.ts` starts them, `laneWork.ts` is what runs in
  one): two processes for tiles, one for cities' tiles, one for stores. A tile asked for twice is made once. Lanes start when needed,
  end after 5 minutes without work and with the server; if one stops, its requests get a 500 and the next starts another.
- For new long work, add it to `Work` in `lanes.ts` and to `run` in `laneWork.ts`: its answer goes over IPC (plain data and Buffers), and
  its errors keep their HTTP status (`statusOf.ts`).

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
  dev.ts                        pnpm dev: runs server.ts --dev, restarts it when a server file really changes (not src/ui)
  server.ts                     Local HTTP server, API routes, SSE live reload, dynamic port fallback;
                                serves the UI (Vite middleware with --dev, else dist/)
  lanes.ts, laneWork.ts         The server's long work in processes of their own ("What the server may do itself")
  placesApi.ts                  Places list rows, place detail, build flags from settings, storage report
  place/settings.ts             Per-place settings (place-settings/<slug>.json)
  i18n/                         UI words (locales/en.ts, es.ts)
  ui/                           The Vue UI: pages/ (Places, Place, Releases, Sources, Storage), steps/, parts/
  airports.ts                   CLI: fetch current 28-day FAA NASR cycle into data/index.sqlite
  places.ts                     CLI: query airports, runways, and downloaded assets
  buildPlace.ts                 CLI: build a place (place.json, imagery, terrain, features) + places/index.json
  worldTerrain.ts               CLI: shared world terrain tiles around a place or point
  place/                        The place builder (moved from the simulator's old tools/maps): manifest types,
                                regional defaults (recipes.ts), ground, terrain, features, world tiles; simCore.ts imports the
                                simulator's frame, FLTR encoder and mesh code from ../../../../../packages/core
place-settings/                 Each place's settings (in Git; place/settings.ts)
public/                         Favicons
design/                         The UI design (mockup and notes)
start.bat                       Windows one-click launcher (`node src/dev.ts --open`, as pnpm dev)

data/                           (gitignored; or point F_LIGHT_DATA to another drive)
  index.sqlite                  Unified SQLite database (single runtime source of truth)
  cache/                        airports.csv (OurAirports), *_APT_CSV.zip (FAA NASR), .opened
    build/                      place builder downloads: tiles/<source>/z/y/x, footprints/, landcover/ (or a folder that
                                the computer's copies of the repo share: "One build cache for every copy")
  places/                       built places (or F_LIGHT_PLACES): index.json, <slug>/place.json …, tiles/terrain/
  places-archive/               builds removed by "Delete build" 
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

Open `data/index.sqlite` in DBeaver or `sqlite3`; two built-in views help manage the catalog:
- `usable_imagery`: commercially redistributable, automatable primary/fallback imagery sources.
- `needs_work`: sources still flagged `unknown` / `check` / `partial` / `unverified`.

## Env vars

- `F_LIGHT_DATA`: base directory for `index.sqlite`, `cache/`, and `tiles/` (default: `./data`).
- `PORT`: local web UI port (default: `8790`, automatically increments if in use).
- `DOWNLOAD_DIR`: override directory for tile jobs (default: `<DATA>/tiles`).
- `F_LIGHT_BUILD_CACHE`: place builder cache (default: the computer's shared one, below; else `<DATA>/cache/build`).
- `F_LIGHT_PLACES`: built places (default: `<DATA>/places`).

**`F_LIGHT_DATA` is for `pnpm bench`** (the trees of a copy in `f-light-wt`), set for that command only. Left set for a place build, the
computer's shared build cache is not used and every source is downloaded again, unless `F_LIGHT_BUILD_CACHE` names that cache too.

**Tiles of two versions**, to compare them: bake each from its own commit, with all three set, and neither touches the built places:

```bash
# city tiles within 2 km of Logan; once for each version, with a folder of its own, both at once if you like; the cache is the "buildCache" of ~/.f-light-sim/settings.json
F_LIGHT_PLACES=D:/staging/before/places F_LIGHT_DATA=D:/staging/before F_LIGHT_BUILD_CACHE=D:/dev/flight-simulator/cache/geodata pnpm places city-tiles KBOS 2
```

## A trial beside the live maps

`pnpm places trial NAME start` copies the live places (1.3 GB, under a minute); all else happens in the copy until `swap`:

```bash
pnpm places trial yards start
pnpm places trial yards build kbos kdca --only=ground,terrain   # two at once; fails if one fails; a log for each map
pnpm places trial yards tiles city 14/4686/6267                 # these anew; without addresses: those made by older rules
pnpm places trial yards serve --port=8791                       # then GEODATA_PORT=8791 pnpm shot ...
pnpm places trial yards compare                                 # files and MB changed by kind, steps in the ground
pnpm places trial yards swap                                    # into the live maps; `undo` takes it back
pnpm places trial yards drop
```

- `swap` refuses when a file it would replace was changed in the live maps meanwhile, unless it is the trial's byte for byte (the live
  server makes tiles of older rules anew by itself). What was there goes to `place-backups/NAME-DATE`.
- "Older rules" are known only for tiles with a version in their code (imagery, city, trees; not terrain).
  Tiles built while a rule was still being tuned under one version count as new: name them, so that they are made again.
- In `~/.f-light-sim/settings.json`, `places` names the live folder, so that any copy of the repo can try its code on it, and `placeWork` the
  folder for `trials/` and `place-backups/`. Without them: this copy's own places, and `data/place-work`.

## One build cache for every copy

Copies of the repo on one computer can share the place builder's cache, so that each source tile is
downloaded once. Name its folder in `~/.f-light-sim/settings.json`:

```json
{ "buildCache": "D:/dev/flight-simulator/cache/geodata" }
```

- Without the setting, or while that folder is missing (an unplugged drive; it says so), a copy uses its
  own `data/cache/build`. `F_LIGHT_BUILD_CACHE` and `F_LIGHT_DATA` come before the setting.
- `planets` in the same file names the folder with OpenFreeMap's weekly files (`VERSION/tiles.pmtiles`, 90 GB each): the map data of every place comes
  from the newest whole one, or without it from the one on their site, a part at a time. `F_LIGHT_PLANETS` comes before it; the default is `data/openfreemap`.
  Map tiles already in the build cache stay as they are. `node apps/tools/geodata/src/planetFile.ts LAT LON` tries it, with `--compare` against their tile server.
- Only the build cache is shared. Built places, their tiles and the database stay each copy's own.
- Several copies read and write it at once, so write to it with `keepFile` (`src/keepFile.ts`) only: a file
  is there whole or not at all.
- The copies may be on different commits, so a file's name must say all that its content depends on: the
  place's centre, not only its name, and for what we make ourselves (such as `scanned/`) a version,
  raised when the rule that makes it changes.
- No copy deletes from it: another's places may need what this one's don't.
