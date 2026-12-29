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
      - [ ] Is medium of the four Blender trees (1,678 to 3,262 triangles) too heavy near the camera? Their wood keeps every ring.
- [ ] **Polish and optimize the remaining forest trees** (art/model pass; recipe: `docs/MODELS.md`, "Polishing a forest tree";
      reference: `spreadingOakCopy` at 168 / 476 / 804 / 1,140 tris, ~8.2 cards deep in high/ultra, 256×256 bark).
      - [ ] Promote `spreadingOakCopy` over `spreadingOak` once Frank confirms it (and delete the copy).
      - [ ] Polish and optimize `mapleTree` (first tree for the forest benchmark above), `birchTree`, `cedarTree`, `forestBush`.
      - [ ] Polish and optimize `blackOak`, `cambridgeOak`, `whitePine`, `tallWhitePine` (simplify wood rings so medium isn't heavy, add `woodLow`).
- [ ] **Forest tree GPU and mesh optimizations** (engine/builder pass for the coding agent):
      - [ ] Omit hidden `tube` end-caps in `packages/core/src/model/mesh.ts` where ends sit buried inside a parent limb or below `y = 0` (~60–80 invisible tris saved per tree).
      - [ ] Compress model/forest leaf and bark textures with KTX2 (ASTC/BC7) in the asset build so VRAM and bandwidth stay 4–8× smaller on phones and Quest.
      - [ ] Share one broadleaf leaf atlas, one conifer needle atlas, and one 256×256 bark texture across forest species so instanced tiles batch into minimal draw calls.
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
