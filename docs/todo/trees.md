# To do: Trees and vegetation

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Rendering and performance. Finished items go to [DONE.md](../others/DONE.md).

- [ ] **IMPORTANT: remove all code of the old trees** (Frank, 2026-12-29). If the model editor's trees work out in the
      game, they are its only trees: `tube`s and `foliage` in `packages/core/src/data/models` (TREES.md, "In the model
      library"). Until then build nothing new on what is listed here. In this order:
      - [ ] First, the forests drawn from the editor's trees: their far pictures (billboards, impostors), and what is
        solid (`core/src/trees.ts` reads `data/trees.json`), made from the model files. Measured with `pnpm bench`
        on the devices against today's trees, and Frank says yes to the change.
      - [ ] Then delete how the old ones are made: in `apps/tools/asset-pipeline`, `models/trees.py`, `trees.ts`,
        `tree_views.py`, `forestTrees.ts` (it would write over the new trees) and all of `tree-review/`, with their
        scripts in `package.json`. `treeOutlines.ts` only if the new far pictures don't use it.
      - [ ] And how they are drawn: the old kinds, near models and leaf clusters in `render/vegetation.ts`, the
        `tree_set` switch (`dev/treeSet.ts`, `PoiPreviewHud.vue`, `e2e/game.ts`), `trees.html` with
        `dev/treeViewer.ts`, `apps/web/public/trees/`, `core/src/data/trees.json`, and `GAME_KINDS` in the track
        builder's `forestTrees.ts`.
      - [ ] Keep what is not about how a tree looks: where trees stand (`trees.bin`, `core/src/worldTrees.ts`,
        geodata), and tiles, batches, fading and shadows.
      - [ ] Take out the items below that this makes pointless (the Blender set, `trees.py`'s species, trees by hand
        in Blender), and clean TREES.md, TOOLS.md, PERFORMANCE.md and DECISIONS.md of the old trees.

The plan is TREES.md; steps in its order.
- [ ] The Blender tree set (PERFORMANCE.md, "The Blender tree set"): better looking and up to twice as
      fast as the game's on phones.
      On hold: Frank finds them better from afar but awful up close (2026-12-17); the game keeps its own.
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
- [ ] Distant trees still sparkle a little in VR with "Steady distant trees" on, though much better than before
      (Frank, Quest 3, 2026-12-25). For when the trees are improved; causes and what was done: PERFORMANCE.md,
      "Distant trees that flicker".
- [ ] Measure trees: fixed camera spots, a baseline per preset, on each device:
      - [ ] A desktop.
      - [ ] Quest 3.
- [ ] Smaller tree tiles *(maybe)*: only if the baseline shows culling is too coarse.
- [ ] Look at the 8 × 8 tree fade on Low with `pnpm bench`.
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
- [ ] Marked areas (airfields, places of interest) for the near trees (TREES.md, "The trees now").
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
