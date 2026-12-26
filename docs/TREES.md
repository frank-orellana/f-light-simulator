# Trees and vegetation

> **For agents.** How trees work today and the plan. Code: `render/vegetation.ts`, core tree decoding,
> geodata for planting, models in `apps/tools/asset-pipeline/models/trees.py`. Read "Today" and
> "The plan"; "History" is background only. Open work: todo/trees.md. Measure every change with
> `pnpm bench` (PERFORMANCE.md).

How trees are made, loaded, placed, drawn, shadowed and made solid today, what is wrong
with it, and the plan to make vegetation look good and stay fast on every device (the 2019
budget phone, Quest 3, desktops). Ideas from
[3D tree models for games](https://vi3w.in/guides/3d-tree-models-for-games): leaf cards,
LOD chains ending in billboards or impostors, instancing, a small family of models varied
by scale, turn and colour, and wind in the vertex shader.

Contents: how they work today and what is wrong, the principles, what is planned, and the
history.

## Today

| Stage | Where | What it does |
|---|---|---|
| Generate | geodata (`pnpm build-place`), listed in the place's `place.json` (`features.trees`, read by core `place.ts`) | Land-cover raster over a 5 km square, a 9 m jittered grid, a tree per cell by stand density, none on a building or a street (core `treeBlocker`, one rule for places and streamed tiles alike: clear of the paving everywhere, and of the pavement too unless OpenStreetMap marks the ground as grass, wood, wetland or farmland). Kind = shape (broadleaf, conifer) + 2 × place (upland, swamp, scrub). |
| Store | `trees.bin` in `apps/web/public/places/<place>` | Core `treeFile.ts`, 'FLTE': a header with the species, trees sorted by 125 m tile with an index, 8 bytes a tree: x, z, height (dm), species, seed. Marshfield: 13,277 trees, 106 KB, mean height 15.5 m (6.7k upland broadleaf, 2.2k upland conifer, 3.8k swamp broadleaf, 0.5k swamp conifer, 84 scrub). |
| Load | `render/vegetation.ts` `loadTreeFile`, core `treeFile.ts` `decodeTrees` | Fetched once on the main thread, decoded into one JS object per tree. Fetched twice in effect: for the renderer and for the physics (`App.vue` `solidTrees`), sharing the promise. |
| Thin out | core `treeShown(index, share)` | Far from both the camera and the aircraft only: low 30 %, medium 55 %, high 100 % of trees, by index. Near (300 m low, 500 m medium) every tree is drawn. |
| Place | `render/vegetation.ts` `plantTrees` | Per tree one of five models (by species), a `Matrix.Compose` on `heightAt` with random turn, lean and width; leaf colour by species and place, summer and autumn kept per instance. |
| Draw | `render/vegetation.ts` `planter` | Near clusters, crossed billboards, impostors (below). Thin instances in tiles of 125, 250 and 500 m, the tiles of a material and shape drawn as one batch (`treeBatch.ts`; what new trees need to stay in it: PERFORMANCE.md, Trees: batched). |
| Near trees | `tiles.ts` `closeUp` | Made only round the camera and the aircraft, dropped behind. Every tile's meshes share the model's GPU buffers (`shared`). For the whole forest, with copies, they crashed phones (2026-12-23). |
| Cull | `field.ts` `update` | Tiles past their level's reach from both the camera and the aircraft are disabled; levels hand over with a dither fade. |
| Season | `Field.setSeason` | Swaps the instance colour buffer (summer, autumn). |
| Shadows | `sceneryShade.ts` | Only the billboards cast (alpha tested), into two maps round the camera, 300 m and 1250 m (coarser), each drawn once and kept until the camera has moved 60 or 125 m or the trees change. A third, to 3 km, has the buildings only (on Ultra the trees too). The streamed world's trees cast on High and Ultra, from two crossed quads per kind cut from the impostor (`createWorldTreeCasters`). |
| Scene | `scene.ts` | Large-world rendering (floating origin, 64-bit matrices); linear fog from 6 to 11.5 km, far beyond the trees. |
| Physics | core `trees.ts` `treeGrid` | The trunk, limbs and leaf clusters as drawn near (see What is solid). Every tree is solid on every device. |

### The trees now: clusters near, billboards, impostors far

The oak still looked unnatural, so a tree lab (developers' tool, now removed: git history,
branch tree-lab) showed five kinds of tree made by each technique side by side. Chosen
there, and now planted for every tree (an experiment on branch tree-lab):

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

Each level hands over to the next with the complementary dither fade. The plan was the
near technique only where a map marks it (the first tree lines round an airfield, later
other places of interest); for now the ring round the camera stands in for it.

**Kinds.** `vegetation.ts` gives each tree one of five models by its species: spruces and
cedars `spruce`; pines and birches `tall`; scrub `bush`; other broadleaf trees `round`, a
third of them `spread`. The tint (species, place, season) colours the leaves as before;
each model is scaled to the tree's height (the bush model is lower than 1 m).

**Files.** `pnpm trees` runs `apps/tools/asset-pipeline/models/trees.py` in Blender (about 30 s) and writes
`apps/web/public/trees/`: `trees.glb` (per kind `trunk_<kind>` and `clusters_<kind>`,
occlusion in vertex colours, UV2 the cluster corners), `billboards.png` (per kind a row of
6 views at 256 px and above it a row of leaf cover, so bark stays untinted),
`crowns.png` (the leaves alone, for the core), `impostor.png` and `impostor-normal.png`
(8 × 8 views of 64 px per kind, side by side), `sprigs.png`, `bark.jpg`,
`bark-normal.jpg` (1K) and `trees.json`. Leaves and bark are photo-scanned CC0 textures
(ambientCG LeafSet016, Bark012; `apps/tools/asset-pipeline/models/textures/`), the leaves' colour neutralised
so the game's tint colours them.

**Pixels.** Trees overlap many deep, so on slow GPUs they cost by the pixel, empty ones too. The
quads are cropped to what their pictures show (`crops` in `trees.json`), and a tree out of a
level's range is dropped in the vertex shader (`distanceFade.ts`). Low has 3 quads a billboard.
The billboards, cores and impostors also have their corners cut (`outlines` in `trees.json`, 2026-12-26):
eight sides close round what each picture shows, for the impostors in each of their 64 views.
`models/treeOutlines.ts` works them out; `pnpm trees` runs it, and after changing a picture by hand
run it by itself. Leaf cards stay whole: cut, they cost more (PERFORMANCE.md, "Trees by their outline").
For nearby leaf clusters, `trees.py` measures the transparent border common to the four
sprigs and leaves eight texels for filtering. At load time `toCentres` scales the rotated
corner offsets and UVs about each card's centre by `crops.sprigScale`. This keeps the leaf
size, positions, lighting and collision shapes unchanged. Older metadata keeps the full card.

**Draw calls.** Cameras draw the billboards of all kinds in one mesh a tile
(`mergedBillboards`): each vertex names a corner of a quad or of the roof, and the shader
places it from the kind's crops (the kind in the tint's w), as `crossedBillboards` does on
the processor. The shadows still use a mesh per kind (Babylon's shadow pass would not run that
shader), in tiles of their own that only the scenery shade draws. The impostor is one mesh for
all kinds too; trunks, clusters and cores one per kind (2026-12-19: Medium ground 281 to 217
draws, CPU 20.7 to 15.7 ms at 4× slowed). Only the billboards cast shadows (alpha tested):
the shadow pass would not spread the clusters' corners (a `ShadowDepthWrapper` could).
First count from the RC pilot's spot, High: main 56 draws, 45k triangles; inside the wood
at `pilot=-450,-120`, 102 draws, 112k triangles; Low there, 26 draws, 13k triangles.

