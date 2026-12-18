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
2. **A place**, worked through in 5 steps, left to right:

| Step | Question it answers | What the map shows |
|---|---|---|
| Airport | What is this place? Runways, elevation, landmarks (read-only info) | Runways and taxiways |
| Photos | Which aerial imagery? | The selected source, with a compare slider |
| Area | How big, how sharp, what to fix by hand? | Rings, flying area, sharp zones, water, no-tree areas |
| Build | Build it (or rebuild) | What the next build covers vs. the last one |
| Ship | Put it in the app, and in which builds | The built place |

The step bar shows where each step stands (done, current, needs attention) with a one-line summary,
so you can jump straight to the step you need.

**Sources** and **Tile archive** move to a library at the top level. They are reference and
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
| Top tabs "Explore & Build" / "Places & Releases" | Top nav: Places · Sources · Tile archive |
| Sidebar "Built places" box | Places list (home) |
| Step 1 Location (airport search, geocode, lat/lon) | "New place" dialog, one search box |
| Step 2 Imagery + "Check coverage" + "Use" | Place › Photos (auto-check, the selected row is used) |
| Imagery/Terrain/All pills | Gone from Photos; Sources page filters |
| "Show not recommended" checkbox | "N more can't ship · show" row |
| Raw Tile Archive card, "Select tiles" map mode, Saved tile jobs | Tile archive page |
| POI panel: identifiers, runways table, taxiways | Place › Airport |
| Imagery rings & streaming detail | Area › Detail level, and Build › Advanced |
| Flying area editor | Area › Flying area tool |
| Include buildings/trees/water, world tiles, no cache, clean | Build summary and Build › Advanced |
| "Changes from v…" list | "changed" marks in the Build summary |
| Build / Stop / progress | Build screen, then the Building screen |
| Sync to App (Bundle), shippable, sync badges | Place › Ship (licence checklist, three-stage strip) |
| Files, sources & licences, build cache | Build › "Last build" links; Ship › Licences |
| Tile downloads & SQLite assets of a POI | Tile archive page, filtered to the place |
| Nearby landmarks | Place › Airport |
| Show build on map, Preview changes on map | Build › map legend: "What will be built" / "Last build" |
| 3D Preview | Place header: "Open in 3D" |
| Source edit dialog | Sources page side drawer |
| Places manager KPIs, filters, Rebuild outdated / all, Sync all | Places list: attention banner, filters, selection bar |

## Planned work (docs/todo/geodata.md) that fits in this layout

- **POI tiers**: Area › Detail level cards; tier tag on the Places list.
- **Polygons and painted tiles** (`detailPolygons` / `detailTiles`): Area › Extra-sharp zones tool.
- **Water by hand**: Area › Water fixes tool.
- **Manual tree exclusion**: Area › No trees here tool.
- **`bundleIn` per build**: Ship › Ship in (Web, Android, Steam) with each bundle's size.
- **Prod hosting on R2**: Ship › third stage "Online".
- **Custom imagery (drone orthophotos)**: an "Add your own photos" row at the end of Photos.
- **Race maps** (later): a sixth step, or a tab on the place, since they reference `placeId`.

## Suggested order to build it

1. Places list as the home page, using the existing `/api/places` data.
2. Place page with the step bar, moving the existing POI panel sections into the steps as they are.
3. Photos with automatic coverage check and the selected row used for the build.
4. Build summary and Advanced; Building progress.
5. Ship with the licence checklist.
6. Area drawing tools, one at a time, as those to-do items are done.
7. Sources drawer and Tile archive page last: they are used rarely.
