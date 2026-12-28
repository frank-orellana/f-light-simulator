# To do: Maps

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Maps and content. Finished items go to [DONE.md](../others/DONE.md).

- [ ] Terrain meshing at load (0.35 s for Marshfield on desktop):
      - [ ] Measure it on phones first.
      - [ ] If slow: Option 2 (pre-built meshes in the file) or a Web Worker.
- [ ] Terrain data:
      - [ ] USGS 3DEP 1 m lidar for US maps.
      - [ ] Copernicus GLO-30 elsewhere.
- [ ] Shadows on High, now that the scenery's are kept (`sceneryShade.ts`):
      - [ ] Measure them on phones.
      - [ ] Measure them on the Quest 3.
      - [ ] If they are as cheap there as on desktop, give Medium the scenery's shadows too,
        perhaps without the 4096 map (it takes 80 MB, the three 120).
- [ ] World terrain:
      - [ ] Host the tiles (R2 behind the CDN).
      - [ ] Bake more of the world.
      - [ ] The ground can shift a little when a tile turns into its children (physics stands
        on the shown tile).
- [ ] Plymouth (PYM) and Boston Logan (BOS) as maps: world tiles are baked 10 km around each
      (geodata: `pnpm world-terrain 41.909,-70.729 10` and `42.363,-71.006 10`, not in the bootstrap).
      - [ ] Plymouth map.
      - [ ] Boston Logan map.
      - [ ] Flying between them from Marshfield: a wider worldReach (22 and 41 km away).
      - [ ] For Boston, the physics floating origin.
- [ ] Starting points (`core/starts.ts`):
      - [ ] Full-size helicopters anywhere, not only at the named places: Frank is still thinking.
