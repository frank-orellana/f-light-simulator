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
        have, so that most of the code that draws them can stay.

      - **For any tree in the model library:** nothing in it knows a tree by name, and swapping or changing a tree is one
        command. The maple is only the first to try it with; a pine, which differs most, is the second.

      Steps:
      - [ ] A baseline of today's trees on each device (PERFORMANCE.md, "A baseline before a big change"). Done but for the Quest 3.
      - [ ] A forest of them in the game, beside today's trees: done on the kPad and the S21 Ultra; the Quest 3 is left.
      - [ ] Frank looks at it near and far.

      The open questions, as far as the trial answers them:
      - **The middle distance**: the pictures, straight after the near models. A ring of 40 to 80 low models costs the kPad 3 to 6 ms
        (PERFORMANCE.md, "Tree sets on trial"). Not known for the Quest.
      - **Where each takes over**: near models by count, not distance (32, 64, 256, 256 on Low to Ultra, those where the pilot looks first, within 500 m, and on Low only where the picture has too few pixels); billboards
        become impostors at 200, 300, 400 and 1,200 m (PERFORMANCE.md, "Impostors sooner on Medium"). Ultra was not tried.
        What the woods cost on the Satellite was MSAA, with any trees (26 frames a second with it, 60 without; PERFORMANCE.md, "Antialiasing over the woods"):
        Medium and High have FXAA on computers since then, at 60 there. It does not help the kPad or the S21. Not known: whether other Intel graphics pay as much.
      - **Dotted trees**: every tree in the last 15 % of a level's reach (255-300 m on Medium, 340-400 on High) is half dots, also with the camera
        still. To try: `?tree_dissolve=8`, each tree by itself within 8 m (`render/distanceFade.ts`). In stills few dots are left, on 1 % of the picture
        from high on Medium. Frank to judge it moving, whether trees seem to pop; if good, make it the only way, without the option.
      - **Views**: 6 sides and the crown from above at 256 px, then 8 x 8 views at 96 px. Fewer or smaller were not tried.
      - **What draws them**: Babylon in Chromium, about 25 s a set, no Blender.
      - **Autumn** is a tint over the same grey picture.
      - **Medium near**: the wood is not what costs (it is cut to 1,200 triangles a tree in a set); the layers of leaves seem to be
        (PERFORMANCE.md, the same section).
- [ ] **Forest tree GPU and mesh optimizations** (engine/builder pass for the coding agent):
      - [ ] Compressed leaf and bark textures: not now. All the models' pictures are 8.7 MB of memory together (2026-12-29), and KTX2 files are
            larger than JPEG (PERFORMANCE.md, Ground photos). Look again if they pass some 50 MB, or for the tree sets' far pictures.
      - [ ] Share one broadleaf leaf atlas across forest species so instanced tiles batch into minimal draw calls: the two Blender oaks
            still have `oakSpray.png`, the others `leafClumps.png`. (One needle atlas and one 256×256 bark: done.)
- [ ] **IMPORTANT: remove all code of the old trees** (Frank, 2026-12-29). The game draws the new ones since 2026-12-30; the
      old are drawn only by `?tree_set=old-trees` (TREES.md, "The old trees"). If the model editor's trees work out in the
      game, they are its only trees: `tube`s and `foliage` in `packages/core/src/data/models` (TREES.md, "In the model
      library"). Until then build nothing new on what is listed here. In this order:
      - [ ] First, the item above, whole: measured on the devices against today's trees, and Frank says yes to the change.
      - [ ] Then delete how the old ones are made: in `apps/tools/asset-pipeline`, `models/trees.py`, `trees.ts`,
        `tree_views.py`, `forestTrees.ts` (it would write over the new trees) and all of `tree-review/`, with their
        scripts in `package.json`. `treeOutlines.ts` only if the new far pictures don't use it.
      - [ ] And how they are drawn: the old kinds, near models and leaf clusters in `render/vegetation.ts`,
        which of them the streamed forests get (`render/worldTreeLook.ts`; `treeTile.ts`, which plants, knows no tree and stays), the
        `tree_set` switch (`dev/treeSet.ts`, `PoiPreviewHud.vue`, `e2e/game.ts`), `trees.html` with
        `dev/treeViewer.ts`, `../data/trees/old-trees`, and `GAME_KINDS` in the track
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
      (Frank, 2026-12-17). It is the way "THIS WEEK" above is built. Measured on the S21, the kPad and satellite
      (PERFORMANCE.md, "Tree sets on trial"), not on the Quest:
      - [ ] Frank looks at the game's new trees, near and far, beside the old ones: `?tree_set=old-trees`.
      - [ ] Low on the kPad is dearer than today's over the woods (58 frames, not 60): fewer near models there, or cheaper pictures.
      - [ ] Frank looks at Medium, High and Ultra with models only where the pictures run out of pixels, as on Low (`?tree_sharp=1`), beside them as they are (to 500 m).
      - [ ] Pictures cut closer, the look kept: each corner by its own slope takes 8 % off a billboard's area, 6 % off an impostor's (worked out, not
            built; it changes `trees.json`, so every set is made again with `pnpm tree-set`).
      - [ ] Low in flight on the Blackview is still some 3 frames slower than with the old trees (51.4 against 54.7; PERFORMANCE.md, "What the near trees
            cost"): what is left is Babylon's work for the 2 or 3 materials of the near models. One material for all their leaves would take one away.
      - [ ] Frank to choose, only if Low needs more over the woods than it has now: two quads a tree for three, or the crown from above only at steeper
            angles (PERFORMANCE.md, "What the trees' pictures cost on Low").
      - [ ] Frank flies the shape that the models fill (TREES.md, "Where the models go") and settles its numbers; then perhaps "Fill from" as a function of height.
      - [ ] Measure that drawing, up to 500 m, on the devices: the numbers in PERFORMANCE.md are from before it.
      - [ ] VR and panning the camera: they still have the nearest trees in view.
      - [ ] A tree's near models by what they cost (`NEAREST`, `render/vegetation.ts`, is a fixed count by preset): few of a heavy tree, more of a light one.
      - [ ] Several models of one type in a set (Frank, 2026-12-30: "ideal"), such as the library's tallMaple, birchClump and
        lombardyPoplar: a set takes any number of kinds, so only the pictures' memory and the extra draws are left to measure.
      - [ ] The pictures made when the editor saves a tree: one file a tree, and a hash of the model to know which are old.
- [ ] Leaf cards seen edge-on *(maybe)*: from close above some of a near model's cards show as thin straight blades. Hiding them takes each
      card's true face direction in every leaf pixel; to measure on the Satellite and the Quest before it is built (TREES.md, "Known problems").
- [ ] A coarser model for the far ones of the nearest trees *(maybe; only if the Quest is still slower at Ultra near a runway)*. From a runway all
      models stand beyond 200 m, 34 to 75 px tall, with about 1,070 triangles each at Ultra. Medium's (2.4 times fewer) would save 57k to 110k
      of 375k to 496k triangles, for 130 to 370 KB more to load, up to 10 more draws, and a change of shape that could show.
- [ ] Measure 64 near trees on Medium with a tree set on the Blackview (its Low, the kPad and Satellite done: PERFORMANCE.md, "What the near trees cost").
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