**Tile count (CPU).** Each kind and level has its own tiles over the whole map: 3,635 tree
tile meshes on Medium at Marshfield. Babylon does some work for every mesh, per camera, every
frame, even disabled ones (5.4 ms a camera headless on a desktop; a phone went from about
5 to 9 ms of CPU a frame, off 120 fps). So `field.ts` disables the tiles out of their
level's reach from both the camera and the aircraft, again each time either has moved 10 m,
and gives the scene a candidate list without them: 601 candidates, 1.4 ms.

**Next:** measure on the devices; marked areas for the near trees; baked normal maps for
the billboards and sprigs; leaves per species (needles for the spruce); KTX2.

### What is solid

Core `trees.ts` says how each tree stands (`treeShape`: kind, turn, tilt, size) to both the
renderer and the physics, so both have the same tree. `pnpm trees` also writes
`packages/core/src/data/trees.json`: per kind the trunk and the thick limbs (tapered), and a ball
per leaf cluster, as far out as its picture is at least half leaves. Past that are single leaves,
which an aircraft brushes through; between the clusters is air. Touching the rest is a crash.

A point looks up the trees in its 16 m cell, then, only within a tree's reach, the few parts in
its box of the model (12 x 12 x 12). On a desktop, among Marshfield's 13,277 trees: about 0.45 µs a
point at worst (0.15 before, as cylinders), some 0.01 ms a frame; 20 ms to build, once a map.

