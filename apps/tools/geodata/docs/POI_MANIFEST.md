# POI manifest (place.json)

The contract between geodata, which builds places, and f-light-simulator, which flies them.
Types: `src/place/manifest.ts` here (the builder's side; its schema versions, build targets, tiers and
spots come from core), and the game's in `packages/core/src/place.ts` (`fieldMapFromManifest(place,
basePath, data)` turns a manifest into a `FieldMap`).

```text
places/                      data/places, or F_LIGHT_PLACES; or --out=dir
  index.json                 every built place
  <slug>/
    place.json               this manifest
    far.jpg near.jpg …       imagery rings
    terrain.bin              FLTR terrain (the simulator's core terrain.ts)
    mountains.bin mountains.jpg   FLMT (core farMountains.ts): the mountains in sight beyond the drawn ground, and their photo; only where there are any
    skyline.bin              gzip over a pack of FLCM tiles (core cityModels.ts, tilePacks.ts): the tall buildings of a city near by; only where there are any
    trees.bin                FLTE trees (the simulator's core treeFile.ts): species, 125 m tiles
    buildings.json           BuildingRow[] (core buildings.ts): a row a box, a few for a building that is not a rectangle; its paints and roof's kind where known (airportScan)
    water.json               WaterGrid
    streets.bin              FLST streets (core streetFile.ts), from OpenStreetMap: ODbL, as trees.bin is now
    ATTRIBUTION.txt          credits that must ship with the files
  tiles/terrain/z/x/y.bin    shared world terrain tiles (--world, or pnpm world-terrain)
  tiles/imagery/z/x/y.jpg    shared world imagery tiles (--world, or pnpm world-imagery)
  tiles/trees/14/x/y.bin     shared z14 world tree tiles (FLWT v1; --world, or pnpm world-trees)
```

Build: `pnpm places build <ICAO> [--offline] [--only=ground,terrain,features,mountains,skyline] [--world[=km]]
[--flying-area=x,z,half|auto] [--out=dir]`.
The airport comes from `data/index.sqlite` (FAA NASR) by ICAO; the rest from its recipe in
`src/place/recipes.ts`. Downloads are cached in `data/cache/build`; `--offline` uses only that.
`--only=mountains` or `--only=skyline` alone changes a built place in place (that part, sources, files, version) and needs no airport data.

## Conventions

- **Units.** Metres and degrees. The key carries the unit: `length_m`, `trueHeading_deg`.
- **Frame.** The simulator's local frame: x east, z north, y up from `origin`; flat Earth from
  `geoToLocal`. Headings are from true north, clockwise. A `Vec3` is `[x, y, z]`.
- **Raw values.** A converted value keeps its source value in a sibling `src` object, with the unit
  in the key: `{ "length_m": 1417.32, "src": { "length_ft": 4650 } }`. Feet become metres exactly
  (0.3048), kept to the millimetre.
- **Paths.** Relative to the place folder. The game prefixes its `basePath` (e.g. `maps/plymouth`).
- **Versions.** `schema` changes whenever a reader must change (expect frequent bumps during active
  development; once shipped, bump only on breaking changes). `version` goes up by one each build
  whose files (their sha256) differ from the last build.

## place.json

| Field | Meaning |
|---|---|
| `schema` | `6` |
| `id` | `airport:KPYM`, `landmark:wikidata:Q…` or `area:<slug>` |
| `slug`, `name`, `kind` | folder name; display name; `airport` \| `landmark` \| `area` |
| `tier` | optional `hero` \| `high` \| `medium` \| `low` (absent: `high`), from `--tier` and kept by rebuilds: the game holds every detail area's zoom to the tier's cap (core `TIER_MAX_ZOOM`: 19, 18, 14, 13) |
| `version`, `built`, `builder` | build counter; ISO time; `geodata build-place <n>`, n its `BUILDER_VERSION` (`src/place/manifest.ts`) |
| `origin` | `{lat, lon, elevation_m, src?: {elevation_ft}}`: the FAA reference point, unless the recipe pins the frame of a map that already ships (Marshfield) |
| `bounds` | `{half_m, south, west, north, east}`: the square the place's own terrain covers |
| `airport` | `{icao, faaSiteNo, faaCycle, patternAltitude_m, src, runways[]}` |
| `airport.runways[]` | `{id: '06/24', length_m, width_m, surface: FAA code, src: {length_ft, width_ft}, ends[]}` |
| `…ends[]` | `{id: '06', trueHeading_deg, lat, lon, elevation_m, displacedThreshold_m, src: {elevation_ft, displacedThreshold_ft}}` |
| `spots` | Each kind of aircraft's start: `{rcAirplane, rcHelicopter, drone, airplane, helicopter}`, each `{start: Vec3, startHeading_deg, pilot?: Vec3}`, all five resolved by the builder from the place's settings (Default, placed, or the same as another kind). `pilot` only on RC kinds and drones: the RC airplane's centres the sharpest photo, the place's trees and the flying area. The game stands the pilot beside the aircraft whatever it says (core `pilotBeside`). The RC airplane's is the map's start. |
| `flatten` | the simulator's `Poi[]`: `{name, x, z, radius, flatten?, blend?}`. An airport is levelled to `flatten` (m above the origin) within `radius`, blending over `blend`. |
| `flyingArea` | optional `{x, z, half_m}`: the square an aircraft may fly in from the ground view. Set in the UI or with `--flying-area=x,z,half`, and kept by rebuilds. Absent: 1 km each way around the pilot. The start and the pilot must be inside. |
| `imagery` | `{rings: [{name, file, half_m, pixels, centre?: [x, z], sourceId}], tileJob}`: north-up JPEG squares, widest first; `tileJob` is the geodata tile job used, or null when the builder fetched the tiles itself. |
| `terrain` | `{file, format: 'FLTR', sourceId}` |
| `mountains` | optional `{file, format: 'FLMT', sourceId, photo, photoSourceId}`: absent where the skyline 12 to 120 km out is flat (docs/TERRAIN.md, "Distant mountains") |
| `skyline` | optional `{file, format: 'FLWP', sourceId}`: absent where no city model with tall buildings is within 7 km (docs/TERRAIN.md, "Skylines") |
| `features` | `{trees?, buildings?, water?, streets?}`, each `{file, sourceId}`; `streets` also has `format: 'FLST'` (core `streetFile.ts`: a class, a width and a line in dm per street, whether it is on a bridge and whether it is unpaved, no tunnels); `trees` also has `format: 'FLTE'` (core `treeFile.ts`: species and a seed per tree, sorted by 125 m tiles with an index) |
| `landmarks[]` | `{id, name, kind, lat, lon, x, z, size_m, sourceId}` from the `landmarks` table within `bounds`; rows of one kind under nearly the same name within 500 m are one (Wikidata's kept: `src/landmarks/merge.ts`) |
| `worldReach_m` | how far around the origin world terrain tiles should be baked, and an aircraft may fly; the game adds the map's own city (core `cityModels.ts`) |
| `detailZones[]` | optional `{name?, x, z, radius_m, maxZoom}`: circles where world tiles stream past z13 |
| `detailPolygons[]` | optional `{name?, points: [[x, z], …], maxZoom}`: the same as polygons (three or more corners), kept by rebuilds |
| `detailTiles[]` | optional `{z, x, y}`: painted Web Mercator tiles; tiles in and around each stream down to its own zoom (at most 19 for photos and 15 for terrain), kept by rebuilds |
| `sources[]` | `{id, licence, credit, commercialRedistribution, attributionRequired, termsUrl, vintage}` for every source used (FAA NASR always) |
| `release` | `{shippable, reasons[]}`. Shippable only if every source has `commercial_redistribution = 'yes'` and a `verification` starting with `verified`. |
| `bundleIn` | the build targets whose package includes the place, from `web`, `android`, `ios`, `desktop` (the Electron download), `steam`, `quest`; empty: online only. Written from the place's settings (`bundleIn`); only a shippable place may be bundled. Packaging keeps a target's places and checks them against its budget: `pnpm places bundle --target <t>` (core `placeBundles.ts`). |
| `files[]` | `{path, bytes, sha256}` for every file but place.json |

Taxiways and aprons are not in place.json: the game streams them from `tiles/aeroways`, which
geodata makes on demand from OpenStreetMap (ODbL, so kept apart). Not in place.json yet: those and hangars traced by hand (Marshfield keeps them in `marshfield.ts`),
gates and mission triggers, multiple imagery vintages per place.

## index.json

```json
{ "schema": 2, "generated": "2026-12-11T…Z",
  "places": [{ "id": "airport:KGHG", "slug": "marshfield", "name": "…", "kind": "airport",
               "lat": 42.097499, "lon": -70.67302, "version": 1,
               "path": "marshfield/place.json", "bytes": 4096742, "shippable": true,
               "bundleIn": ["web", "android"] }] }
```

`lat`/`lon` are the origin, `bytes` covers all the place's files including place.json, and `path` is
relative to `places/`.

## Lifecycle, delivery and cache

How places reach players (stores, downloads, the 300 MB cache, offline maps):
[CONTENT_RELEASES.md](../../../../docs/CONTENT_RELEASES.md), "Maps for players" and "Downloads and
offline maps". What concerns the manifest:

- **Draft:** built into `apps/tools/geodata/data/places/<slug>/` and served to `apps/web` in dev
  through the Vite proxy (`/places-dev/*`), to fly at once without copying files.
- **Bundled:** each build keeps only the places whose `bundleIn` names it
  (`pnpm places bundle --target <t> --dist <build>`, run by `pnpm android` and the desktop builds).
- **Online:** the game takes a store's place only when its `version` is higher than its own copy's
  and its `schema` is supported.
- **Licence gate:** geodata hides non-recommended and non-commercial sources by default (a toggle
  shows them). A place with `release.shippable === false` may be flown in dev but not bundled or
  published.
- **Size:** at most 15 MB per built airport.
- **Sharp area trial** ([SHARP_AREAS.md](SHARP_AREAS.md)). The authoring list lives in place settings; the
  manifest keeps the geometry arrays and `files[]`. Each bundled area includes
  `tiles/imagery/z/x/y.jpg` through its level and `tiles/terrain/z/x/y.bin` through z15, from z9;
  overlap shares files. Streamed areas add geometry only. The game looks up package files before
  shared world tiles. Tile builds have no photo rings.
- **Two tiers:** `place.json` keeps compact close-in imagery rings (`pilot` 300 m, `near` 1,000 m;
  `far` 2,500 m until world imagery tiles replace it) for 15–30 cm/px offline runway and RC detail in
  one draw call, plus close-in `trees.bin` and `buildings.json`. Everything beyond streams on the
  shared Web Mercator `z/x/y` grid (`tiles/terrain/`, `tiles/imagery/`, `tiles/trees/`), so nearby
  places share tiles and no flight ends at a green void.
- **Runways** are drawn by `apps/web` from `airport.runways[]` over the flattened terrain, not baked
  into the photos. Races are stored apart from places (docs/RACING.md).