- [ ] The National Mall (Frank's report 1226-VCYSM, open until this is done; how it stands: [SIGHTS.md](../SIGHTS.md), The National Mall). Not
      released to any store before Frank has looked. Under 15 MB packaged (10.5 now), no dearer than downtown Boston on a phone.
      - [ ] Too dear on the S21 (28 December, High, 120 Hz: 65 to 88 fps, downtown Boston 94; [PERFORMANCE.md](../PERFORMANCE.md), "National Mall").
        First find what takes the time: from the air is the slowest and has the fewest draws, so it is not only those. The map's trees are 55 of
        116 draws at the Monument (impostors and billboards, a draw a tile), but today's trees will be replaced. On the Blackview it holds 53 to 59 fps.
      - [ ] Measure it on the kPad and the Quest. The ground in shared buffers is not measured by itself on phones, on any map.
      - [ ] The pools' edges, the paths.
      - [ ] The other copies of the repo have the old memorials, Capitol, White House and Potomac bridges (one that did this
        before the Capitol was made does it once more: that, the White House and the World War II Memorial are in `4685` `6267` and `6268.bin`, `4687/6268.bin`): there delete these in `apps/tools/geodata/data/places/tiles/city/14`:
        `4684` and `4685` `6267` to `6270.bin`, `4686/6268.bin`, `4687` `6266` to `6269.bin`, `4688` `6268` and `6269.bin`; then in `apps/tools/geodata`
        `node src/cityTiles.ts 38.8893,-77.0362 6` (a minute), `pnpm build-place national-mall` and `pnpm build-place kdca`.
      - [ ] Frank's second look (1228-VNXMP, low priority): the White House, the Capitol and the World War II
            Memorial are made by hand now (the report's four photos show people: for reference only, never into the repo).
            Fly it again: those three, the water's new colours, the bridge's road, the columns inside the memorial.
- [ ] GPS support: start at the closest airport (2026-12-18, Frank).
- [ ] A Japanese garden and a minigolf course (Frank's idea, 2026-12-22). Their models are ready, as sets of the
      model catalogue (MODELS.md, "The catalogue" and "Minigolf pieces"); none is on a map yet.
      - [ ] Frank looks at the models first, in person.
      - [ ] Pick the ground: a map of their own, or a corner of one there is.
      - [ ] The minigolf: a course for the whoop and the racer, through the windmill, the tunnel and the castle.
- [ ] Fantasy map: floating mountains.
- [ ] El Salvador, possibly with my own drone footage as imagery.
- [ ] Global data, not only US:
      - [ ] OurAirports (runways).
      - [ ] ESA WorldCover (land cover and trees).
      - [ ] Copernicus DEM (height).
      - [ ] Overture Maps (buildings).
- [ ] Map workflow: how to build custom maps (Blender, glTF, height maps?), loaded from files
      into the `FieldMap` shape.
- [ ] Map editor (RACING.md, "Map editor"); shares the track builder's selection, gizmos and
      undo:
      - [ ] Model files and the model editor (MODELS.md, "Plan"):
            - [ ] 4. Agent tools (MCP): built (MODELS.md, "Working with an agent"). Frank tries them on a model made together; then decide whether to go on.
            - [ ] Editor: a design round for the panels (Frank asked, 2026-12-22), once more models are made in it.
            - [ ] 6. More models: stickers, painting. 177 are in (MODELS.md, Plan): Frank picks which to improve
                  and where they go on the maps (a playground, the kart circuit, the airfield, an indoor map).
      - [ ] 3D from the start (Frank, 2026-12-21; RACING.md, "Requirements from Frank"): roads,
            decks and level snapping are in. Left: a road's kerbs and other objects beside it
            moving with it.
      - [ ] Models from outside sources whose licence allows a commercial game (CC0, or CC BY
            with a credits screen), each with its source and licence recorded.
      - [ ] Real circuits from OpenStreetMap (`highway=raceway`) through the geodata tool.
- [ ] Indoor maps (RACING.md, "Indoor maps"):
      - [ ] Floor, walls and ceiling.
      - [ ] Their own lights.
      - [ ] The room as the flying area, and in a race the whole world (RACING.md, "The race
            area"): an opening out of the room starts the countdown.
      - [ ] Backdrops outside windows and open doors: low-quality trees, mountains far off, a
            sky; drawn cheaply, not solid.
      - [ ] Whoop tracks first.
- [ ] Race areas: a race draws only the world near its course, ending in haze (DECISIONS.md, Maps
      and content, "Races have a limited world"; RACING.md, "The race area"):
      - [ ] Setting the race radius, the fly area polygon and the countdown override in the track builder (the
            track file, its parser and check have them: core `race/track.ts`, `race/area.ts`).
      - [ ] The race in the game hands its fly area to `FlightSession.raceArea` (the countdown is in core and
            tested) with the countdown for the aircraft flown (`outsideCountdown`), and shows it.
      - [ ] Frank: tune the countdown lengths (core `OUTSIDE_COUNTDOWN`) after flying the town karting race and the
            Marshfield pylons, and the tracks' race radii.
      - [ ] Track builder: draw the area's edge and list the new problems.
      - [ ] Drawing: the haze at the area's edge, and nothing loaded or drawn past it (terrain,
            imagery, buildings, trees, world tiles, hills).
      - [ ] Graphics inside a race: view distance from the haze and more detail near the eye
            (todo/screen.md, Graphics presets); a race scene in `pnpm bench`.
      - [ ] Race packages that carry only the area (todo/geodata.md, Places bundled per build).
- [ ] Test field: more reference objects (buildings, hangar; the town airfield has a windsock) once textures and
      models are in; measure each with the `performance` reports.

## Ground close up

Grass, dirt and paving show close up (`render/groundDetail.ts`: one picture, a pattern per colour
channel, over the ground's colour). Cost by device: PERFORMANCE.md, "Ground detail". Next, in order:
- [ ] Paint surfaces in the track builder (dirt, gravel, worn grass, mud) as polygons saved with the map,
      and let the wheels feel them: the ground is one kind of surface everywhere but on structures.
- [ ] Real places: choose the pattern by the land cover geodata has, not by the photo's colour. The streamed
      world tiles (`worldTerrain.ts`) and the painted runways (`runwayOverlay.ts`) have no detail yet.
- [ ] High and Ultra: relief that catches the sun (a normal map).
- [ ] Ultra: a ring of real grass blades round the RC pilot (TREES.md). Last: it costs most for what it shows.