To see it: `/trees.html?solids=1` (`pnpm dev`) draws the solid parts in red over the near trees.

### Known problems

- **Near leaves turn.** Each cluster faces the camera with the world's up as its own up,
  which has no direction seen from straight above: flying over a tree, the leaves swing
  round.
- **Solid as drawn near, not far.** The solid leaves are the near trees' clusters. The
  billboards (all that Low draws) have leaf cards in other places in the same crown, and High's
  core fills the gaps between the clusters: an aircraft can pass there. One model for every
  level of detail would mend both.
- **Looks** still short of natural.
- **Loading and speed** not yet measured on the reference devices.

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

### Order

Steps 1 to 3 are largely done (see History); the fixed test spots with a baseline per
device, and smaller tiles, are still open.

1. Measure (Step 1).
2. Cheap wins (Step 2): view distance and fade, near-only shadows, distance thinning with
   every tree solid. Ships alone and should fix most of the Quest 3 gap.
3. One species end to end (Step 3 + 4): an oak with LOD0, LOD1 and an impostor, through
   the new module, beside the old trees. Measure, then the rest of the species.
4. The worker (Step 5), then trees beyond the square with world tiles.

The tasks are in [todo/trees.md](todo/trees.md).

### Step 4: a vegetation module

`apps/web/src/render/vegetation.ts`, out of `field.ts`, with the data side in core.

- **Tiles × levels.** Per tile one mesh per level of detail, each with its own thin
  instance buffer; Babylon's mesh LOD (`addLODLevel`) switches the whole tile per camera,
  so the radio screen and each view pick their own level. Near tiles are small (125 m) so
  the LOD0 ring stays tight.
- **No per-frame work.** Buffers are built once (or when the camera crosses a ring, every
  0.5 s like `worldTerrain.ts`) straight into `Float32Array`s: no
  `Matrix` objects per tree.
- **Floating origin.** The engine uses large-world rendering: tile meshes sit at the tile
  centre with instance offsets relative to it, and custom shaders (impostors, wind, fade)
  must work in Babylon's camera-relative world positions (`floatingOriginOffset`), not
  absolute ones.
- **Building off the main thread.** Decode and bucket the tree file in a Web Worker,
  returning transferable buffers per tile and level.

### Step 5: data and streaming

- **The tree file** has the header, tile index, species and seeds (Today, Store). Each tree's
  look comes from its seed (core `treeLook`). Left: building a tile at a time from the index.
- **Beyond the 5 km square.** `recipes.ts` sets `TREE_REACH = 2500` m (a 5 km square round the
  pilot, builder 10, 2026-12-23), as far as `field.ts` draws trees on High (Medium 1.5 km); it was
  1,000 m. That stopgap suits single POIs (an estimated 2 MB of trees at the most wooded, within
  the 15 MB per-airport budget), but scaling to fly-anywhere requires moving distant trees onto the shared
  Web Mercator `worldTiles` `z/x/y` grid—generated from land cover, impostor-only and sparser,
  streamed with the world terrain/imagery tiles, with each tile using its own local origin so
  float32 thin-instances stay sharp under floating origin. POI packages keep their dense near
  trees (TERRAIN.md step 4). Not solid until the physics loads tiles too.
- **Other vegetation later:** bushes and hedgerows as LOD0/LOD1-only instances near POIs;
  grass as a ground texture detail, never geometry, except possibly a tiny ring around the
  RC pilot on high.

### Presets

