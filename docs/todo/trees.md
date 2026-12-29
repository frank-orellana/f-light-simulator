# To do: Trees and vegetation

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Rendering and performance. Finished items go to [DONE.md](../others/DONE.md).

**The rule for all of this file** (Frank, 2026-12-29): only work that serves any tree we may come up with. Any tree, Blender's
too, may change or be gone tomorrow. All other tree work is stopped ([DECISIONS.md](../DECISIONS.md), Rendering and performance, has the test).

- [ ] **THIS WEEK: the forests drawn from the model editor's trees** (Frank, 2026-12-29). Each tree model gives every
      distance: near, its ultra, high or medium by preset; then its low; far, a picture made from it.
      - **The far pictures are a level below low that nobody models.** Low is 270 to 480 triangles, so 10,000 far trees
        would be 3 to 5 million; an eight-sided picture is 6 triangles, 60,000 in all.
      - **Made by the model build, not the geodata builder:** they depend on the tree alone, so a changed tree must not
        mean building every map again. Geodata says which tree stands where, and how big. The model format should not need to change.
      - **Photographed from high, not low:** a picture costs the same to draw either way. Low keeps the crown's outline,
        so the change from one to the other should show little.
      - **One image file a tree, several views in it,** with the crown from above and a normal map for the sun, as today's
        have (`apps/web/public/trees`), so that most of the code that draws them can stay.

      - **For any tree in the model library:** nothing in it knows a tree by name, and swapping or changing a tree is one
        command. The maple is only the first to try it with; a pine, which differs most, is the second.

      Steps:
      - [ ] A baseline of today's trees on each device (PERFORMANCE.md, "A baseline before a big change").
      - [ ] The pictures of one tree, `mapleTree`, from the model build.
      - [ ] A forest of it in the game, beside today's trees: `pnpm bench` on the kPad, the S21 Ultra and the Quest 3.
      - [ ] Answer the open questions below, and Frank looks at it near and far.
      - [ ] The other trees, and what is solid (`core/src/trees.ts` reads `data/trees.json`) from the model files.

      Open questions:
      - [ ] **What is drawn in the middle distance?** Today crossed billboards, far cheaper than low. Is low light enough there on
        phones and the Quest? If not, the pictures start closer, where they are easier to spot, or a cheaper level goes between.
      - [ ] At what distance does each level take over, by preset?
      - [ ] How many views does a picture need, and how large, before it looks flat or wrong from the air? Today: 6 sides, and the crown.
      - [ ] What draws the pictures in the build? It has no renderer of its own; the model editor's (Babylon in a browser)
        already makes the catalogue's pictures.
      - [ ] Are autumn's leaves a tint over the same picture, or a picture of their own?
- [ ] **Forest tree GPU and mesh optimizations** (engine/builder pass for the coding agent):
      - [ ] Compressed leaf and bark textures: not now. All the models' pictures are 8.7 MB of memory together (2026-12-29), and KTX2 files are
            larger than JPEG (PERFORMANCE.md, Ground photos). Look again if they pass some 50 MB, or for the tree sets' far pictures.
      - [ ] Share one broadleaf leaf atlas across forest species so instanced tiles batch into minimal draw calls: the two Blender oaks
            still have `oakSpray.png`, the others `leafClumps.png`. (One needle atlas and one 256×256 bark: done.)
- [ ] **IMPORTANT: remove all code of the old trees** (Frank, 2026-12-29). If the model editor's trees work out in the
      game, they are its only trees: `tube`s and `foliage` in `packages/core/src/data/models` (TREES.md, "In the model
      library"). Until then build nothing new on what is listed here. In this order:
      - [ ] First, the item above, whole: measured on the devices against today's trees, and Frank says yes to the change.
      - [ ] Then delete how the old ones are made: in `apps/tools/asset-pipeline`, `models/trees.py`, `trees.ts`,
        `tree_views.py`, `forestTrees.ts` (it would write over the new trees) and all of `tree-review/`, with their
        scripts in `package.json`. `treeOutlines.ts` only if the new far pictures don't use it.
      - [ ] And how they are drawn: the old kinds, near models and leaf clusters in `render/vegetation.ts`, the
        `tree_set` switch (`dev/treeSet.ts`, `PoiPreviewHud.vue`, `e2e/game.ts`), `trees.html` with
        `dev/treeViewer.ts`, `apps/web/public/trees/`, `core/src/data/trees.json`, and `GAME_KINDS` in the track
        builder's `forestTrees.ts`.
      - [ ] Keep what is not about how a tree looks: where trees stand (`trees.bin`, `core/src/worldTrees.ts`,
        geodata), and tiles, batches, fading and shadows.
      - [ ] Clean TREES.md, TOOLS.md, PERFORMANCE.md and DECISIONS.md of the old trees.

The plan is TREES.md; steps in its order.

Stopped on 2026-12-29 and taken off this list (in git before that day): the Blender tree set and its mixes, the species family of
`trees.py`, and trees modelled by hand in Blender. Their code goes with the old trees, above.

- [ ] Tree sets (TREES.md, "Tree sets"): the nearest few trees are models, the rest pictures of the same models, so
      the shape does not change where one takes over. Made from any models by `pnpm tree-set`: which trees they are is
      still open (Frank, 2026-12-28). The first set, Blender's pictures only, was better from afar but awful up close
      (Frank, 2026-12-17). Built, not measured:
      - [ ] Frank looks at both sets: `?tree_set=blender-models`, `?tree_set=game-models`.
      - [ ] Measure both against today's trees on every device, in the woods, at the presets it uses; then set
        the limits (`LIMITS`, `models/treeSet.ts`) and how many are near (`NEAREST`, `render/vegetation.ts`) from that.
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
- [ ] Marked areas (airfields, places of interest) for the near trees (TREES.md, "The trees now").
- [ ] `render/vegetation.ts` out of `field.ts`:
      - [ ] Build the buffers in a Web Worker.
- [ ] Wind sway (in on High and Ultra): follow the session's wind once the scenery is given it (a
      fixed breeze now).
- [ ] Autumn, for any tree: see the open questions above.
- [ ] Winter (bare branches), for any tree *(maybe)*.
- [ ] Trees beyond a map's square:
      - [ ] On the world tiles (`worldTiles` `z/x/y` grid, per-tile local origins for float32
        precision): impostors only, sparser, driven by land cover.
- [ ] Bushes and hedgerows near POIs *(maybe)*.
