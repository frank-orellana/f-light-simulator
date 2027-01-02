# Outside models and data

**For agents:** read this before you build a bridge, a landmark, a building or a new area (asked by Frank, 2026-12-31).
Look in the Tiltshift library first: for a model, and above all for the data its models were made from.

## Start here: which data, by layer

**The list is `apps/tools/geodata/src/defaultSources.ts`**: every source by layer (`kind`), how far we are with it (`state`: used, tried,
candidate, rejected), its licence with the page that says so, how to fetch a box, and what it would fix. Look there before you search, and add
what you find there, not here. `node -e` over it, or Geodata's Sources page, lists a layer. What came into the game has its record in
`provenance.json` (below). Best next source by layer, as read and sampled on 2027-01-01 (ids of the list):

| Layer | Washington | Boston | San Francisco | Elsewhere in America |
| --- | --- | --- | --- | --- |
| Bridge decks | `us-3dep-decks-va-2022` for Virginia (used); `us-dc-bridges` (used) | `us-3dep-decks-ma-2021` where the city's model has none (used) | `us-3dep-decks-sf-2023` (used) | The newest scan, if it marks class 17: one `withDecks` in `place/cities.ts`; widths from `us-dot-nbi` |
| Roofs, buildings | `us-dc-roofs-2024` for what changed | `us-ma-cambridge-3d` (licence open) | No new data: the finder's rule (below); outlines south of the city from `us-fema-usa-structures` | `us-fema-usa-structures`; New York `us-ny-3d-2014` (licence open) |
| Streets | `us-dc-roadway-subblock` | `us-ma-massdot-road-inventory` (licence open) | None looked for | The open map, in its own layer |
| Car parks, lawns, woods | `us-chesapeake-lulc-2024` | `us-ma-ccap-2016` (used) | None free of terms found | `us-noaa-ccap-1m`: its terms are the owner's to accept |
| Salt marsh | `us-chesapeake-lulc-2024` | `us-ma-massdep-wetlands` | `us-fws-nwi` | `us-fws-nwi` |
| Walls | `us-dc-assessor-walls` (used) | The assessor's (used) | `us-ca-sanfrancisco-construction-type` | `us-usace-nsi` (licence open) |

No source of wall colours or photos that we may use was found; none was searched for in depth. The open map (ODbL) stays in its own layers (DECISIONS.md).

**Why things are missing** (`pnpm places scan`, checked at the places themselves on 2027-01-01):
- Decks that a city's own sources lack come from its scan's class 17, by rule (`place/cityDecks.ts`; AIRPORTS.md, "Bridges").
- San Francisco's missing buildings are dropped by our own roof finder (`unmarkedRoofs.ts`), not by outlines, years or heights: a roof with machinery
  on it fails `share` (made for parked planes) or `rough`. With `share: 0, rough: 0.8` it finds at 17 of the 26 what it loses now. Try it for false
  roofs (trees, containers, planes) before it goes in. Two more lie in a zone the airport's plan leaves out. Five it finds already, yet the map lacks them: cause not known.

## The whole world's map data, on this PC

`D:\dev\flight-simulator\data\openfreemap\20261227_080001_pt\tiles.pmtiles`: OpenFreeMap's weekly planet file (88.2 GB, OpenStreetMap as of
21 December 2026, zoom 0 to 14), kept in case their terms change and to search it without their server (Frank, 2027-01-02). Checksum
verified; their terms of that day lie beside it. **Read only, shared by all copies.** ODbL: credit, and share-alike on a database we ship.
The place builder and the streamed tiles read it, once `"planets": "D:/dev/flight-simulator/data/openfreemap"` stands in
`~/.f-light-sim/settings.json`; a computer without a copy reads the few parts it needs of the same file on OpenFreeMap's site, never their tile
server (`planetFile.ts`). `~/.f-light/orchestrator-tools/get-planet.sh VERSION` fetches another week's, and goes on where it stopped.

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
2. Put the line it prints into `LANDMARKS`. Build the tile again (`city-tiles`), and look at it from 300 m, before and after.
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
San Francisco of years (AIRPORTS.md, "Walls").

## Licences and the record

- Tiltshift's own work is MIT: its notice (`LICENSE`, `NOTICE.md`) goes with what we ship of it.
- **Each dataset has terms of its own.** Read them at the publisher before anything made from it ships; the catalogue's `terms` is a pointer,
  not proof. Not clear: say so and don't ship it.
- Photos and drawings marked as reference: to measure and compare by, never copied into the game.
- **A record for each model or dataset taken in**, in the same commit, in `apps/tools/geodata/src/provenance.json`: `id` (the publisher's, or the
  model's), `url`, `publisher`, `licence`, `attribution`, `coverage`, `acquired` (date), `transformations`, `assets` (what of ours is made from it).
