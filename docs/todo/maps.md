# To do: Maps

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Maps and content. Finished items go to [DONE.md](../others/DONE.md).

- [ ] A place's own terrain tile whose request fails once is not asked for again: `fetchTerrainTile` (`apps/web/src/render/worldTerrain.ts`)
      takes the shared tile without a word, and its heights differ (tile 10/292/391 over the National Mall: 0.56 m on average,
      104 m at one point; 11,292 indices instead of 12,036). Seen once in seven loads; blocking the request shows it every time.
      - [ ] Ask once more before taking the shared tile, and log it.
      - [ ] Find out why the two files differ by 104 m at that point.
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
      - [ ] Too dear on the S21 (28 December, High, 120 Hz: 63 to 92 fps, 52 low over the pool, downtown Boston 94; [PERFORMANCE.md](../PERFORMANCE.md), "National Mall").
        It is the pixels: from the air the trees, nearly all of it the far impostors, are 8 ms of a frame, the ground 6.5, the buildings 1. Today's trees will be
        replaced; what replaces them has to draw fewer pixels over one another. Not explained: the shadows at the Lincoln Memorial (3 ms of `work`, no redraws),
        nor why flying along the Mall is slower than most still views on phones: `mallFlight`, S21 57 fps, Blackview 33.
      - [ ] Measure the kPad again: its USB dropped in three runs of 28 December, its cable or port may be bad.
      - [ ] The ground in shared buffers is not measured by itself on phones, on any map.
      - [ ] The paths.
      - [ ] A sharper photo at the Lincoln Memorial, the Jefferson Memorial and west of the Capitol. Estimated from tile counts, not built: 0.12 m a pixel is about 2.5, 1.6-2.2
            and 1.4 MB, together 16.5 MB with the rest, over the 15; Lincoln at 0.12 and the other two at 0.23 about 14.3.
      - [ ] Later: a better statue of Lincoln. The one of shapes stays for now (Frank, 2026-12-30): fine from the air, coarse from near. Face, hands and folds need a mesh of a
            few thousand triangles, our own or a scan (only one from outside needs a licence that allows it), and geodata handing the mesh's pieces to
            `modelMeshes` (without them a mesh part comes out as its box).
      - [ ] The Castle and the museums look like offices: shapes of their own, and walls that differ (big buildings with no record of their colour all get
            nearly the same pale grey, `cityWalls.ts`). The most work of these.
      - [ ] Hide the drawn streets where the photo is sharp: they lie over it as patches, their dashes beside the photo's. Where the photo is poor it would be a blur.
      - [ ] Frank decides: walls in the shade are dark, on every map alike (Boston too; it is the light, not the Mall's data). A brighter `groundColor` in
            `sun.ts` (0.5 -> 0.9) would take them from 0.32 to about 0.40, by calculation; it changes all maps.
      - [ ] The other copies of the repo have the old memorials, Capitol, White House and Potomac bridges (one that did this
        before the Capitol was made does it once more: that, the White House and the World War II Memorial are in `4685` `6267` and `6268.bin`, `4687/6268.bin`): there delete these in `apps/tools/geodata/data/places/tiles/city/14`:
        `4684` and `4685` `6267` to `6270.bin`, `4686/6268.bin`, `4687` `6266` to `6269.bin`, `4688` `6268` and `6269.bin`; then in `apps/tools/geodata`
        `node src/cityTiles.ts 38.8893,-77.0362 6` (a minute), `pnpm places build national-mall` and `pnpm places build kdca`.
      - [ ] Frank's second look (1228-VNXMP, low priority): the White House, the Capitol and the World War II
            Memorial are made by hand now (the report's four photos show people: for reference only, never into the repo).
            Fly it again: those three, the water's new colours, the bridge's road, the columns inside the memorial.
- [ ] Bridges (what `check-bridges` and the pictures show; [AIRPORTS.md](../AIRPORTS.md), "Under bridges"):
      - [ ] One leg of a pier of the Tobin's city ramps ends 2.7 to 5.6 m over the ground (42.38194, -71.05049): down to the ground.
      - [ ] The library's San Francisco bridges have small faults, seen by nobody in flight yet. The Bay Bridge's eastern viaduct: 41 slivers "no top",
            0.5 to 2.4 m² each, all along its ramp down to Oakland (37.8188,-122.3504 to 37.8220,-122.3288). The Golden Gate: "solid air" of 5 m³, 68 to 74 m up,
            at both ends (37.82548,-122.47933 and 37.81400,-122.47799).
      - [ ] The easternmost of the 14th Street bridges in Washington, the railway's (Long Bridge), has a jagged, stepped deck from near; the real one is level.
      - [ ] Landmarks made by hand that are under 60 m tall and 110 m long (the Jefferson Memorial) go past 2.6 km on High, 1.6 km on Medium, as any
            house does: a mark in the tile would keep them in the skyline, as bridges are (`isLandmark` in `cityModels.ts`).
      - [ ] Asking what is solid costs more where bridges are dense since bars and cracks count right. City tile 4957/6059 (the Zakim), on the PC: in and round
            its bridges 10 -> 13 µs a question on average, the dearest 0.5 -> 1.0 ms. Not measured on a phone.
- [ ] Cities, faster on tablets with the same picture: a building's faces share their corners. About 1.5 fps of 28 downtown San Francisco (kPad, High), a small rewrite of the
      walls' shader ([PERFORMANCE.md](../PERFORMANCE.md), "What downtown San Francisco costs the kPad on High"). Low priority.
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
- [ ] Track builder: after a lost graphics context (a phone that slept, a driver that restarted) the ground and the photos stay
      gone till its page is reloaded: Babylon's restore cannot make them again. Build its view anew, as the game does
      (PERFORMANCE.md, "A lost graphics context").
- [ ] Test field: more reference objects (buildings, hangar; the town airfield has a windsock) once textures and
      models are in; measure each with the `performance` reports.

- [ ] Grand Canyon (SIGHTS.md, "The Grand Canyon"), before it is published:
      - [ ] Where a cliff crosses the map's side, the world's coarser ground beside it ends without a skirt: a few pixels of sky, 9 km from the start (`tileMesh` in `render/worldTerrain.ts`).
      - [ ] Fewer triangles round packaged sharp photos: the ground there is 4 m apart, also where it is level and the heights are 10 m apart (geodata `terrain.ts`).
      - [ ] Take the 2019 photos from the USGS (free) or AWS (an account, likely cents) instead of Planetary Computer, whose terms leave publishing open: Frank decides (SIGHTS.md, "Choosing a photo's year").
- [ ] Monument Valley (SIGHTS.md, "Monument Valley"), before it is published:
      - [ ] Its photos (Utah 2011, Arizona 2017) from the USGS or AWS, as for the Grand Canyon.
- [ ] Hoover Dam (SIGHTS.md, "Hoover Dam"), before it is published:
      - [ ] Still soft or plain up close: the photo on the steep slopes by the dam's ends, the brown visitor centre, the asphalt on the crest.
      - [ ] Small teeth left: low on the dam's Arizona edge, and along the ledges and the road's edge by the car park (the finer ground on steep parts).
      - [ ] Compare heights as for Monument Valley.
      - [ ] Measure it on phones. On Frank's PC it costs about what Boston does.
      - [ ] It loads slowly: 32 s on High and 84 s on Ultra in `pnpm bench` (processor 4x slower), its tiles already made. Washington took 60 s on High.
      - [ ] The spillways as shapes.
      - [ ] Its photos from the USGS or AWS, as for the Grand Canyon.
- [ ] Landmarks as models of the library, so that they are edited in the model editor (Frank, 2026-12-30). What is designed by hand becomes a model; what is computed from a city's data or scans
      (ordinary buildings, bridges and terminals) stays computed; race gates, training markers and cockpit gauges stay in code. Compare pictures and triangles before each one is replaced. In this order:
- [ ] Streets have no surface (OpenStreetMap's `surface`): dirt roads, such as Monument Valley's drive, are drawn as asphalt on Medium and up.
- [ ] Dashes one pixel high on taxiways and aprons seen at a grazing angle, along the edges of the ground's blocks (Boston Logan, south
      apron; some 0.3 % of the paving's pixels, and they move with the camera). It is the ground's skirts (core `terrainMesh.ts`): without
      them none are left. They hang upright, so the slope part of the ground's depth offset hardly moves them, while the paving's moves it far
      back. Possible fix: top corners of their own for the skirts, marked, and set back in `GroundOffset`'s shader; see to it that no cracks
      open. Not less slope for the paving: it would cover the runways.
- [ ] Air that is solid by landmarks from outside, 1 m and more from anything one sees (`ceilings` in geodata's `place/outsideMesh.ts`; points
      in the air tried at random): Boston City Hall under its overhangs (223 of 20,208), American Indian museum under its ledges (134 of 17,269), African
      American History museum behind its lattice and under its porch (85 of 13,690), Supreme Court between columns and wall (57 of 16,532).
      Pieces (`PIECE`) of 4 m instead of 8 halve it, but the American Indian museum then has 21,000 triangles instead of 9,800: left so for now.
      `check-bridges` warns of another kind: a roof's edge, a cornice or a terrace that has a top and no underside in the model, so the air under it
      is solid, mostly within 1 m of the wall: 40 on the Mall and 28 in Boston, most of it at the State House (415 m² of edges). At Fenway Park
      five are farther than 2 m from a wall (some 50 m², under the stands).
- [ ] A helipad on a pier is laid on the water below it, not on the deck: Boston, (-3611, 640) on kbos (`render/worldAeroways.ts`).
- [ ] The first parked airliners take 26 to 41 ms in one frame, and the first taxiway signs 15 (kbos, desktop, High; `render/parkedAirliners.ts`,
      `taxiwaySigns.ts`): they are made as the first tile with some comes near. Make them at load, or in steps.
- [ ] Steep walls, what is left: a shadow longer than 60 m from a wall's foot stays (geodata `photoWalls.ts`); upright rock has no thin layers, as neither the photo from above nor the heights show them; and Monument Valley south of 37.0 (the Mittens, Merrick Butte) waits for the USGS's 1 m heights of Arizona there.
- [ ] Distant mountains seen from close by, far from the field, hang in the air with a sharp end: Lake Tahoe, 31 km north of ktvl's runway, looking north-east (`render/farMountains.ts`: a sector's edge, and its foot faded).
- [ ] Free the photo tiles' textures once the windows round the camera are painted (`letGo` in `render/worldTerrain.ts` keeps those): some 40 MB (29 tiles of 1.4 MB, computed, not measured). Painting a window again then decodes its tiles again.

## Ground close up

Grass, dirt and paving show close up (`render/groundDetail.ts`: one picture, a pattern per colour
channel, over the ground's colour). Cost by device: PERFORMANCE.md, "Ground detail". Next, in order:
- [ ] Paint surfaces in the track builder (dirt, gravel, worn grass, mud) as polygons saved with the map,
      and let the wheels feel them: the ground is one kind of surface everywhere but on structures.
- [ ] The painted runways (`runwayOverlay.ts`) have no detail yet.
      (Lawns get the grass pattern by the map: their photo is made green, `photoLawns.ts`.)
- [ ] Ponds that are drained in winter (Boston's Public Garden) are dry ground: the map calls them `intermittent`,
      which `isWater` (geodata `treeClearings.ts`) leaves out for deserts' sake. In a park they should have water.
- [ ] High and Ultra: relief that catches the sun (a normal map).
- [ ] Grass past 10 m from an RC pilot's eye (nearer, the blades of `groundDetail.ts` show; from 2 m up they blur away there, and its 13 m
      pattern at about 25 m). If its hues are not enough: a third read of the same picture, some 45 m wide, for clumps and mowing from 20 to 60 m,
      High and Ultra only: no memory, an estimated 0.3-1.5 ms on the S21 Ultra and kPad (two reads: 0.6-3). Not a grass picture in colour: 1.4 MB and a read
      more, for blades that cannot show past 10 m. Not real blades round the pilot (TREES.md): what is drawn over one another costs most; not measured.
