# Trees and vegetation

> **For agents.** How trees work today and the plan. Code: `render/vegetation.ts`, core tree decoding,
> geodata for planting, models and pictures from `apps/tools/asset-pipeline/models/treeSet.ts`. Read "Today" and
> "Tree sets". Open work: todo/trees.md. Measure every change with
> `pnpm bench` (PERFORMANCE.md).

> **Only work that serves any tree** (Frank, 2026-12-29; DECISIONS.md, Rendering and performance): today's kinds may be
> gone tomorrow. What this file says of the old trees (`trees.py`, "The old trees", the Blender steps of "The plan") is
> only for `?tree_set=old-trees`, and is not work to go on with.

Goal: vegetation that looks good and stays fast on every device (the 2019 budget phone, Quest 3,
desktops). Ideas from [3D tree models for games](https://vi3w.in/guides/3d-tree-models-for-games):
leaf cards, LOD chains ending in billboards or impostors, instancing, a small family of models
varied by scale, turn and colour, and wind in the vertex shader.

## Today

| Stage | Where | What it does |
|---|---|---|
| Generate | geodata (`pnpm places build`), listed in the place's `place.json` (`features.trees`, read by core `place.ts`) | Land-cover raster over a 5 km square, a 9 m jittered grid, a tree per cell by stand density, none on a building or a street (core `treeBlocker`, one rule for places and streamed tiles alike: clear of the paving everywhere, and of the pavement too unless OpenStreetMap marks the ground as grass, wood, wetland or farmland), and none where the ground is steeper than 45° (geodata `steep.ts`, which says how that was measured). In Boston, Washington and San Francisco the city's own trees stand where the city lists them ("Cities' own trees"). Kind = shape (broadleaf, conifer) + 2 × place (upland, swamp, scrub). |
| Store | `trees.bin` in `apps/web/public/places/<place>` | Core `treeFile.ts`, 'FLTE': a header with the species, trees sorted by 125 m tile with an index, 8 bytes a tree: x, z, height (dm), species, seed. Marshfield: 13,277 trees, 106 KB, mean height 15.5 m (6.7k upland broadleaf, 2.2k upland conifer, 3.8k swamp broadleaf, 0.5k swamp conifer, 84 scrub). |
| Load | `render/vegetation.ts` `loadTreeFile`, core `treeFile.ts` `decodeTrees` | Fetched once on the main thread, decoded into one JS object per tree. Fetched twice in effect: for the renderer and for the physics (`App.vue` `solidTrees`), sharing the promise. |
| Thin out | core `treeShown(index, share)` | Far from both the camera and the aircraft only: low 30 %, medium 55 %, high 100 % of trees, by index. Near (300 m low, 500 m medium) every tree is drawn. |
| Place | `render/vegetation.ts` `plantTrees` | Per tree one of the set's kinds (`species` in `trees.json`; which one by its seed), a `Matrix.Compose` on `heightAt` with random turn, lean and width; leaf colour by species and place, summer and autumn kept per instance. |
| Draw | `render/vegetation.ts` `planter` | The nearest few as models, then crossed billboards, then impostors ("The trees now"). The pictures are thin instances in tiles of 125, 250 and 500 m, the tiles of a material and shape drawn as one batch, less those wholly nearer or farther than the material draws, and of the streamed world's tiles only the cells in sight (`treeBatch.ts`, `treeCells.ts`; what new trees need to stay in it: PERFORMANCE.md, Trees: batched). |
| Near trees | `render/nearestTrees.ts` | One set of copies for the map's own trees, chosen again each frame ("Tree sets", In the game). The streamed world's trees (`worldTrees.ts`) are impostors only, so they add no models. |
| Cull | `field.ts` `update` | Tiles past their level's reach from both the camera and the aircraft are disabled; levels hand over with a dither fade. |
| Season | `Field.setSeason` | Swaps the instance colour buffer (summer, autumn: there are no other seasons, and no night). |
| Shadows | `sceneryShade.ts` | Only the billboards cast (alpha tested), into two maps round the camera, 300 m and 1250 m (coarser), each drawn once and kept until the camera has moved 60 or 125 m or the trees change. A third, to 3 km, has the buildings only (on Ultra the trees too). The streamed world's trees cast on High and Ultra, from two crossed quads per kind cut from the impostor (`createWorldTreeCasters`). |
| Scene | `scene.ts` | Large-world rendering (floating origin, 64-bit matrices); linear fog from 6 to 11.5 km, far beyond the trees. |
| Physics | core `trees.ts` `treeGrid` | The trunk, limbs and leaf clumps of the models (see What is solid). Every tree is solid on every device. |

### The trees now

Since 2026-12-30 the game draws a tree set (`game-models`: "Tree sets", below, says how it is made and drawn): the nearest
few are models, then come crossed billboards (3 quads and a roof), then impostors, all made from the same models.

| Preset | Models | Billboards | Impostors |
|---|---|---|---|
| Low | the nearest 32 | to 200 m | to the trees' reach (900 m) |
| Medium | the nearest 64 | to 300 m | to 1,500 m |
| High | the nearest 256 | to 400 m | to 2,500 m |
| Ultra | the nearest 256 | to 1,200 m | to 5,000 m |

**Files.** `apps/web/public/trees` holds the set as `pnpm tree-set` made it: `billboards.png`, `impostor.png`,
`impostor-normal.png`, `near-<level>.glb` and `trees.json`. To change the game's trees, make the set again and copy its
files there, and its `solids.json` to `packages/core/src/data/trees.json` ("What is solid"). Which kinds there are, in what order, how tall,
and which species is drawn as which, comes from `trees.json` alone. It is read once, by whichever part draws trees first
(`treesInfos`, `vegetation.ts`). A player loads only the near models of their own preset: 6.7 MB on Low to 7.1 on Ultra, where the old
trees were 5.4 MB on Low and 8.7 on High. An app holds them all, 8.7 MB, as before.

**Kinds.** Which models there are, and which of them each species is drawn as and how often, is data (`species` in core
`data/trees.json` and in a set's `trees.json`; `forestOf`, core `trees.ts`): any number of kinds, by any names. A set that
leaves out a species that is planted is refused as it loads, with the species' name. The game's own six: cedars and half the
pines `spruce`; the other pines `pine`; birches `tall`; scrub `bush`; other broadleaf trees `round`, a third of them `spread`.
The tint (species, place, season) colours the leaves; each model is scaled to the tree's height (the bush model is lower than 1 m).

**Pixels.** Trees overlap many deep, so on slow GPUs they cost by the pixel, empty ones too. The billboards are cropped to
what their pictures show (`crops` in `trees.json`) and have 3 quads a tree; billboards and impostors have their corners cut
(`outlines`): eight sides close round what each picture shows, for the impostors in each of their 64 views
(`models/treeOutlines.ts`, run by `pnpm tree-set`). A tree out of a level's range is dropped in the vertex shader
(`distanceFade.ts`). Leaf cards stay whole: cut, they cost more (PERFORMANCE.md, "Trees by their outline"). Those that
others hide from every side are left out ("What the command makes").

**Draw calls.** Cameras draw the billboards of all kinds in one mesh a tile (`mergedBillboards`): each vertex names a corner of
a quad or of the roof, and the shader places it from the kind's crops (the kind in the tint's w), as `crossedBillboards` does on
the processor. The shadows use a mesh per kind (Babylon's shadow pass would not run that shader), in tiles of their own that
only the scenery shade draws. The impostor is one mesh for all kinds too. The near models are two draws a kind in view, wood and leaves,
with each material bound once for all its kinds (`ModelHost`, `nearestTrees.ts`).

**Tiles.** Babylon does some work for every mesh, per camera, every frame, even disabled ones. So `field.ts` disables the
tiles out of their level's reach from both the camera and the aircraft, again each time either has moved 10 m, and gives the
scene a candidate list without them.

### The old trees: clusters near, billboards, impostors far

The trees the game had until 2026-12-30, kept to compare: `?tree_set=old-trees` draws them as they were, from
`../data/trees/old-trees` (not in git; `pnpm assets old-trees` makes it), in dev and benchmark builds only. Their drawing code stays
until Frank says it can go (todo/trees.md). Chosen in a tree lab (a developers' tool, since removed; in git history) that
showed five kinds of tree by each technique side by side:

- **Near: modelled trunk and limbs with leaf clusters** (270-440 triangles): small
  pictures of a sprig that always face the camera (the vertex shader spreads each quad's
  corners, gathered at its centre, on the plane facing the camera), lit through from behind
  by the sun; on High also a **core**, the leaves alone on crossed billboards a little
  smaller than the tree (+12), so the crown is not see-through. Bark: a photo with its
  normal map.
- **Forest: crossed billboards, 6 quads** (12 triangles): six side views of a leaf-card
  tree of each kind, branches included, rendered in Blender.
- **Far: impostors** (2 triangles), hemi-octahedral as before, one picture for all kinds.

| Preset | Near | Billboards | Impostors |
|---|---|---|---|
| Low | none: billboards from the camera | 3 quads, to 200 m | to the trees' reach (900 m) |
| Medium | clusters, to 100 m | to 500 m | to 1,500 m |
| High | clusters + core, to 150 m | to 600 m | to 2,500 m |
| Ultra | clusters + core, to 300 m | to 1,200 m | to 5,000 m |

Each level hands over to the next with the complementary dither fade. The plan was the
near technique only where a map marks it (the first tree lines round an airfield, later
other places of interest); for now the ring round the camera stands in for it.

**Files.** `pnpm assets old-trees` runs `apps/tools/asset-pipeline/models/trees.py` in Blender (about 30 s) and writes
`../data/trees/old-trees`: `trees.glb` (per kind `trunk_<kind>` and `clusters_<kind>`,
occlusion in vertex colours, UV2 the cluster corners), `billboards.png` (per kind a row of
6 views at 256 px and above it a row of leaf cover, so bark stays untinted),
`crowns.png` (the leaves alone, for the core), `impostor.png` and `impostor-normal.png`
(8 × 8 views of 64 px per kind, side by side), `sprigs.png`, `bark.jpg`,
`bark-normal.jpg` (1K) and `trees.json`. Leaves and bark are photo-scanned CC0 textures
(ambientCG LeafSet016, Bark012; `apps/tools/asset-pipeline/models/textures/`), the leaves' colour neutralised
so the game's tint colours them.

**Leaf cards.** For nearby leaf clusters, `trees.py` measures the transparent border common to the four
sprigs and leaves eight texels for filtering. At load time `toCentres` scales the rotated
corner offsets and UVs about each card's centre by `crops.sprigScale`. This keeps the leaf
size, positions, lighting and collision shapes unchanged. Older metadata keeps the full card.

### What is solid

Core `trees.ts` says how each tree stands (`treeShape`: kind, turn, tilt, size) to both the
renderer and the physics, so both have the same tree. `packages/core/src/data/trees.json` has, per kind, the trunk and
the thick limbs (tapered), and a ball per leaf cluster, as far out as its picture is at least half leaves. `pnpm tree-set`
writes it for a set from its library models (`solids.json`; `models/treeSolid.ts`): `tube`s thicker than 1 cm on a tree 1 m
tall, and a ball per clump of `foliage`. A `.glb` has neither, so nothing of it is solid, and the command says so. **The
physics reads only core's `data/trees.json`**: with `?tree_set=`, `old-trees` too, an aircraft hits the shapes of the game's
own trees, not of those drawn. That is fine to compare looks and speed, not to judge a crash. To make a set the game's own,
copy its `solids.json` there (and its other files to `apps/web/public/trees`). Past the balls are single leaves,
which an aircraft brushes through; between the clusters is air. Touching the rest is a crash.

A point looks up the trees in its 16 m cell, then, only within a tree's reach, the few parts in
its box of the model (12 x 12 x 12). On a desktop, among Marshfield's 13,277 trees: about 0.45 µs a
point at worst, some 0.01 ms a frame; 20 ms to build, once a map. Every tree solid on every device
costs negligible physics (the set `game-models`, 2026-12-30: 0.76 µs a point where the old trees took 0.85); the cost is in drawing full density near the aircraft too.

To see it: `/trees.html?solids=1` (`pnpm dev`) draws the solid parts in red over the near trees;
with `&tree_set=<set>`, a set's.

### Known problems

- **Near leaves turn** (old trees). Each cluster faces the camera with the world's up as its own up,
  which has no direction seen from straight above: flying over a tree, the leaves swing
  round.
- **Solid as drawn near, not far** (old trees). The solid leaves are the near trees' clusters. The
  billboards (all that Low draws) have leaf cards in other places in the same crown, and High's
  core fills the gaps between the clusters: an aircraft can pass there. One model for every
  level of detail would mend both.
- **Leaf cards seen edge-on** (the trees now): from close above, some of a near model's leaf cards show as thin straight blades. Left so:
  hiding a card that is seen from its edge takes its true face direction in every leaf pixel, the dearest pixels there are, and it shows
  only from close above.

## Tree sets

The trees of the whole game, made from ordinary models by one command. The nearest few trees are the models themselves,
the rest pictures baked from the same models, so a tree keeps its shape where one takes over. The game draws `game-models`,
copied into `apps/web/public/trees`; other sets are drawn in development only, to compare.

**To swap a tree**, name another model in the set's file and run the command again (about 20 s a set, no Blender):

```
apps/tools/asset-pipeline/tree-sets/<set>.json   kinds: per kind model (a library id, or the path of a .glb), tall, wide, turn, sink, leaves, woodTriangles;
                                                 species: which kinds each is drawn as, and how often ({"spruce": 1, "pine": 1}: half and half)
pnpm tree-set <set>                              writes ../data/trees/<set>, and says what each tree costs and which limits it breaks
?tree_set=<set>                                  shows it in dev and in benchmark builds; also in Geodata's 3D preview
?tree_set=old-trees                              the trees the game had before, drawn as they were ("The old trees", above)
?tree_near=0                                     how many trees are models (none: pictures only)
?tree_reach=150                                  how far from the camera a tree can be a model, m (500)
?tree_sharp=2                                    a tree is a model only where a pixel of its picture is over 2 of the screen's wide (1 on Low); 0: wherever it stands (the other presets)
?tree_margin=20                                  how far past each side of the screen trees count as in view, degrees (10)
?tree_shape=off                                  the nearest trees in view are models, not those in the shape of "Where the models go"
?tree_fill=75                                    one number of that shape, for every view; the table there has them all
?tree_cover=off                                  trees the cockpit hides take their share of the models too
?tree_dissolve=8                                 a tree goes from one level of detail to the next as a whole, within these m, each at its own distance
?rings=1                                         a circle on the ground every 100 m from the camera, to judge distances
pnpm shot --at=-450,-120 --away 45 --up 8 --sun behind --tree-set <set>
```

The fields are explained at the top of `models/treeSet.ts`. No tree's name, size or colour is in the game's code. Two sets
are there: `game-models` (the library's maple, birch, spreading oak, cedar, bush and tall white pine: six kinds, half the pines drawn as the cedar) and `library-models` (its maple,
black oak and two pines).

**What the command makes.** `billboards.png`, `impostor.png`, `impostor-normal.png`, as the game's own set has them; a
`near-<level>.glb` for each level of detail that any tree has; `trees.json`; `solids.json` ("What is solid"). Leaves turn grey, as bright on average as the
game's tints of species and season expect; each crown is shaded as one ball, darker inside. That is the set's own shading: a model's own `colors` are not used in it, or the crown would darken twice. Beside each picture's colour is
how much of it is the leaves' own grey (not a yes or no as in the old trees), so where a pixel mixes wood and leaves
only the leaves' part takes the tint: a yes or no left pale edges round every limb. The
crown seen from above lies at the height each tree's own crown has there, worked out from the model.

**Levels of the near models** are `low`, `medium`, `high` and `ultra`, all optional but one. `trees.json` lists them per kind
(`"near": {"round": ["low", "high"]}`). The scenery setting picks the level, not the distance; a missing one falls
back to the nearest there is, of two as near the lighter (`levelFor`, core `levels.ts`): with low and high alone, Medium draws low and Ultra high.
A library model keeps its own levels (MODELS.md, "Levels of detail"), but for one no lighter than a better one; a `.glb` has only `high`. The pictures are
of the best level.

**Leaf cards nobody sees are left out** of the near models (`models/hiddenLeaves.ts`): a crown is up to ten cards deep, and each is worked out for
every pixel it covers. The command looks at each level of each tree from 96 sides and drops the cards that show least, one at a time and counting
again after each, until a tenth of what is seen would change; a pixel where the sky would come through counts as 30 that show another
leaf. That is about one card in ten, with any model. The pictures for afar keep them all.

**In the game** (`render/nearestTrees.ts`): 32 trees are models on Low, 64 on Medium, 256 on High and Ultra (Frank, 2026-12-30; what that costs on slow devices: PERFORMANCE.md, "What the near trees cost"). By count, so a wood costs what
a field does, and never past 500 m or close to where billboards become impostors (170 m on Low, 255 m on Medium).
**On Low only where the picture runs out of pixels** (`NEAREST_SHARP`, how strict each preset is: 1 on Low, 0, not at all, on the rest; `?tree_sharp=1` tries it there): a tree is a model no farther than `its size x the screen's pixels per radian / the pixels its
billboard has per metre of a tree 1 m tall`, to its middle (`pixelsOf`, `pictureDetail`). With the game's set a tree 15 m tall is one up to 29 m
away on a phone that draws 280 lines, 110 m at 1,080 lines; zoomed in, farther. It is the same for any set, follows the set's own
pictures, and gives way over the last tenth of that distance (4 m at most). With none that
near, as from the air, no model is chosen, sent or drawn. Which ones, from
the cockpit and the chase view: "Where the models go", below. In VR, from the ground and with the free camera: the nearest to the
camera. In every view those in the picture come first: a tree
outside it counts as 6 m farther for each metre it is out (`Sight`: the screen's own shape, 10° wider on each side), in
the search and in the shader alike, so a tree gives way as gradually when the camera turns as when it moves. Up to a quarter are the nearest to the aircraft instead, the more the farther it
is from the camera (all of the quarter from 80 m). The hand-over is a
dither of 4 m at most, in the widest gap between the distances of two trees among the last 15 % of them (but for the last two, so that one that joins pushes out none that shows), so between 85 %
and all of the count are models. It moves to another gap in a moment (0.25 s), and with the camera still it leaves no tree
half and half: from the air, where all are about as far, that looked grainy. Of a map's trees only where each stands is
kept for this (6.5 MB for 195,000); the rest is worked out as one comes near. Copies are sent to the graphics card only when
what is drawn changes, kind by kind. Of the trees chosen only those in the view are drawn (`measure`): the main camera's, or either eye's in VR.
A chosen tree has no picture, so any other camera that draws trees must be one of pictures only, or trees are missing in it: give it
to `picturesOnly` (`nearestTrees.ts`) and leave the models out of what it draws (`Field.isTreeModel`), as the radio's video does. For a set with near models (`TREE_SET`, `vegetation.ts`), a crown's pictures are lit by where on the crown a
point is and where the eye is, not by which picture it is on, so no line shows down the trunk where two cross; trunks are lit
as upright and round, and limbs above the crown's foot as the leaves round them. Seasons, wind and
the leaves' short program are those of the old trees; pictures cast the shadows, and near models take none.

**The order they are drawn in** decides what they cost: a pixel that something nearer already covers is not worked out again.
First the near leaves, a material at a time, that of the nearest tree first, and in each the nearest kind first; then the near wood, which
they mostly hide; then the pictures of the farther trees.
Babylon draws solid materials before cut-out ones, so near wood is put among the cut-out ones (`needAlphaTestingForMesh`) while its
shader stays solid, and the order is by the place given to each host's bounding sphere (`send`). This holds for any set.
What it won: PERFORMANCE.md, "What the near trees cost".

**No `;` in a comment behind shader code.** Babylon breaks the line there, and the rest of the comment becomes code: "The 3D graphics
failed to load". `apps/web/test/shaderComments.test.ts` looks for it; that a shader compiles only a picture shows (`pnpm shot`).

### Where the models go

Models near the camera are wasted in flight: the eyes are farther ahead, and in a turn on its inner side. So the models fill a
parabola on the ground that opens toward us, with its focal point (the focus of the parabola) on the ground the pilot looks at
(`render/treeFocus.ts`). A tree counts as far as the smallest copy of that parabola that holds it reaches (`curveFar`, the same in
the search and the shader); the count of the preset decides how large the last copy gets. The numbers, Frank's of 2026-12-29 and
likely to change, are `FOCUS` in that file:

| | Cockpit | Chase | To try another | What it does |
|---|---:|---:|---|---|
| Look into turn | 2.5 s | 2 s | `?tree_lead=` s | The focal point lies where the aircraft will point in this long |
| Closer in a turn | 100 % | 0 % | `?tree_closer=` % | How much of the way the focal point comes nearer when banked, as the ground on the inner side does |
| Minimum focal width | 100 m | 200 m | `?tree_width=` m | The parabola is at least this wide, measured through its focal point |
| Fill from | 75 % | 50 % | `?tree_fill=` % | The models spread from this far along the line from us to the focal point |
| Cross sides above | 0 % | 5 % | `?tree_edge=` % | The parabola widens until it leaves the picture by its sides no lower than this, of its height |
| Focus at most | 1,000 m | 1,000 m | `?tree_far=` m | The focal point is no farther than this |

An option applies to every view. Each number is eased over 0.35 s, so a gust does not throw the shape about. Level flight in the
cockpit looks at the horizon: the focal point is then at its 1,000 m and the models would spread from 750 m, past their reach
of 500 m, so they lie in a narrow strip straight ahead and the trees close to the sides are pictures. A lower `?tree_far=` brings them back;
"Fill from" as a function of the height is an idea not built yet.

**Trees the cockpit hides** are left out, and the next ones in sight take their place, so the count stays full (`render/cockpitCover.ts`, `coverGrid.ts`). The still parts of the
aircraft are drawn once into 128 x 80 squares and read back without waiting, again only when the head turns 7 degrees or the
aircraft changes. A tree is hidden if every square that its upright box touches is covered; what is below the drawing counts as
covered. It errs on the safe side, so some trees just behind the cowl's edge stay models. Measured on Frank's PC (High, 128
trees, Tahoe and Marshfield): the whole search takes 0.10 to 0.24 ms a frame with the check and without it; at Tahoe 47 to 107
trees were left out. The chase view has no such check, and WebGL 1 cannot have it.

**What a tree must keep to** (the command says which it breaks; `LIMITS`, `models/treeSet.ts`):

| | At most | Why |
|---|---:|---|
| Triangles | 4,500 | 256 of them (High and Ultra) are about 1,150,000 |
| Materials | 2 | One for wood and one for leaves: a draw each per kind |
| Layers of leaves | 14 | Leaf cards over one another, seen from the side: what fills the screen with pixels |
| Pictures in a file | 4, of 512 px | Memory |

Each tree's triangles and layers, level by level: `pnpm tree-set <set>` prints them. On 2026-12-31 every tree of both
sets keeps to all of it: `library-models` at most 1,508 triangles, 10.2 layers and 4 pictures, `game-models` 1,166, 8.8 and 3.

**Each kind more** grows `impostor.png` in a 2D `cols × rows` grid of 768 × 768 tiles (`impostorGrid`, `packages/core/src/trees.ts`), makes
`billboards.png` 512 px taller, and is up to two draws more for the near models (cheap ones, while its pictures are those other kinds use: the
material is bound once). Six kinds are 3 × 2 (2,304 × 1,536 px, 6 mip levels), 7–8 kinds are 4 × 2 (3,072 × 1,536 px, 7 levels), 9–10 kinds are
5 × 2 (3,840 × 1,536 px, 6 levels), and 11–16 kinds are 4 × 4 (3,072 × 3,072 px, 8 levels) — all under the 4,096 px limit of phones such as the
Blackview and all packing cleanly in `packPhoto.ts`. Billboards stay at or under 4,096 px up to 8 kinds (1,792 × 4,096 px).

**Known problems**, of the method: the old trees still draw trunks darker in their pictures than near, as they are lit as the crown is, and have the pale edges and
the lines down the crowns that `TREE_SET` mends (their pictures would have to be baked by `pnpm tree-set`). Where two trees stand
in one another, a strip of one's picture can show in front of the other's. From 33 to 44 degrees above, each picture changes from upright to seen from the
top with a dither, a little grainy, in the old trees too. A near model has as many layers of leaves as the game's near trees, so the gain has to come from drawing few.

## In the model library

Thirteen trees are also models, in the model editor's category "Forest trees" (beside the spruce, made by
hand there), to place one by one on a map. The game's forests are drawn from six of them
(`tree-sets/game-models.json`, "Tree sets"). They are edited in the editor or their files. **Don't run `forest-trees`**
(`models/forestTrees.ts`) for them: it made their first version, of outside pieces, and would write that
over them.

| Models | From |
|---|---|
| `blackOak`, `cambridgeOak`, `whitePine`, `tallWhitePine` | Blender's, in `../data/trees/review` (O1, O2, P1, P3), only on Frank's PC |
| `mapleTree`, `birchTree`, `spreadingOak`, `cedarTree`, `forestBush` | The forests' own five kinds (`../data/trees/old-trees`) |
| `tallMaple`, `birchClump`, `lombardyPoplar` | Broadleaf variants and species made in text (`oakBark.jpg`, `leafClumps.png`) |
| `weepingWillow` | Stylized landmark tree made in text (`oakBark.jpg`, `willowCurtains.png`, `drape: true`); **not for a tree set** |

- All are made of our own shapes: `tube`s for the wood and one `foliage` for the leaves (MODELS.md), so their
  bunches, trunk and branches can be edited. Low has its own few straight limbs (the group
  `woodLow`). Triangles:

  | Model | Low | Medium | High | Ultra |
  |---|---|---|---|---|
  | `mapleTree` | 199 | 433 | 708 | 1044 |
  | `tallMaple` | 208 | 477 | 771 | 1119 |
  | `birchTree` | 175 | 374 | 606 | 906 |
  | `birchClump` | 173 | 415 | 696 | 984 |
  | `lombardyPoplar` | 198 | 446 | 743 | 1097 |
  | `spreadingOak` | 207 | 470 | 758 | 1094 |
  | `cedarTree` | 249 | 609 | 838 | 1282 |
  | `forestBush` | 175 | 375 | 522 | 834 |
  | `weepingWillow` (landmark) | 429 | 1796 | 3427 | 5083 |
  | `blackOak` | 279 | 708 | 1092 | 1596 |
  | `cambridgeOak` | 275 | 692 | 1093 | 1585 |
  | `whitePine` | 258 | 552 | 812 | 1292 |
  | `tallWhitePine` | 259 | 560 | 818 | 1298 |

- **Fantasy and landmark trees have separate, much higher limits than mass forest trees** (they are placed one
  by one on fantasy, park, or hero maps, **not** used in a tree set; `weepingWillow` is a landmark tree and is
  **not for a tree set**):

  | Tier | Low | Medium | High | Ultra | Materials / Atlas | Side raw card layers |
  |---|---|---|---|---|---|---|
  | **Mass forest trees** (hundreds–thousands; tree sets) | `<= 250` | `~375–610` | `~520–1,300` | `<= 1,500` (tree-set hard cap `4,500`) | `<= 2`, `<= 1` shared `512 × 512` leaf atlas | `<= 9` (`<= 14` tree-set cap) |
  | **Fantasy & landmark trees** (single-placement; **not for a tree set**) | **`<= 500`** | **`1,500–3,000`** | **`3,000–6,000`** | **`5,000–10,000`** | `<= 2–3`, `512 × 512` PNG8 atlases `<= 200 KB` | `<= 12` (tight crops, `>= 45–55%` opaque fill) |

  `low <= 500` keeps distant instances light and satisfies the shared `model.test.ts` placing cap. For context,
  industry real-time WebGL/VR hero trees typically sit around `5k–12k` triangles (and AAA PC/console SpeedTree
  hero trees at `25k–45k` LOD0).
- Simple solid shapes, not drawn, are what can be hit: `hitTrunk` and `hitCrown` (the bush only its crown, the Cambridge
  oak also its two leaders).
- The Blender trees have `upright` leaf cards. The conifers share one picture (`coniferNeedles.png`), the two Blender oaks
  have `oakSpray.png`, the other broadleaf trees `leafClumps.png`, and all the same bark.
- The model editor and the catalogue show them in each season (MODELS.md, "The catalogue"); the game has summer and
  autumn, for its forests only.
- Leaves are cards with a see-through picture (MODELS.md, "Pictures"), shared by the trees, in
  `models/surfaces`. No normal maps: models have none.
- The old trees' leaf clumps turn to face the camera; a model's cannot. So the cedar's are set round a
  cone, and the birch's outermost are pulled in. Each clump is three crossed cards in high in place of one, so
  these five have about twice the triangles of the old trees near (276 to 444, High's core apart), with the same wood.

## Principles

1. **Distance decides detail, not the preset alone.** Every device draws every tree near
   the aircraft and the pilot; presets change how far each level of detail reaches and how
   dense the far forest is.
2. **The physics sees one forest (fair across devices).** All trees in the map are solid
   on every device. Full density is drawn near the camera *and* near the aircraft (in the
   RC view the aircraft can be 500 m from the pilot), so nothing invisible is solid.
3. **A family, varied.** 3–4 models per species group, varied by scale (±10–15 %), turn,
   lean and colour per instance. Never a unique mesh per tree.
4. **Few draw calls, few passes.** Instanced per tile and per level of detail; only near
   trees cast real shadows; impostors never do.
5. **Engine-neutral content.** Tree models in glTF, built by a script (like the aircraft in
   `apps/tools/asset-pipeline/models`), so another renderer can load them. Placement data stays in core.
6. **Measured.** Each step is checked with the `performance` reports and a fixed set of
   camera spots, per preset, on the reference devices.

## The plan

Steps 1 to 3 are largely done; what is left of Step 3 for the Blender trees is stopped (top of this file). The forests are drawn from
the model library's trees since 2026-12-30. Next: the worker (Steps 4 and 5), then trees beyond the square on
world tiles (Step 5). The tasks are in [todo/trees.md](todo/trees.md).

### Step 1: measure

- Built: `render/treeStats.ts`, with `?debug=1`: tree draw calls, instances and triangles per pass,
  and frame time; tap it to hide the trees.
- Test spot: `?debug=1&pilot=-450,-120` puts the RC pilot inside a wood west of the runway at
  Marshfield.
- Open: fixed test spots on Marshfield (RC pilot looking along the runway, the worst case; chase at
  50 m and 300 m; high overview), each preset recorded on a desktop, the budget Android phone and
  Quest 3 as the baseline.
- Budget to start from: at most 40 tree draw calls and 150k tree triangles per main pass on Low,
  twice that on High; the radio screen at most a quarter of the main pass.

### Step 2: cheap wins

Done (2026-12-11) but for smaller tiles. From the RC pilot's spot on High with the radio screen on,
tree draw calls fell from 234 to 123 a frame. What stays from it:

- Trees have their own view distance (2.5 km on High) and fade out themselves, an 8 × 8 Bayer
  dither over the last 15 % of each reach (`render/distanceFade.ts`): the scene's fog starts at
  6 km, too far to hide the edge.
- Shadows near only; since 2026-12-15 they are drawn once and kept (`sceneryShade.ts`, Today).
- The radio screen draws near trees only (tiles within 600 m of its camera); its trees do not fade
  at that edge, which does not show in the small video.
- Distance thinning, not index thinning: full density near the camera and the aircraft on every
  preset (300 m Low, 500 m Medium, from a tile's nearest edge), the share only beyond both; every
  tree solid.
- Open *(maybe)*: smaller tiles (250 m, or 125 m within 500 m of the field), only if the baseline
  shows culling is too coarse: up to four times the tiles.

### Step 3: models with levels of detail

Built in Blender by `apps/tools/asset-pipeline/models/trees.py`, exported as glTF. The first oak
(2026-12-11) was replaced by five kinds ("The old trees"), and those by the model library's ("The trees now"). What still holds:

- **Impostor views are made ahead** (`pnpm tree-set`; the old trees' in Blender), not baked in the player's browser, so the
  files stay engine-neutral. The views use the game's axes as the glTF importer mirrors them (Blender
  (-x, z, -y)); up in each view is the world's up seen along it, as the shader builds it.
- **Hemi-octahedral impostors**: a flight sim is seen from above, where plain vertical billboards
  look flat or vanish.
- **One material plugin** (`TreeLook`) for the tint, the impostor and the distance fade; levels hand
  over with complementary dithers.
- **No sun shadows on the models**: one level's shadow fell on another in the same crown and
  blackened it; normals that point out of the crown shade it instead.
- **Alpha test, never alpha blend** (no sorting). Babylon 9 tests the final alpha, so the leaf
  material needs `useAlphaFromDiffuseTexture`; without it the cards' clear parts draw black.
- **Wind** sways in the vertex shader on High and Ultra, from a single scene uniform: no per-tree
  CPU work.
- **Tree viewer**: `pnpm dev`, `/trees.html`, every kind's levels, of the game's trees or of `?tree_set=<set>`; `&season=autumn`, camera
  `&alpha=&beta=&radius=`.

Still open (todo/trees.md): a species family, 3–4 variants each to start, more only if repetition
shows: oak, maple, birch, red maple (broadleaf); white pine, spruce or cedar (conifer); scrub. KTX2
atlases. Alpha to coverage for the cards when antialiasing is on. Autumn as today (per-instance tint
over a neutral atlas), later a second atlas or a winter variant (bare branches) as another LOD0.
Budget per level for a species:

| Level | Distance (high) | Shape | Budget |
|---|---|---|---|
| LOD0 | 0–150 m | Trunk and main branches, leaf cards (6–8-triangle folded clusters) from an alpha-tested atlas | 600–1,500 tris |
| LOD1 | 150–600 m | Trunk, a few large cards on a low crown hull | 100–250 tris |
| LOD2 | 600 m–2.5 km | Impostor: one quad facing the camera, hemi-octahedral atlas (8×8 views from above the horizon), colour and normal | 2 tris |
| Beyond | — | Nothing: the aerial photo (or land-cover colour) shows the woods | 0 |

### Step 4: a vegetation module

`apps/web/src/render/vegetation.ts`, out of `field.ts`, with the data side in core.

- **Tiles × levels** (built, `tiles.ts`). Per tile one mesh per level of detail, each with its
  own thin instance buffer; Babylon's mesh LOD (`addLODLevel`) switches the whole tile per camera,
  so the radio screen and each view pick their own level. Near tiles are small (125 m) so
  the LOD0 ring stays tight.
- **No per-frame work** (open: `plantTrees` still makes a `Matrix` per tree). Build buffers once
  (or when the camera crosses a ring, every 0.5 s like `worldTerrain.ts`) straight into
  `Float32Array`s.
- **Floating origin.** The engine uses large-world rendering: tile meshes sit at the tile
  centre with instance offsets relative to it, and custom shaders (impostors, wind, fade)
  must work in Babylon's camera-relative world positions (`floatingOriginOffset`), not
  absolute ones.
- **Building off the main thread** (open). Decode and bucket the tree file in a Web Worker,
  returning transferable buffers per tile and level.

### Cities' own trees

Geodata `place/cityTrees.ts`, for a place's `trees.bin` and the streamed tiles alike; only places, kinds and heights, so any set of trees draws them.
Another city is an entry in `CITY_TREES` (its box and how a row reads), a row in `defaultSources.ts`, its credit in `osmLicence.ts` and a record in `provenance.json`.

| City | What it lists | Height |
|---|---|---|
| Boston | Streets and the city's parks, 55,000; not state or private land | By the trunk |
| Washington | All that the laser scan of 2022 saw, 2 million, private gardens and the Mall too; the streets' 200,000 as visited | The scan's |
| San Francisco | Streets, 139,000; not parks | By the trunk |

- **Joined with the made-up ones:** round a listed tree none is made up, for as far as the list knows every tree: 8 m in a street, 25 m in a listed
  park, 30 m under the scan. Elsewhere (Golden Gate Park) land cover goes on as before.
- **Where it cannot stand** (a street as wide as it is drawn, a building, water, a runway, a clearing of the map) it steps aside up to 3 m, else it is left out.
- **Not all of Washington's:** the scan has several points on a wide crown, joined to one tree; its natural woods are thinned to about our own forests' density.
- **Height by the trunk** is a curve fitted to 8,000 of Washington's trees; flowering trees and palms stay at 8 m or less.
- **Trees a km²**, before and after: downtown Boston 210 → 880, Back Bay 220 → 1,540, Boston Common 1,870 → 2,750, the Mall 1,950 → 1,960, downtown Washington
  190 → 1,720, Georgetown 830 → 4,650, San Francisco's Mission 75 → 2,030. The made-up ones were all about 16 m tall; a street's are 8 to 10 m.

### Step 5: data and streaming

- **The tree file** has the header, tile index, species and seeds (Today, Store). Each tree's
  look comes from its seed (core `treeLook`). Left: building a tile at a time from the index.
- **Beyond the 5 km square.** `recipes.ts` sets `TREE_REACH = 2500` m (a 5 km square round the
  pilot, builder 10, 2026-12-23), as far as `field.ts` draws trees on High (Medium 1.5 km). That
  stopgap suits single POIs (about 2 MB of trees at the most wooded, within the 15 MB per-airport
  budget). Fly-anywhere needs distant trees on the shared Web Mercator `worldTiles` `z/x/y` grid:
  from land cover, impostor-only and sparser, streamed with the world terrain and imagery tiles,
  each tile with its own local origin so float32 thin instances stay sharp under floating origin. POI packages keep their dense near
  trees (TERRAIN.md step 4). Not solid until the physics loads tiles too.
- **Other vegetation later:** bushes and hedgerows as LOD0/LOD1-only instances near POIs;
  grass as a ground texture detail, never geometry, except possibly a tiny ring around the
  RC pilot on high.

## Decisions

- **Fair:** every tree solid on every device (2026-12-11).
- **Trees come from the model editor** (2026-12-29), no longer from Blender scripts; the game's default since 2026-12-30.
