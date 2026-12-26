# History: apps/tools/geodata/design/README.md

Moved out of apps/tools/geodata/design/README.md on 2026-12-26. Not default reading.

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

Every control has a tooltip (`data-tip`, same behaviour as today). The current texts were kept
where they were right, and shortened or rewritten in plain words where they weren't.

- **Plain status, one chip.** Draft · Built with old builder · Newer than the app · Shipped.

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

- **Include intermediate zoom levels** is off by default. Areas and Build share this place
  setting. Enable it to pack all coarser photos through z9 for distant offline views. For z18,
  that adds z17 through z9. It changes neither terrain nor streaming. Update the unique photo
  count and package estimate when toggled. High suggestions at z15, z16 and z18 aim for the
  original ring resolution. Manual zoom choices retain full tile resolution.

The opt-in trial (2026-12-19) supports drawing, tile baking, estimates and package-first loading
through z19. Suggestions are editable snapshots. Live Auto rules and the final single-list
manifest await the performance gate. This reverses two lines of "Two-tier ground imagery" in the
to-do's Decisions (keep stitched rings for one draw call; tile-aligned stitching rejected) and
replaces the "Retire or shrink POI `far.jpg`" item. The quadtree only splits tiles near the camera,
so the number drawn stays small. The decision is in DECISIONS.md (Maps and content); the rings go only
after a bench shows the tiles within their cost, and tiles finer than z15 draw on their z15 ancestor's
heights with few vertices.

show them on the map, read-only. "Edit ↗" opens the track builder at `localhost:5180/?track=<id>`.
"New track here" needs the builder to accept a `?map=<place>` parameter (it doesn't yet).

- **Scenery edits** (implemented): Scenery › Buildings, water, trees. Settings keep the editable outlines and builds bake the results into the three feature files.

## Suggested order to build it

1. Places list as the home page, using the existing `/api/places` data.
2. Place page with the step bar, moving the existing POI panel sections into the steps as they are.
3. Photos with automatic coverage check and the selected row used for the build.
4. Build summary and Advanced; Building progress.
5. Release with the licence checklist.
6. Area drawing tools, one at a time, as those to-do items are done.
7. Sources drawer and Storage page last: they are used rarely.
