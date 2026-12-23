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
- [ ] GPS support: start at the closest airport, or spawn anywhere (2026-12-18, Frank).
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
      - [ ] Model files and the model editor (MODELS.md, "Plan"; steps 1 to 3 and 5 are done):
            - [ ] 4. Agent tools (MCP), tried on a model made together. Then decide whether to go on.
            - [ ] Editor: open a model from an object on the map; an aircraft beside it for scale.
            - [ ] Editor: a design round for the panels (Frank asked, 2026-12-22), once more models are made in it.
            - [ ] 6. More models: stickers, painting. 177 are in (MODELS.md, Plan): Frank picks which to improve
                  and where they go on the maps (a playground, the kart circuit, the airfield, an indoor map).
      - [ ] 3D from the start (Frank, 2026-12-21; RACING.md, "Requirements from Frank"):
            road pieces (kart and car circuits) as centrelines with a height and bank per
            point, decks with an underside (the karting circuit's overpass), placing snapped to
            the surface at that level. Done, with making them in the editor (done/2026-12.md).
            Left: a whole road moved at once, or from the map to a race.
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
      - [ ] The race radius per track (25 to 500 m), in the track file: its parser and check, and
            setting it in the track builder.
      - [ ] Core: the race area from the race line and the radius, with tests of what is in and out.
      - [ ] The fly area polygon (inside the haze or along it, drawn by hand or by an agent to the
            track's shape and size): where it is kept, its parser and check, and drawing it in
            the track builder.
      - [ ] The countdown: leaving the polygon starts it, coming back stops it, and at zero the
            track's crash rule restarts the pilot (race runner and `FlightSession`), tested. The
            haze itself does nothing.
      - [ ] Countdown lengths: a default per kind of aircraft (starting values: drones 5 s, RC
            helicopters 10 s, RC planes 15 s, helicopters 30 s, airplanes 45 s), with an override
            per race track.
            - [ ] Frank: tune them after flying the town karting race and the Marshfield pylons.
      - [ ] Track checker: `outsideRaceArea` and the run-up warning (RACING.md, "Track checker").
      - [ ] Track builder: draw the area's edge and list the new problems.
      - [ ] Drawing: the haze at the area's edge, and nothing loaded or drawn past it (terrain,
            imagery, buildings, trees, world tiles, hills).
      - [ ] Graphics inside a race: view distance from the haze and more detail near the eye
            (todo/screen.md, Graphics presets); a race scene in `pnpm bench`.
      - [ ] Race packages that carry only the area (todo/geodata.md, Places bundled per build).
      - [ ] With the radius field: set the existing tracks' radii (Frank, 2026-12-23): town
            karting about 50 m, town strip loop 150 m, Marshfield Tree-line pylons 300 m. Frank
            tunes them after flying them.
- [ ] Test field: more reference objects (buildings, hangar; the town airfield has a windsock) once textures and
      models are in; measure each with the `performance` reports.

## Ground close up

Grass, dirt and paving show close up (2026-12-23, `render/groundDetail.ts`): one picture, a pattern
per colour channel, over the colour the ground has anyway. Suggested next, in this order:
- [ ] Measure it on the S21 and the Quest 3 (in VR; its room needs light, or tracking stops). Done on the
      Blackview, 2026-12-23, Low, 720×360, 3 runs each in turns: adding the detail changed no frame rate. The
      13 m pattern that keeps dry ground from looking smooth in the chase view, with 2× slant filtering: ground
      37.5 → 37.2 fps, chase 54.3 → 52.9 (about 4 ms more to draw), flight 55.3 → 55.4.
- [ ] Paint surfaces in the track builder (dirt, gravel, worn grass, mud) as polygons saved with the map,
      and let the wheels feel them: the ground is one kind of surface everywhere but on structures.
- [ ] Real places: choose the pattern by the land cover geodata has, not by the photo's colour. The streamed
      world tiles (`worldTerrain.ts`) and the painted runways (`runwayOverlay.ts`) have no detail yet.
- [ ] High and Ultra: relief that catches the sun (a normal map).
- [ ] Ultra: a ring of real grass blades round the RC pilot (TREES.md). Last: it costs most for what it shows.
