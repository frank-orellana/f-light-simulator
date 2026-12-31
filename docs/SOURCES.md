# Outside models and data

**For agents:** read this before you build a bridge, a landmark, a building or a new area (asked by Frank, 2026-12-31).
Look in the Tiltshift library first: for a model, and above all for the data its models were made from.

## The Tiltshift library

`D:\dev\flight-simulator\data\tiltshift\` on Frank's PC: 2,156 landmarks as `.glb` and the sources of each. Its code and models
are open ([tiltshift-maps/tiltshift](https://github.com/tiltshift-maps/tiltshift), MIT), so from another computer read them there.
**Read only, shared by all copies:** never change, move or add a file; what you make of it goes into our own folders.

| Want | Look in |
| --- | --- |
| Is there a model? | `catalog/models.json`: `city`, `name`, place (WGS84), `file.triangles`. New York 807, San Francisco 354, Washington 260, Austin 240, Boston 201 |
| What was it made from? | `catalog/sources.json` (joined by the model's id), `links.json` |
| Which data is there for a city? | `catalog/datasets.json`: `city`, `name`, `url`, `terms`, `termsUrl`, `use` |
| How was it built? | `repo/cities/<city>/`: the recipe, with dimensions and the sources they came from |
| How do they fetch and join data? | `repo/docs/sources.md`, `repo/compiler/sources.py`, `dc_sources.py` |
| Look at it | `index.html`, or bring the `.glb` into the model editor |

- **Axes:** metres, x east, y up, **z south** (ours is north: turn z round, and the triangles' winding with it).
- **Place:** the catalogue's placement, never its camera centre. Heights count from the model's own ground: put it on ours.
- **What they are:** plain colours a corner, flat shading, both sides drawn, cables of six sides, no textures. Our city tiles hold
  plain colours too, so that is no loss there. Colours are a map's, brighter than real ones: match them to photos.
- **Left out by the conversion:** plants, shaders, night lighting, the fit to the terrain.
- **Check for yourself** size, direction and place against our photo, scan or the city's model. Take out the building it replaces.
- **As it is, or in our format** (Frank, 2026-12-31): a model from here or elsewhere that is good enough (looks, frame rate, size, licence)
  keeps its mesh and is used directly. One that must be changed, or that we make ourselves, is made in the model editor's format
  ([MODELS.md](MODELS.md)) from the beginning: don't edit an outside mesh. What the pipeline does by itself for every model (axes, place,
  colours to our light, hidden faces) is not a change. Our standard does not go down to fit a model.
- **Made or begun already:** ours stays if it looks and runs about as well, or better; being in the model editor is worth something in itself.
  Else take theirs: don't remake what is there and good.
- **Measure theirs before you trust it:** against the laser scan its Zakim is 3 to 13 m too low and the Key Bridge's piers are up to 20 m off
  (2026-12-31), so our four bridges stayed.

## The sources behind it

Follow them past the one model: a city's data serves the whole city, and a country's service every place in it. Prefer data that
the pipeline can fetch for any area (geodata, `CITIES` in core and `place/cities.ts`) to work by hand for one building. Used already:
Boston's 3D model of June 2026, Washington's of 2013, America's laser scans and aerial photos.

### What would beat what we have

Read at the publishers on 2026-12-31, the best first. New York also lists its trees (`hn5i-inap`, no licence named) and Austin (`wrik-xasw`, public domain, 2020).

| Data | What it would give | Licence | Size, work |
| --- | --- | --- | --- |
| Washington: roofs of 2023 with heights from the scan of March 2024 (`BldgPly_3D_2024`, ArcGIS item `e402982650f04bc0aee600f2ab058427`) | What was built or taken down since our model of 2013. Of 497 buildings over 20 m (and 300 m²) recorded since 2017, 62 are missing in it and 126 stand much too low: Navy Yard, the Wharf, NoMa. In the centre 53 of 3,039 are gone. Flat roofs, so only for what changed | CC BY 4.0 | Asked for by tile; small: `multipatch.ts` and the city reader are there |
| Washington: the assessor's records, homes and commercial (CAMA, layers 25 and 23 of `Property_and_Land_WebMercator`: `EXTWALL_D`, `AYB`), and `Historic Landmark Elements` | What walls are made of and when they were built, in place of a guess by size. In three tiles of the centre (6,011 buildings) 71% get their wall and 75% a wall, a year or a landmark's mark, as do 73% of those over 20 m. Of 98 that are glass now, at least 32 are landmarks or older than 1950. Joined by the owner polygon (layer 40) under the building. Without a record it is mostly the government's: stone suits those better than glass | CC BY 4.0 | 130,000 rows once; small: Boston's `wallsOf` does the same |
| San Francisco: year built by parcel (`3tsw-4idn`), joined by the outlines' `mblr`; `construction_type` in the assessor's roll (`wv5m-vpq2`) | A year for 94% of the outlines, 88% of those over 20 m, of which 62% are older than 1950: no glass there. No wall material | PDDL | One file of 163,000 rows; small |
| New York: 3-D Building Model (2014), and `BUILDING` (outlines with `height_roof` and `construction_year`, daily) for what is newer | Manhattan and both airports' surroundings | None named; the city's law (AIRPORTS.md, 7). Ask before a release | CityGML, 0.9 GB zipped; medium: `cityGml.ts` reads Zurich's; speed is the open question |
| Toronto: 3D Massing 2026 | A whole city with its island airport, blocks in steps, not real roofs | Open Government Licence - Toronto: commercial use, with credit | 254 MB; medium: multipatch inside a shapefile. Not opened yet |
| Google Open Buildings 2.5D Temporal (2016 to 2023) | Heights for the open map's buildings that have none, in Latin America, Africa, South and South-East Asia. 4 m sharp: no shapes | CC BY 4.0 or ODbL, as we choose | GeoTIFF tiles; medium |
| Bridge decks: New York's scan of 2017 (NOAA 9306) | Its bridges, with New York only. Boston's and San Francisco's come from scans already | Not read | With New York |
| Street lights: Washington (77,936, with pole heights), Boston (74,000, of 2016 or before) | Lamps at night; the game has no night. San Francisco publishes none | CC BY 4.0; PDDL | Small |
| Massachusetts: building structures | Outlines without heights, where the open map has them already. Leave out those marked as traced from Google | Its page refuses programs: not read | Little to gain |
| Massachusetts: property tax parcels | Year, use and style by parcel, for walls round Boston; Boston has its own records. No wall material, share not measured | The map service states no licence: not clear, don't ship it yet | Medium |

Nothing better was found for San Francisco: its outlines (2010) and the scan of 2023, which marks no buildings, are what we use.

## Licences and the record

- Tiltshift's own work is MIT: its notice (`LICENSE`, `NOTICE.md`) goes with what we ship of it.
- **Each dataset has terms of its own.** Read them at the publisher before anything made from it ships; the catalogue's `terms` is a pointer,
  not proof. Not clear: say so and don't ship it.
- Photos and drawings marked as reference: to measure and compare by, never copied into the game.
- **A record for each model or dataset taken in**, in the same commit, in `apps/tools/geodata/src/provenance.json`: `id` (the publisher's, or the
  model's), `url`, `publisher`, `licence`, `attribution`, `coverage`, `acquired` (date), `transformations`, `assets` (what of ours is made from it).
