# Geodata tool: UI redesign

Mockups: open `geodata-ui.html` in a browser. The dark bar at the top switches between the 8 screens;
the yellow note under it says what each screen solves. The mockups are static and not wired to the
server.

## Why the current UI is hard to use

- **The work is split over three columns.** The source is picked in the left sidebar (step 2, "Use"),
  the build happens in the right panel, and the right panel only opens if you click an airport dot.
  Most actions need both sides plus the map.
- **The same things are in two places.** Built places are in a sidebar box and in the
  "Places & Releases" tab. Runways, coverage and sources show up in the sidebar and in the panel.
- **An optional tool is in the main path.** The Raw Tile Archive card and the "Pick point / Select
  tiles" map mode sit next to the build flow, but building a place never needs them.
- **The panel is ordered by data, not by task.** Identifiers, runways, recipe, build, flying area,
  tile jobs, cache and landmarks are stacked in one long panel; the Build button is near the middle.
- **Status is in jargon.** "Synced / Stale / Unshipped / Draft only / shippable / builder v12" are
  separate badges that you have to combine yourself.
- **Hover text does the explaining.** Nearly every control needs its `data-tip` to make sense.

## The new structure

The tool is about **places**, so there are only two levels:

1. **Places** (home): the list of places, with one plain status and one "next" button each.
   Batch actions work on ticked rows. The attention banner offers "Fix all".
2. **A place**, worked through in 7 steps, left to right:

| Step | Question it answers | What the map shows |
|---|---|---|
| Overview | What does the current build have? Version, builder, photos, areas, scenery, size by part, licences, files; plus the airport (runways, radio, landmarks) | The current build |
| Photos | Which aerial imagery? | The selected source, with a compare slider |
| Areas | Where may aircraft fly, and where is the ground sharper? | Sharp areas and their tiles, RC pilot range |
| Spots | Where each kind of aircraft starts and its pilot stands | Start and pilot markers, RC range |
| Scenery | Taxiways, roads, buildings, water, trees, objects: source + your changes | Taxiways, trees, no-tree areas, water fixes |
| Build | Build it (or rebuild) | What the next build covers vs. the current one |
| Release | Publish online, and which app builds bundle it; unpublish and unbundle | The built place |

Every row of the Places list opens the place at Overview (whole row, or its Open button);
the coloured button next to Open is only the next thing to do.

Every control has a tooltip (`data-tip`, same behaviour as today). The current texts were kept
where they were right, and shortened or rewritten in plain words where they weren't.

The step bar shows where each step stands (done, current, needs attention) with a one-line summary,
so you can jump straight to the step you need.

**Sources** and **Storage** (was the Raw Tile Archive) move to the top level. They are reference and
admin pages, not part of building a place.

## Rules the design follows

- **One primary button per screen**, bottom right of the panel, and always the next thing to do.
- **The map does what the step needs.** No global map mode: the Area step has drawing tools, the
  other steps only view. Each step turns on its own layers; the legend can still change them.
- **Plain status, one chip.** Draft · Built with old builder · Newer than the app · Shipped.
- **Defaults are shown, not hidden.** A detail level (Hero/High/Medium/Low) fills every ring and
  zoom. Advanced fields show those values instead of blank "Auto" fields.
- **Things happen by themselves where it is safe.** Coverage is checked when a place opens;
  elevation sources are chosen automatically and not shown in Photos.
- **Short text on screen, no hover-only help.** A one-line hint under a control replaces the tooltip.
- **Size is always visible** against the 15 MB budget (Area, Build, Places list).

## Where each current control goes

