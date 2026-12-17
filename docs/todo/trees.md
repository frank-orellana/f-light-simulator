# To do: Trees and vegetation

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Rendering and performance. Finished items go to [DONE.md](../others/DONE.md).

The plan is TREES.md; steps in its order.
- [ ] The Blender tree set (PERFORMANCE.md, "The Blender tree set"): better looking and up to twice as
      fast as the game's on phones.
      - [ ] Decide on it; then make it the game's only set, and delete the near trees (`trees.glb`,
        sprigs, crowns, bark), the code that draws them and the `tree_set` switch.
      - [ ] Check that what is solid matches its shapes.
- [ ] Measure trees: fixed camera spots, a baseline per preset, on each device:
      - [ ] A desktop.
      - [ ] Quest 3.
- [ ] Smaller tree tiles *(maybe)*: only if the baseline shows culling is too coarse.
- [ ] Look at the 8 × 8 tree fade on Low with `pnpm bench` (changed 2026-12-16, DONE.md).
- [ ] Tree models (apps/tools/asset-pipeline/models/trees.py, our own Blender script): a species family with
      LOD0 leaf cards, LOD1 and hemi-octahedral impostors; KTX2 atlases; alpha to
      coverage. The oak is built end to end (TREES.md Step 3).
      - [ ] Measure the oak on the devices.
      - [ ] Maple.
      - [ ] Birch.
      - [ ] Red maple.
      - [ ] Pine.
      - [ ] Spruce or cedar.
      - [ ] Scrub.
- [ ] Trees as near clusters, billboards and impostors for every tree (branch tree-lab,
      TREES.md "The trees now"):
      - [ ] Try it and measure it on the devices.
      - [ ] Merge it or drop it.
      - [ ] Marked areas (airfields, places of interest) for the near trees.
- [ ] Trees modelled by hand in Blender, so Low's billboards match what is solid too (TREES.md,
      What is solid):
      - [ ] Model the oak by hand in Blender.
      - [ ] `trees.py` takes the trunk and leaves from a .blend.
      - [ ] `trees.py` makes every level of detail and the solid parts from that one model.
- [ ] Impostors: blend the three nearest views instead of showing the nearest.
- [ ] `render/vegetation.ts` out of `field.ts`:
      - [ ] Build the buffers in a Web Worker.
- [ ] Wind sway on High.
- [ ] Autumn atlas.
- [ ] Winter (bare branches) *(maybe)*.
- [ ] Trees beyond a map's square:
      - [ ] Short-term stopgap: raise `treeReach` in `apps/tools/geodata/src/place/recipes.ts`
        from `1000` m toward `2000–2500` m (within the 15 MB per-airport budget) to match
        `field.ts` High reach.
      - [ ] On the world tiles (`worldTiles` `z/x/y` grid, per-tile local origins for float32
        precision): impostors only, sparser, driven by land cover.
- [ ] Bushes and hedgerows near POIs *(maybe)*.
- [ ] Grass as ground texture detail only.
