# POI manifest (place.json v1)

The contract between f-light-geodata, which builds places, and f-light-simulator, which flies them.
Types: `src/place/manifest.ts` here, and the same types in the simulator's `packages/core/src/place.ts`
(`fieldMapFromManifest(place, basePath, data)` turns a manifest into a `FieldMap`).

```text
places/                      data/places, or F_LIGHT_PLACES; or --out=dir
  index.json                 every built place
  <slug>/
    place.json               this manifest
    far.jpg near.jpg …       imagery rings
    terrain.bin              FLTR terrain (the simulator's core terrain.ts)
    trees.bin                Int16 quads x, z (dm), height (dm), kind
    buildings.json           BuildingRow[]
    water.json               WaterGrid
    ATTRIBUTION.txt          credits that must ship with the files
  tiles/terrain/z/x/y.bin    shared world terrain tiles (--world, or pnpm world-terrain)
```

Build: `pnpm build-place <ICAO> [--offline] [--only=ground,terrain,features] [--world[=km]] [--out=dir]`.
The airport comes from `data/index.sqlite` (FAA NASR) by ICAO; the rest from its recipe in
`src/place/recipes.ts`. Downloads are cached in `data/cache/build`; `--offline` uses only that.

## Conventions

- **Units.** Metres and degrees. The key carries the unit: `length_m`, `trueHeading_deg`.
- **Frame.** The simulator's local frame: x east, z north, y up from `origin`; flat Earth from
  `geoToLocal`. Headings are from true north, clockwise. A `Vec3` is `[x, y, z]`.
- **Raw values.** A converted value keeps its source value in a sibling `src` object, with the unit
  in the key: `{ "length_m": 1417.32, "src": { "length_ft": 4650 } }`. Feet become metres exactly
  (0.3048), kept to the millimetre.
- **Paths.** Relative to the place folder. The game prefixes its `basePath` (e.g. `maps/plymouth`).
- **Versions.** `schema` changes only when a reader must change. `version` goes up by one each
  build whose files (their sha256) differ from the last build.

## place.json

| Field | Meaning |
|---|---|
| `schema` | `1` |
| `id` | `airport:KPYM`, `landmark:wikidata:Q…` or `area:<slug>` |
| `slug`, `name`, `kind` | folder name; display name; `airport` \| `landmark` \| `area` |
| `version`, `built`, `builder` | build counter; ISO time; `f-light-geodata build-place 1` |
| `origin` | `{lat, lon, elevation_m, src?: {elevation_ft}}`: the FAA reference point, unless the recipe pins the frame of a map that already ships (Marshfield) |
| `bounds` | `{half_m, south, west, north, east}`: the square the place's own terrain covers |
| `airport` | `{icao, faaSiteNo, faaCycle, patternAltitude_m, src, runways[]}` |
| `airport.runways[]` | `{id: '06/24', length_m, width_m, surface: FAA code, src: {length_ft, width_ft}, ends[]}` |
| `…ends[]` | `{id: '06', trueHeading_deg, lat, lon, elevation_m, displacedThreshold_m, src: {elevation_ft, displacedThreshold_ft}}` |
| `spawn` | `{start: Vec3, startHeading_deg, pilot: Vec3}`. The recipe places them on a runway; the builder converts them to x, z. |
| `flatten` | the simulator's `Poi[]`: `{name, x, z, radius, flatten?, blend?}`. An airport is levelled to `flatten` (m above the origin) within `radius`, blending over `blend`. |
| `imagery` | `{rings: [{name, file, half_m, pixels, centre?: [x, z], sourceId}], tileJob}`: north-up JPEG squares, widest first; `tileJob` is the geodata tile job used, or null when the builder fetched the tiles itself. |
| `terrain` | `{file, format: 'FLTR', sourceId}` |
| `features` | `{trees?, buildings?, water?}`, each `{file, sourceId}` |
| `landmarks[]` | `{id, name, kind, lat, lon, x, z, size_m, sourceId}` from the `landmarks` table within `bounds` |
| `worldReach_m` | how far around the origin world terrain tiles should be baked |
| `sources[]` | `{id, licence, credit, commercialRedistribution, attributionRequired, termsUrl, vintage}` for every source used (FAA NASR always) |
| `release` | `{shippable, reasons[]}`. Shippable only if every source has `commercial_redistribution = 'yes'` and a `verification` starting with `verified`. |
| `files[]` | `{path, bytes, sha256}` for every file but place.json |

Not in v1 yet: taxiways, aprons and hangars traced by hand (Marshfield keeps them in `marshfield.ts`),
gates and mission triggers, multiple imagery vintages per place.

## index.json

```json
{ "schema": 1, "generated": "2026-12-11T…Z",
  "places": [{ "id": "airport:KGHG", "slug": "marshfield", "name": "…", "kind": "airport",
               "lat": 42.097499, "lon": -70.67302, "version": 1,
               "path": "marshfield/place.json", "bytes": 4096742, "shippable": true }] }
```

`lat`/`lon` are the origin, `bytes` covers all the place's files including place.json, and `path` is
relative to `places/`.
