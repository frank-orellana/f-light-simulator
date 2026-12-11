# f-light geodata

Real-world data for the f-light simulator: an index of what exists (airports, imagery,
buildings, land cover, elevation, landmarks), where, and under which licence, plus tools to
fetch and process it for the game. Code only: every download, cache and the index itself
live in `data/` (or in `F_LIGHT_DATA`, e.g. another drive) and are never committed.

## Use

Node 24+ (built-in SQLite) and pnpm.

```sh
pnpm install
pnpm airports                     # index every FAA landing facility (current 28-day cycle)
pnpm places GHG                   # by FAA or ICAO id
pnpm places marshfield            # by name or city
pnpm places 42.0975 -70.673 15    # within 15 km of a point
```

## Approach

- **Index everything, fetch on demand.** Raw imagery is terabytes per state; one airport
  at game detail is about 2 MB. The index says what is available where; tiles are fetched
  only for places we build, and cached so nothing is fetched twice.
- **Licences first.** Only public domain or CC0 data goes into game files. OpenStreetMap
  (ODbL, share-alike) and Microsoft's building footprints (ODbL) are left out on purpose.
  Each source's required credit is in the index and must reach the game's credits.
- **National first, state where better.** FAA for airports, USGS NAIP imagery and 3DEP
  elevation everywhere in the US; state imagery and footprints (MassGIS ...) where they are
  sharper.
- **Be polite.** One request at a time, a short pause between, retries with back-off, a
  plain user agent; no bulk scraping of tile caches meant for viewing.

## Index (data/index.sqlite)

| Table | Holds |
|---|---|
| `sources` | every source: kind, coverage, licence, credit, endpoint, resolution |
| `airports` (+ `airports_area` R*Tree) | FAA facilities: id, ICAO, type, position, elevation, pattern altitude |
| `runways`, `runway_ends` | sizes, surfaces; ends with true heading, position, elevation, displaced threshold |
| `landmarks` | places worth flying to (to fill: Wikidata, GNIS) |
| `assets` | what was fetched or built for a place, where on disk, status |

## Sources

See `src/sources.ts`. In use or verified:

| Source | Kind | Licence |
|---|---|---|
| FAA NASR (28-day) | airports, runways | public domain |
| MassGIS 2025 imagery (15 cm) | imagery, MA | public domain, credit asked |
| MassGIS building structures | footprints, MA | public domain, credit asked |
| NOAA C-CAP 2016 high-res land cover (1 m) | trees, water, paving, MA | public domain |
| USGS NAIP (0.3–0.6 m) | imagery, US | public domain |
| USGS 3DEP (1 m where lidar, else 10 m) | elevation, US | public domain |
| USGS NLCD (30 m) | land cover, US | public domain |
| Wikidata | landmarks, world | CC0 |
| USGS GNIS | place names, US | public domain |

## Next

1. Imagery coverage per airport: which source covers it, at what resolution.
2. Landmarks: Wikidata query for US peaks, canyons, bridges, towers, dams, parks, with
   heights and lengths; GNIS for the rest.
3. Build a place: ground imagery, elevation, footprints and trees for an airport or a
   landmark, in the game's format (now done by the game's `tools/maps`, to move here).
4. A CDN for built places, so the game downloads them as needed.