What each preset sets for vegetation (values to be tuned with Step 1's measurements):

| | Low (budget phone) | Medium | High (desktop) | VR (Quest 3, per eye) |
|---|---|---|---|---|
| LOD0 reach | 60 m | 100 m | 150 m | 80 m |
| LOD1 reach | 300 m | 500 m | 600 m | 400 m |
| Impostor reach | 1.2 km | 1.8 km | 2.5 km | 1.5 km |
| Density past LOD1 | 40 % | 70 % | 100 % | 60 % |
| Tree shadows | none (blob or none) | none | kept maps (to 1 km) | kept maps |
| Wind | off | off | on | off |
| Atlas size | 512 | 1024 | 2048 | 1024 |

Budget to start from: at most 40 tree draw calls and 150k tree triangles per main pass on
low, twice that on high; the radio screen at most a quarter of the main pass.

## Fairness: the cost

Making all 13,277 Marshfield trees solid instead of Low's 30 %, measured with core
`treeGrid` on a desktop (Node 26):

| Solid trees | Build | Lookup (worst case: every point below the treetops) |
|---|---|---|
| 3,992 (low) | 5 ms | 65 ns |
| 7,247 (medium) | 4 ms | 86 ns |
| 13,277 (all) | 5 ms | 105 ns |

About 26k grid entries, under 1 MB. With some ten contact points at 240 Hz that is about
0.25 ms of physics a second on a desktop, a few ms a second on a slow phone: negligible.
The tree file is already downloaded and decoded for the renderer. The real cost is in
drawing: full density must be drawn near the aircraft as well as near the camera, which
the distance rings above already budget for.

## Decisions

- **Fair:** every tree solid on every device (2026-12-11).
- **Our own scripts** for tree models (Blender, like the aircraft); revisit a foliage pack
  if the look falls short.
- **Branch:** work on top of the latest `ui-fast-forward`.

## History

### The first trees: primitive shapes

| Stage | Where | What it does |
|---|---|---|
| Generate | geodata (`pnpm build-place`), listed in the place's `place.json` (`features.trees`, read by core `place.ts`) | Land-cover raster over a 2 km square, a 9 m jittered grid, a tree per cell by stand density. Kind = shape (broadleaf, conifer) + 2 × place (upland, swamp, scrub). |
| Store | `apps/web/public/maps/<map>/trees.bin` | Int16 quads: x, z (dm), height (dm), kind. No header, no version, not sorted. Marshfield: 13,277 trees, 104 KB, mean height 15.5 m (6.7k upland broadleaf, 2.2k upland conifer, 3.8k swamp broadleaf, 0.5k swamp conifer, 84 scrub). |
| Load | `field.ts` `loadTreeFile`, core `decodeTrees` | Fetched once on the main thread, decoded into one JS object per tree. Fetched twice in effect: for the renderer and for the physics (`App.vue` `solidTrees`), sharing the promise. |
| Thin out | core `treeShown(index, share)` | Low 30 %, medium 55 %, high 100 % of trees, by index: the same share everywhere, near or far. |
| Place | `field.ts` `plantTrees` | Per tree a `Matrix.Compose` of trunk and crown on `heightAt`, with random turn, lean and shape; leaf colour by kind and place, summer and autumn kept per instance. |
| Draw | `field.ts` `tiled()` | Three meshes: a 4-sided trunk, a 6-sided cone, a flat-shaded icosahedron (20 faces). Thin instances in 500 m tiles: up to 16 tiles × 3 parts = 48 draw calls per camera pass. One untextured `StandardMaterial`, colour per instance. |
| Cull | `addLODLevel(reach, null)` per tile | Whole tiles hidden past 900 m (low) or 1.5 km (medium); never on high. No per-tree culling, no fog, no level of detail: a tile in view draws all its trees at full detail. |
| Season | `Field.setSeason` | Swaps the instance colour buffer (summer, autumn). |
| Shadows | `sun.ts` | Shadows `all` (high): every tree tile is a caster in a 4-cascade 2048 map out to 2.5 km; `onlyInCascade` draws a tile only into the cascades it reaches. |
| Scene | `scene.ts` | Large-world rendering (floating origin, 64-bit matrices); linear fog from 6 to 11.5 km, far beyond the trees. |
| Physics | core `world.ts` `treeGrid` | 16 m cells, trunk and crown cylinders. Solid trees are the share drawn (`shownTrees`), with no distance check. |

Each tree is about 14–28 triangles, so the full forest is roughly 300k triangles, drawn
again by every pass: the main view, the radio screen, and on high the shadow cascades its
tiles reach. A level look across the field can mean 150–250 tree draw calls and over a
million tree triangles a frame on high, before overdraw.

What was wrong with them:

- **Looks.** Faceted icosahedra and cones in flat colour, no texture, no leaf cards, no
  silhouette, no wind. Every broadleaf is the same blob scaled. From the ground view the
  wood line reads as green lumps; from above as a polka-dot pattern on the photo.
- **No level of detail.** A tree 2 km away costs as much as one 20 m away. High has no view
  distance at all. Low and medium cut whole 500 m tiles, so the cut is coarse and visible.
- **Thinning is the wrong way round.** Low drops 70 % of the trees evenly, including the
  ones beside the runway the player can hit, and keeps far ones nobody can tell apart.
- **Shadows cost the most.** Trees dominate the cascades; the far cascades draw thousands
  of trees for shadows a few pixels wide that the aerial photo already shows.
- **Physics depends on the preset.** Players on different devices fly into different trees
  (a problem for multiplayer and races), and trees past the drawn reach are still solid
  (TODO "Tree collision follow-ups").
- **Loading.** One object and up to three `Matrix` objects per tree on the main thread; the
  file has no header, so it cannot grow (species, more maps, tiles) without breaking.
- **Quest 3 and the RC view.** A level look across the field puts every tile in view at
  once (TODO "Bugs and checks": 44 fps on high, RC view 27).

### Step 1: measure

- A debug readout (dev only): tree draw calls, instances and triangles per pass (main,
  radio, each cascade), and frame time with trees on and off. Done: `render/treeStats.ts`,
  with `?debug=1`; tap it to hide the trees. First look (RC pilot along the runway, radio
  screen on): 234 tree draw calls and about 1.4M tree triangles a frame over six passes
  (main 97, radio 56, cascades 12, 12, 16, 41).
- Fixed test spots on Marshfield: RC pilot looking along the runway (the worst case),
  chase at 50 m and 300 m, high overview. Record each preset on a desktop, the budget
  Android phone and Quest 3 as the baseline.

### Step 2: cheap wins

Keep the meshes, change how they are drawn. Each item is small and measurable alone.
Done (2026-12-11) but for smaller tiles. From the RC pilot's spot on High with the radio
screen on, tree draw calls fell from 234 to 123 a frame (main 97 → 56, radio 56 → 27,
the far cascade 41 → 0); on Low it is 30 (main 20, radio 10).

- **A view distance for trees on high too** (e.g. 2.5 km). The scene's fog starts at 6 km,
  too far to hide it, so trees fade out themselves (dithered, in the material) over the
  last 10–20 % of their reach. Done: 2.5 km on High, an 8 × 8 Bayer dither (4 × 4 until 2026-12-16) over the last
  15 % on every preset (`render/distanceFade.ts`).
- **No trunks far away.** Trunk tiles get their own shorter reach. Done: 800 m. At 400 m the
  fade showed as a dotted row under the wood line across the runway; at 800 m a trunk is
  under a pixel wide even at 1080p.
- **Smaller tiles** (250 m, or 125 m within 500 m of the field): finer frustum and distance
  culling, but up to four times the tiles. Only together with the distance cuts above,
  or a level look across the field draws more calls than today.
- **Shadows near only.** Trees cast into the near cascades only (a test in
  `onlyInCascade`). Done: the first three, out to about 420 m (two would end at 200 m, inside
  the wood line seen from the pilot's spot); the photo already holds the far shadows. Since
  2026-12-15 there are no cascades: the scenery's shadows are drawn once and kept
  (`sceneryShade.ts`).
- **The radio screen draws near trees only.** Done: tiles with a part within 600 m of its
  camera. Its trees do not fade at that edge (the fade is per material, not per camera);
  in the small video the cut does not show.
- **Distance thinning instead of index thinning:** full density within the near ring
  around the camera and around the aircraft on every preset, the share applies only beyond
  both. Babylon's LOD measures from the camera only (in the RC view, the pilot), so each
  tile's dense part is switched on per frame when the tile is near the camera or the
  aircraft: a cheap test over some hundred tiles. Then make every tree solid in the physics
  (principle 2) and drop `shownTrees` from `App.vue`. See "Fairness: the cost" below.
  Done: rings of 300 m (Low) and 500 m (Medium) from a tile's nearest edge.

### Step 3: models with levels of detail, the oak first

Built in Blender by `apps/tools/asset-pipeline/models/trees.py` (or Geometry Nodes), exported as glTF with
every level as a named mesh, plus one texture atlas per season (KTX2 with a PNG fallback).

| Level | Distance (high) | Shape | Budget |
|---|---|---|---|
| LOD0 | 0–150 m | Trunk and main branches, leaf cards (6–8-triangle folded clusters) from an alpha-tested atlas | 600–1,500 tris |
| LOD1 | 150–600 m | Trunk, a few large cards on a low crown hull | 100–250 tris |
| LOD2 | 600 m–2.5 km | Impostor: one quad facing the camera, hemi-octahedral atlas (8×8 views from above the horizon), colour and normal | 2 tris |
| Beyond | — | Nothing: the aerial photo (or land-cover colour) shows the woods | 0 |

**The oak, end to end (2026-12-11; replaced, see "The trees now" below).** `pnpm trees` runs `apps/tools/asset-pipeline/models/trees.py` in Blender
and writes `apps/web/public/trees/`: `oak.glb` (meshes `oak_lod0`, 1,364 tris, and
`oak_lod1`, 240 tris, no materials), `oak-atlas.png` (four leaf clumps, neutral so the game
tints them per tree and season, and a bark strip right of u 0.875), the impostor views
`oak-impostor.png` (colour) and `oak-impostor-normal.png` (normal x, y in the view; blue =
leaves, so bark stays untinted), and `oak.json` (the impostor's grid, centre and radius).
In the game `render/vegetation.ts` draws every tree field.ts gives oak leaves (about half
the upland broadleaf trees) with it; all other trees keep the old shapes.
- **Impostor views are rendered in Blender** (Cycles, emission only, 8 × 8 views of 128 px,
  about 20 s), not baked in the browser: the files stay engine-neutral. The views use the
  game's axes as the glTF importer mirrors them (Blender (-x, z, -y)); up in each view is
  the world's up seen along it, as the shader builds it.
- **One material per level:** a standard material with a plugin (`TreeLook`) for the tint
  (a per-instance `tint` attribute, on leaves only) and the impostor (billboard, view
  choice and normal in the shader, on floating-origin positions), and the distance fade.
  Levels hand over with complementary dithers (`distanceFade.ts` fades in too).
- **Tiles by level:** LOD0 in 125 m tiles, LOD1 250 m, impostors 500 m.
- **Shadows:** LOD1 casts (alpha tested). The models take no shadows from the sun: LOD1's
  shadow fell on LOD0's cards inside the same crown and blackened it; normals that point
  out of the crown shade it instead.
- **Alpha test:** Babylon 9 tests the final alpha, so the leaf material needs
  `useAlphaFromDiffuseTexture`; without it the cards' clear parts were drawn black.
- **Tools:** the tree viewer (`pnpm dev`, `/trees.html`, now every kind's levels; `&season=autumn`,
  camera `&alpha=&beta=&radius=`); a test spot
  for the RC pilot, `?debug=1&pilot=-450,-120`, stands inside a wood west of the runway at
  Marshfield.
- **First cost**, from the RC pilot's spot on High: main 70 draw calls and 411k tree
  triangles (56 and 356k before the oak), radio 57 and 428k (27 and 203k). Most oaks are at
  LOD1 distance, 240 tris each against some 30 for an old tree. To measure on the devices
  before the other species; a lighter LOD1 (about 120 tris) or shorter LOD1 rings are the
  first levers.
- **Still to do:** the other species; KTX2 atlases (each species is 2.4 MB of PNG); alpha
  to coverage for the cards when antialiasing is on; blending the three nearest impostor
  views instead of the nearest (a view change can show as a pop when circling slowly).

- Species groups: oak, maple, birch, red maple (broadleaf); white pine, spruce or cedar
  (conifer); scrub. 3–4 variants each to start; more only if repetition shows.
- A flight sim is seen from above, so plain vertical billboards would look flat or vanish
  from overhead. Hemi-octahedral impostors cover every view down to straight down.
- Leaves: alpha test (cut-out), never alpha blend (no sorting). Alpha to coverage when
  antialiasing is on, so card edges are smooth.
- Autumn: per-instance tint as today, multiplied over a neutral leaf atlas; later a second
  atlas or a winter variant (bare branches) as another LOD0.
- Wind: sway in the vertex shader (Babylon material plugin) on LOD0 and LOD1 only, high
  preset only. A single scene uniform: no per-tree CPU work.
- Shadows: the shadow map draws LOD1 or a solid crown hull, not leaf cards, so alpha
  testing never runs in the shadow pass.
