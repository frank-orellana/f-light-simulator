# Outside models and data

**For agents:** read this before you build a bridge, a landmark, a building or a new area (asked by Frank, 2026-12-31).
Look in the Tiltshift library first: for a model, and above all for the data its models were made from.

## The Tiltshift library

`D:\dev\flight-simulator\data\tiltshift\` on Frank's PC: 2,156 landmarks as `.glb` and the sources of each. Its code and models
are open ([tiltshift-maps/tiltshift](https://github.com/tiltshift-maps/tiltshift), MIT), so from another computer read them there.
**Read only, shared by all copies:** never change, move or add a file; what you make of it goes into our own folders.

| Want | Look in |
| --- | --- |
| Is there a model? | `data/tiltshift/catalog/models.json`: `city`, `name`, place (WGS84), `file.triangles`. New York 807, San Francisco 354, Washington 260, Austin 240, Boston 201 |
| What was it made from? | `data/tiltshift/catalog/sources.json` (joined by the model's id), `links.json` |
| Which data is there for a city? | `data/tiltshift/catalog/datasets.json`: `city`, `name`, `url`, `terms`, `termsUrl`, `use` |
| How was it built? | `data/tiltshift/repo/cities/<city>/`: the recipe, with dimensions and the sources they came from |
| How do they fetch and join data? | `data/tiltshift/repo/docs/sources.md`, `repo/compiler/sources.py`, `dc_sources.py` |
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

## A landmark into a city

A city's tiles can take a model of the library as it is, for one line of data and no work by hand (`place/outsideLandmarks.ts`; how
it is read: `place/outsideMesh.ts`):

1. `pnpm --filter geodata measure-landmark washington-dc/hirshhorn --library D:/dev/flight-simulator/data/tiltshift/glb --take` (any number of
   ids, about 10 s each). It puts the model against the laser scan and against the city's own, says what it costs, and why not if not.
   The city's tiles have to be built there. `--pictures DIR`: its heights beside the scan's.
2. Put the line it prints into `LANDMARKS`. Build the tile again (`city-tiles`), and look at it from 150 m, before and after.
3. Add it to the city's record in `provenance.json`. Its `sources.json` may name a dataset that the others don't have: read its terms.

**It is taken when** its outline has 75 % in common with the scan's or the city's own, the roofs' middle difference is at most 2.5 m, its
highest is within 5 m, it has at most 25,000 triangles near by, and it stands in the stead of a building of the city's. Then a look: an
error in its shape stays, noted in its line (one corner that leaves a hole can be put right there: `mend`, where it is and its height); a model of our own that is as good stays too. An exception says why in its line. Seen from far
it has at most some 770 triangles (`farShape.ts`: 360 on average). Over 25,000 near by are only the African American History museum (29,000: its lattice is what one
sees of it), Fenway Park (39,700) and Harvard Stadium (25,700). Together no more than 100,000 near by in one tile (2 km): the city's own have 60,000 to 230,000
there. The first 27 have 11,400 near by (5,300 of them farther than 400 m on Medium), 340 far away and 180 kB each on average; the fullest tile has 65,000 more than before.

What is done to every model, never to one: its own ground is left out (lawns, paths, paving: our photo shows them), and what stood on it, a statue,
goes down to ours; what nobody sees is left out, and so are lines on its faces narrower than 15 cm, straight, bent over a ridge or along the bend between two walls (a roof's seams, its ribs as tubes, a
window's bars, panels' joints), which flicker from afar; steps that our ground covers are lifted out of it, and those it brings to about one height become one; its colours are made paler and lighter for our light;
its pieces up to 4 m long (windows' frames, brackets, balusters: over half of its
triangles) are small parts, which show from near only (400 m on Medium, never on Low), and a longer piece, a column too, shows from as far as the walls, in as few faces as come within
20 cm of the model's own and 1 % of its length, so a dome stays round, and with its open edges where they were, or the roof would show gaps along the walls; undersides are added where air is below, level on a level ceiling, so that one can fly under it (`check-bridges` looks under all its parts); its walls go on down into a slope; no
tree stands under it, within a metre of it or in what it encloses, a yard or a stadium's field (`treeClearings.ts`: build the area's trees again too). From far (`farShape.ts`) its small
windows are closed, rows of large dark openings (12 m² and more each: a stadium's arches) stay as flat panes of two triangles, and each piece is as fine as the picture from 1 km, drawn from eight sides, is the better for: what stands against the sky
within 40 cm, so domes stay round and walls straight. If a model needs more
than its line, build it in the model editor instead.

A bare wall may be the library's own: the Library of Congress's annex on its east side is a box without windows there.

Measured and left out, with the reason (a middle difference within 2.5 m can hide a wrong dome: look at `--pictures` too): Union Station (roofs 3.3 m off, windows of its wings over each other in the library too), National
Archives (roofs 6.5 m), National Gallery East (3.8 m) and Natural History (its dome 15 m too wide and too far north), which are our own now, Eisenhower Office Building (top 7.4 m too low), Museum of the Bible (5.6 m too high), Botanic Garden
(8.9 m too high), Kennedy Center (outline 71 %), National Cathedral (40 %), Renwick Gallery (the city has it in one with its neighbours), Pentagon (outline 67 %;
ours is from the scan); in Boston Prudential Tower (top 18 m too low), 200 Clarendon (13 m), TD Garden (7 m), Old North Church (outline 45 %), Stata Center (69 %).

## The sources behind it

Follow them past the one model: a city's data serves the whole city, and a country's service every place in it. Prefer data that
the pipeline can fetch for any area (geodata, `CITIES` in core and `place/cities.ts`) to work by hand for one building. Used already:
Boston's 3D model of June 2026, Washington's of 2013, America's laser scans and aerial photos, and the trees of Boston, Washington and San Francisco
(TREES.md, "Cities' own trees"), and what the assessors of Boston and Washington say of walls and
San Francisco of years (AIRPORTS.md, "Walls"). San Francisco's `construction_type` (`wv5m-vpq2`: steel, concrete, brick, wood) is not used yet.

### What would beat what we have

Read at the publishers on 2026-12-31, the best first. New York also lists its trees (`hn5i-inap`, no licence named) and Austin (`wrik-xasw`, public domain, 2020).

| Data | What it would give | Licence | Size, work |
| --- | --- | --- | --- |
| Washington: roofs of 2023 with heights from the scan of March 2024 (`BldgPly_3D_2024`, ArcGIS item `e402982650f04bc0aee600f2ab058427`) | What was built or taken down since our model of 2013. Of 497 buildings over 20 m (and 300 m²) recorded since 2017, 62 are missing in it and 126 stand much too low: Navy Yard, the Wharf, NoMa. In the centre 53 of 3,039 are gone. Flat roofs, so only for what changed | CC BY 4.0 | Asked for by tile; small: `multipatch.ts` and the city reader are there |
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