| Today | New place |
|---|---|
| Top tabs "Explore & Build" / "Places & Releases" | Top nav: Places · Releases · Sources · Storage |
| Sidebar "Built places" box | Places list (home) |
| Step 1 Location (airport search, geocode, lat/lon) | "New place" dialog, one search box |
| Step 2 Imagery + "Check coverage" + "Use" | Place › Photos (auto-check, the selected row is used) |
| Imagery/Terrain/All pills | Gone from Photos; Sources page filters |
| "Show not recommended" checkbox | "N more can't ship · show" row |
| Raw Tile Archive card, "Select tiles" map mode, Saved tile jobs | Storage › Raw downloads (Storage also shows the tile cache by source and place, and frees unused space) |
| POI panel: identifiers, runways table, taxiways | Place › Airport |
| Imagery rings & streaming detail (radius, max zoom) | Areas › sharp areas (level, Bundled/Streamed) |
| Flying area editor | Areas › Flying: the RC pilot range |
| Show taxiways | Scenery › Taxiways (Bundled / Streamed / Off, source) |
| Built place info (version, files, sources, cache) | Place › Overview |
| Include buildings/trees/water, world tiles, no cache, clean | Build summary and Build › Advanced |
| "Changes from v…" list | "changed" marks in the Build summary |
| Build / Stop / progress | Build screen, then the Building screen |
| Sync to App (Bundle), shippable, sync badges | Place › Release (licence checklist, three-stage strip) |
| Files, sources & licences, build cache | Overview; Release › Licences |
| Tile downloads & SQLite assets of a POI | Storage page, filtered to the place |
| Nearby landmarks | Place › Airport |
| Show build on map, Preview changes on map | Build › map legend: "What will be built" / "Last build" |
| 3D Preview | Place header: "Open in 3D" |
| Source edit dialog | Sources page side drawer |
| Places manager KPIs, filters, Rebuild outdated / all, Sync all | Places list: attention banner, filters, selection bar |

## Sharp areas instead of rings (decided 2026-12-18, DECISIONS.md)

Today a place's photos are three stitched JPEGs (pilot ±300 m, near ±1,000 m, far ±2,500 m) made
from cached tiles in `ground.ts`, and the game streams world tiles up to z13, or z15 inside
`detailZones` / `detailPolygons` / `detailTiles`. The photos are therefore stored twice, can't be
shared with the world or a neighbouring airport, and there are two ideas of "detail" (ring sizes,
stream radius and zoom) that don't line up.

Target: **a place is only tiles.** Each sharp area is a shape (polygon, circle, painted tiles)
with a level and *Bundled* or *Streamed*:

- **Bundled**: bake whole photo tiles touching the shape at the selected level. Count each
  z/x/y once per place. Omit a coarser photo when finer selections fully cover it. Shared
  world imagery fills other distances and can be unavailable offline.
- **Streamed**: only the shape and level go into place.json (what `detailZones` etc. are today);
  the game fetches tiles near the camera (geodata in dev, CDN in prod) and keeps them in its cache.
- Terrain follows the same areas, up to its own limit (Terrarium z15).
- **Include intermediate zoom levels** is off by default. Areas and Build share this place
  setting. Enable it to pack all coarser photos through z9 for distant offline views. For z18,
  that adds z17 through z9. It changes neither terrain nor streaming. Update the unique photo
  count and package estimate when toggled. High suggestions at z15, z16 and z18 aim for the
  original ring resolution. Manual zoom choices retain full tile resolution.
- Detail levels fill in starting areas: High = Low flying z18 bundled (from the spots and the runway sides), Airport z16 bundled, Around 3 km z15 streamed. Hero goes to z19/z17, 5 km.

The opt-in trial (2026-12-19) supports drawing, tile baking, estimates and package-first loading
through z19. Suggestions are editable snapshots. Live Auto rules and the final single-list
manifest await the performance gate. This reverses two lines of "Two-tier ground imagery" in the
to-do's Decisions (keep stitched rings for one draw call; tile-aligned stitching rejected) and
replaces the "Retire or shrink POI `far.jpg`" item. The quadtree only splits tiles near the camera,
so the number drawn stays small. The decision is in DECISIONS.md (Maps and content); the rings go only
after a bench shows the tiles within their cost, and tiles finer than z15 draw on their z15 ancestor's
heights with few vertices.

