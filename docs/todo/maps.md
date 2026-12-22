# To do: Maps

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Maps and content. Finished items go to [DONE.md](../others/DONE.md).

- [ ] Terrain meshing at load (0.35 s for Marshfield on desktop):
      - [ ] Measure it on phones first.
      - [ ] If slow: Option 2 (pre-built meshes in the file) or a Web Worker.
- [ ] Terrain data:
      - [ ] USGS 3DEP 1 m lidar for US maps.
      - [ ] Copernicus GLO-30 elsewhere.
- [ ] Terrain: check the Terrain Tiles attribution wording for each source region.
- [ ] Shadows on High, now that the scenery's are kept (`sceneryShade.ts`):
      - [ ] Measure them on phones.
      - [ ] Measure them on the Quest 3.
      - [ ] If they are as cheap there as on desktop, give Medium the scenery's shadows too,
        perhaps without the 4096 map (it takes 80 MB, the three 120).
- [ ] Shadows: the streamed world's trees and buildings cast none. They could join the kept
      map: add them to the casters and change the version when a tile loads.
- [ ] World terrain:
      - [ ] Faint lines at the map terrain's chunk edges over the sea (skirts showing through).
      - [ ] Host the tiles (R2 behind the CDN).
      - [ ] Bake more of the world.
      - [ ] The ground can shift a little when a tile turns into its children (physics stands
        on the shown tile).
      - [ ] A step of up to 2.7 m where Marshfield's own terrain meets the tiles.
- [ ] Plymouth (PYM) and Boston Logan (BOS) as maps: world tiles are baked 10 km around each
      (geodata: `pnpm world-terrain 41.909,-70.729 10` and `42.363,-71.006 10`, not in the bootstrap).
      - [ ] Plymouth map.
      - [ ] Boston Logan map.
      - [ ] Flying between them from Marshfield: a wider worldReach (22 and 41 km away).
      - [ ] For Boston, the physics floating origin.
- [ ] GPS support: start at the closest airport, or spawn anywhere (2026-12-18, Frank).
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
      - [ ] Draw the objects file's roads and props, and make them solid (the catalogue, the file
            and their boxes are in core `props.ts`).
      - [ ] Fewer collision boxes for a road whose width or bank changes: five stretches can take
            500 boxes and 0.4 s on a desktop. Work them out in the build or a worker, or allow
            more than 5 cm where nothing drives.
      - [ ] Model files and the model editor (MODELS.md, "Plan"; step 1 is done):
            - [ ] 2. `pnpm models` writes their `.glb` files, high and low detail, with textures.
            - [ ] 3. The editor, a mode of the track builder.
            - [ ] 4. Agent tools (MCP), tried on a playground slide. Then decide whether to go on.
            - [ ] 5. The Cadet as a model file, its flight spec measured from it and compared with
                  today's. Importing glTF models as parts.
            - [ ] 6. More models: playground, container, tunnel, ramp, furniture; stickers, painting.
      - [ ] Placing and editing map objects in the editor.
      - [ ] 3D from the start (Frank, 2026-12-21; RACING.md, "Requirements from Frank"):
            road pieces (kart and car circuits) as centrelines with a height and bank per
            point, decks with an underside (the karting circuit's overpass), placing snapped to
            the surface at that level.
      - [ ] Models from outside sources whose licence allows a commercial game (CC0, or CC BY
            with a credits screen), each with its source and licence recorded.
      - [ ] Real circuits from OpenStreetMap (`highway=raceway`) through the geodata tool.
- [ ] Indoor maps (RACING.md, "Indoor maps"):
      - [ ] Floor, walls and ceiling.
      - [ ] Their own lights.
      - [ ] The room as the flying area.
      - [ ] Whoop tracks first.
- [ ] Test field: more reference objects (buildings, hangar; the town airfield has a windsock) once textures and
      models are in; measure each with the `performance` reports.
