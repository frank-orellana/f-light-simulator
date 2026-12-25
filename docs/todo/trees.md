# To do: Trees and vegetation

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Rendering and performance. Finished items go to [DONE.md](../others/DONE.md).

The plan is TREES.md; steps in its order.
- [ ] Distant trees flicker as the head turns, uncomfortable in VR (Frank, 25 December 2026; it was there before the batches, which add none).
      Two causes: leaves cut out pixel by pixel, and mostly the dots that the farthest trees fade out through (`distanceFade.ts`), fixed to the
      screen and so different in each eye. Not the depth's precision. Tried on the local branch `leaf-edges`: both smoothed by the
      antialiasing that is there (alpha to coverage), the trees' models and pictures untouched. High, pixels that jump between frames as the view turns
      by less than one: runway 10,660 to 7,881, from above 12,189 to 7,408. Cost in fps: none on the Quest in VR and the Blackview (Low); kPad woods 44.0 to 41.0 (Low),
      18.8 to 17.9 (Medium); S21 High woods 35.0 to 32.9 (one turn). So for VR first. Open: Frank's look in the headset; antialiasing off must keep the old way.
- [ ] The Blender tree set (PERFORMANCE.md, "The Blender tree set"): better looking and up to twice as
      fast as the game's on phones.
      On hold: the user finds them better from afar but awful up close (17 December 2026). The game
      keeps its own trees till then.
      - [ ] Try a mix: Blender's pictures from afar, and near the camera real models of the same Blender
        trees, so the shape does not change where one takes over. The models deleted on 17 December looked
        good up close (code: d26d7f5, `dev/reviewTrees.ts`; models: `../data/trees/review/*/rect1.glb`)
        but were drawn to a distance, so a wood had hundreds. Draw only the nearest few, the first two or
        three rows (say 10 to 20 trees, by count), with the leaves' short program (`TreeLook`), and measure
        on the kPad: 35 m of them halved it, before that program.
      - [ ] Or the game's own leaf clusters near and Blender's pictures beyond: cheaper to try, but the tree
        changes shape at the hand-over.
      - [ ] If chosen: make it the game's only set, and delete what it replaces and the `tree_set` switch.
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
- [ ] `render/vegetation.ts` out of `field.ts`:
      - [ ] Build the buffers in a Web Worker.
- [ ] Wind sway (in on High and Ultra): follow the session's wind once the scenery is given it (a
      fixed breeze now).
- [ ] Autumn atlas.
- [ ] Winter (bare branches) *(maybe)*.
- [ ] Trees beyond a map's square:
      - [ ] On the world tiles (`worldTiles` `z/x/y` grid, per-tile local origins for float32
        precision): impostors only, sparser, driven by land cover.
- [ ] Bushes and hedgerows near POIs *(maybe)*.