Level reference (512 px tiles at 42°N): z15 1.8 m/px, tile 910 m · z16 0.9 m, 455 m ·
z17 44 cm, 228 m · z18 22 cm, 114 m · z19 11 cm, 57 m. A level can't pass the source's native max
(NAIP stops at z17).

## Flying, trees, taxiways

- **Flying**: chase and cockpit views go wherever world tiles exist; only the RC pilot on the ground
  keeps a range. *Inside an area* (every view limited to a drawn area) was dropped on purpose
  (2026-12-18): races and small fields don't need it. Past the bundled world tiles this depends on
  on-demand world tiles in prod (to-do).
- **Trees**: *Clear trees from buildings and roads* is on by default. World tiles already do it
  (`treeClearings.ts`); built places still need roads (to-do "Tree exclusion from buildings &
  streets"). Drawn *No trees here* and *Trees here* areas sit on top.
- **Taxiways**: bundled with the place by default (Bundled / Streamed / Off), as their own `aeroways/`
  layer with the OSM credit, never in place.json, so the ODbL separation holds. The only source
  today is OpenStreetMap via OpenFreeMap; the FAA publishes no taxiway shapes. Runway markings
  always come from FAA NASR.




## Defaults

Every setting offers **Default · <value>** first: what the builder uses now for this kind of place and
detail level, with the value shown. A place on Default follows builder updates (for example terrain:
today AWS Terrarium to z15, about 5 m, from USGS 3DEP 10 m data in the US; when a 1 m LiDAR source is
added, areas on Default get it at the next rebuild). A value you pick stays fixed for that place, is
shown in bold and has a reset link. In the place's settings (`place-settings/<slug>.json`), absent means
Default, and Default is always the builder's fresh pick, never what an earlier build had.

**Photos on Default bake nothing.** The place gets no photo rings or bundled photo tiles; the game streams
world photos there, as it does for an airport that is not a place (the default world source). The Photos
step lists it first ("World photos, streamed · nothing in the download"); picking a source bakes its
photos into the place's areas, and going back to Default removes them at the next build. "No photos"
is therefore not a separate option.

## Low flying (was "Runways")

The runway layer draws the runway surface itself (pavement, markings), and taxiways are drawn too, so a
very sharp photo under the runway is mostly hidden. What needs sharp photos is where the camera is
near the ground: the grass and shoulders beside the runways, the approach ends, and around the pilot
and takeoff spots. So the area is **Low flying**, made from the **spots** (a circle per pilot and
takeoff) plus, at airports, the runway sides and approach ends. Tiles are square (114 m at z18), so a
strip along a runway still covers the runway and about 50 m each side. The same rule works for any
place: no runways, still spots.

## Kinds of place

A place has a kind, guessed when it is created and changeable in Overview. The kind only sets the
starting areas, spots and scenery defaults; all steps are the same for every kind.

| | Airport | Nature (Grand Canyon) | City (Boston) | Field |
|---|---|---|---|---|
| Low flying | spots + runway sides, z18 | spots (viewpoints), z17 | spots (park, helipad), z18 | pilot spot, z17 |
| Main area | Airport z16 | drawn section, terrain sharper than photos | Downtown z17, coarser terrain | — |
| Streamed around | 3 km z15 | rest of the area z14 | metro z15 | — |
| World around | 10 km | 30 km (far views) | 10 km | 5 km |
| Spots | runway ends, gates | in the air (height, speed), viewpoints, nearby airport | park, helipad, in the air | one pilot spot |
| Scenery defaults | taxiways bundled | trees by region, rivers | buildings first, roads and bridges, landmark models (later) | trees, buildings |

Places can overlap (Boston and KBOS, Grand Canyon and KGCN): shared tiles are fetched and stored once,
and the area list says how many are shared. A nature place can offer a nearby airport place as a ground
start. Big places can go over the 15 MB budget; the size bar says so and suggests streaming an area
instead (or a separate budget per kind).


## How areas are drawn by default

Every area starts **Auto**: made by a rule from data the place already has, and redrawn when that
data changes. Moving a corner makes it **Edited** (kept as drawn), with *Reset to auto*. It's the same
idea as Default for settings. In place.json an auto area stores only its rule; an edited one, its shape.

| Area | Airport | Nature | City | Field |
|---|---|---|---|---|
| Low flying | each FAA runway + 75 m each side + 300 m past each end, and 150 m around every pilot and takeoff spot | 400 m around each spot | 150 m around each spot | 150 m around the pilot |
| Main | runways, taxiways and aprons + 400 m (runways + 600 m without taxiway data) | 20 × 15 km rectangle on the picked point | 2 km circle on the picked point | — |
| Around (streamed) | circle on the airport reference point, runway span + 1.2 km, at least 3 km (today's detail zone rule in `place.ts`) | twice the main area | 8 km circle | — |
| World around | circle on the centre, 10 km | 30 km | 10 km | 5 km |

The centre is the airport reference point for airports and the picked point otherwise; spots default
as before (pilot and start from the recipe or the runway ends), so today's centre points still drive
everything until you draw.

## Size budget

The size bar compares against the place's budget: **Default · 15 MB**, or an override (20, 30 MB,
custom, no limit) for that place. When over, the suggestions stay (each with what it saves and an
Apply link), and Release shows the override next to the size. An overridden place isn't flagged as
over budget in the Places list.

## The same controls everywhere

- The map's **Layers** panel is one list on every step and every place: Base, Areas, Spots, Scenery,
  Race tracks, Other places. Each step only changes which layers start on. Groups fold, and the
  whole panel folds to its title. Race tracks can be shown on any step.
- Areas, Spots and Scenery screens have the same rows and buttons for every kind of place (Polygon,
  Circle, Paint tiles, From spots; the tree, water and building fixes; Objects).
- Scenery groups (Airport surfaces, Roads & bridges, Buildings, Water, Trees, Objects) fold, with a
  short summary on the folded line.

## Published vs bundled

Two separate decisions, shown separately everywhere (Places list "Available" column, Overview,
Release step):

- **Online (published)**: listed in the online places index (R2 behind the CDN in prod; this
  tool's local index in dev via `PLACES_BASE_URL`). Every build sees it and downloads it when picked.
  Turning it off unpublishes it: new players can't get it, players who have it keep it until their
  cache drops it, and every bundle is turned off too.
- **Bundled in** Web / Android / Steam (`bundleIn`): also packed inside that build, offline from the
  first launch. Needs Online, so the same version is everywhere. Turning one off leaves the place out
  of that build's next package; it stays downloadable while online.

A place can be online and bundled nowhere (KOWD in the mockup). Changes are listed under
"What will happen" and applied by one button. Online changes right away; bundles at each
build's next packaging.

Today's "Sync to App (Bundle)" copies the place into `apps/web/public/places/`, which is closest to
"bundled in every build". Publishing online needs the production hosting item of the to-do, so until
then the Online switch can only stand for the local dev index.

**Deleting**, two levels (Overview footer and the row "⋯" menu):
- *Delete build*: removes `data/places/<slug>/`, keeps settings, can be built again; releases stay.
- *Delete everything*: build, settings and recipe, plus cached tiles no other place uses. It has to be
  unpublished and unbundled first. The game then shows the airport as it does today without a place:
  a basic airport from its airport search (`fieldMapFromAirport`), with runways from the airport index
  and streamed world terrain, photos and taxiways. Recipes in `src/place/recipes.ts` are code; to delete
  one from the UI, recipes would move into per-place settings in `data/` (the redesign assumes that).

**Versions in Available**: green = the latest build is there; orange with a number (e.g. "Android v7")
= an older version is there; grey = not there. Build targets come from one list, so desktop, Xbox and
others appear in the Places column, Overview and Release without design changes. Statuses are named after the build
("Up to date", "Built with old builder", "Newer than released", "Not released", "Not built"); where it
is available is a separate column, so one word never has to mean both.

## World around

The "±10 km" is `worldReach_m: 10000`, set in the recipes and in `buildPlace.ts`. Today it can be
changed only per run (`pnpm build-place KGHG --world=km`), not in the UI or place.json. It is how far
the builder bakes coarse world tiles (terrain, photos, distant trees, z9–z13) around the place, so the
horizon is there offline. Separately, the game streams world tiles within 12 km of the camera
(`WORLD_TILES.reach` in core, fixed). In the design it becomes the fourth area, **World around**,
always present, with a radius to choose (5, 10, 20 km).

## Spots

Built (2026-12-18): one start spot per kind of aircraft. Aircraft have a `scale` (`rc` or `fullSize`)
beside their category, which makes five kinds: RC airplane, RC helicopter, drone, airplane,
helicopter. Each kind is on Default (RC airplane beside the longest runway's first end with its
pilot; full-size airplane on that runway's threshold; RC helicopter and drone the same as the RC
airplane; helicopter the same as the airplane), placed on the map (start, heading, and for RC kinds
the pilot), or the same as another kind. "Same spot for every aircraft" puts every kind on the RC
airplane's. Settings keep the choices (`spots` in `place-settings/<slug>.json`); the builder writes
all five resolved into `place.json` (schema 4); the game starts each aircraft at its kind's spot.
Full-size kinds have no RC pilot. Still to do: several spots per kind for the player to pick, and
spots from race gates. The RC range stays one square for the place (Areas).

## Race tracks

Overview lists the tracks whose `map` is this place (`packages/core/src/data/tracks/*.json`) and can
show them on the map, read-only. "Edit ↗" opens the track builder at `localhost:5180/?track=<id>`.
"New track here" needs the builder to accept a `?map=<place>` parameter (it doesn't yet).

## Content for later

All of them fit the Scenery pattern: each layer comes **from a source**, plus **your changes**
(add, remove an area, hide one item), saved in place.json and always shippable because they're yours.

| Later | Where |
|---|---|
| Simple custom buildings (footprint, height, roof) | Scenery › Buildings › Simple building |
| Imported building models (glTF) | Scenery › Buildings › Model |
| No buildings here (e.g. buildings on water), hide one building | Scenery › Buildings |
| More or less terrain detail per area, or flat | Areas › each area's Terrain level (Flat = today's `flatten`) |
| Streets and bridges, from a source and drawn | Scenery › Roads & bridges (OSM roads stay a separate ODbL layer) |
| Objects: playgrounds, fountains, windsocks, any model | Scenery › Objects |

Models are imported, optimised and given LODs in the asset pipeline tool (`apps/tools/asset-pipeline`),
which acts as the library; geodata only places them. Race gates stay in the track builder.

## Planned work (docs/todo/geodata.md) that fits in this layout

- **POI tiers**: Area › Detail level cards; tier tag on the Places list.
- **Polygons and painted tiles** (trial): Areas › Sharp areas.
- **Scenery edits** (implemented): Scenery › Buildings, water, trees. Settings keep the editable outlines and builds bake the results into the three feature files.
- **`bundleIn` per build**: Release › Bundle in (Web, Android, Steam) with each bundle's size.
- **Prod hosting on R2**: Release › Online (works in dev today, against this tool's index).
- **Custom imagery (drone orthophotos)**: an "Add your own photos" row at the end of Photos.
- **Race maps** (later): a sixth step, or a tab on the place, since they reference `placeId`.

## Suggested order to build it

1. Places list as the home page, using the existing `/api/places` data.
2. Place page with the step bar, moving the existing POI panel sections into the steps as they are.
3. Photos with automatic coverage check and the selected row used for the build.
4. Build summary and Advanced; Building progress.
5. Release with the licence checklist.
6. Area drawing tools, one at a time, as those to-do items are done.
7. Sources drawer and Storage page last: they are used rarely.
