# Trees and vegetation

How trees are made, loaded, placed, drawn, shadowed and made solid today, what remains to do,
and principles guiding the work. Ideas from [3D tree models for games](https://vi3w.in/guides/3d-tree-models-for-games):
leaf cards, LOD chains ending in billboards or impostors, instancing, a small family of models
varied by scale, turn and colour, and wind in the vertex shader.

## Today: clusters near, billboards, impostors far

The current implementation uses three levels of detail for each tree:

- **Near: modelled trunk and limbs with leaf clusters** (270-440 triangles): small pictures of a sprig
  that always face the camera (the vertex shader spreads each quad's corners, gathered at its centre,
  on the plane facing the camera), lit through from behind by the sun; on High also a **core**, the
  leaves alone on crossed billboards a little smaller than the tree (+12), so the crown is not see-through.
  Bark: a photo with its normal map.
- **Forest: crossed billboards, 6 quads** (12 triangles): six side views of a leaf-card tree of each
  kind, branches included, rendered in Blender.
- **Far: impostors** (2 triangles), hemi-octahedral, one picture for all kinds.

| Preset | Near | Billboards | Impostors |
|---|---|---|---|
| Low | none: billboards from the camera | to 300 m | to 900 m |
| Medium | clusters, to 100 m | to 500 m | to 1,500 m |
| High | clusters + core, to 150 m | to 600 m | to 2,500 m |

Each level hands over to the next with complementary dither fade.

**Kinds.** Each tree is assigned one of five models by species: spruces and cedars `spruce`;
pines and birches `tall`; scrub `bush`; other broadleaf trees `round` or `spread` (two variants).
The tint (species, place, season) colours the leaves; each model is scaled to the tree's height.

**Files.** `pnpm trees` runs `tools/models/trees.py` in Blender (about 30 s) and writes
`apps/web/public/trees/`: `trees.glb` (per kind `trunk_<kind>` and `clusters_<kind>` with occlusion
in vertex colours), `billboards.png` (per kind row of 6 views at 256 px), `crowns.png` (leaf texture
for the core), `impostor.png` and `impostor-normal.png` (8x8 view grid per kind), `sprigs.png`,
`bark.jpg`, `bark-normal.jpg` (1K), and `trees.json`. Leaves and bark are photo-scanned CC0
textures (ambientCG LeafSet016, Bark012), colour-neutralised so the game's tint colours them.

**Draw calls.** From the RC pilot's spot on High with radio screen on: main 56 draws, 45k triangles;
inside dense wood: 102 draws, 112k triangles; on Low: 26 draws, 13k triangles. Billboards are one
mesh per kind (shadows need each kind's picture in UVs); impostor is one mesh for all kinds; trunks,
clusters and cores one per kind. Only billboards cast shadows (alpha tested).

**Tile count (CPU).** Each kind and level has its own tiles: 3,635 tree tile meshes on Medium at
Marshfield. `field.ts` disables tiles out of their level's reach from both camera and aircraft,
re-checking each time either moves 10 m; this reduces candidates to 601 and CPU work from 5.4 ms
to 1.4 ms per camera on a desktop.

### How trees are placed

Trees are stored based on actual landcover data:

| Stage | Where | What it does |
|---|---|---|
| Generate | geodata (`pnpm build-place`), `place.json` `features.trees` | Land-cover raster over 2 km square, 9 m jittered grid, one tree per cell by stand density. Kind = species (broadleaf, conifer) + place (upland, swamp, scrub). |
| Store | `apps/web/public/maps/<map>/trees.bin` | Int16 quads: x, z (dm), height (dm), kind. No header. Marshfield: 13,277 trees, 104 KB, mean height 15.5 m. |
| Load | `field.ts` `loadTreeFile`, core `decodeTrees` | Fetched once, decoded into one JS object per tree. Used by both renderer and physics (`App.vue` `solidTrees`). |
| Place | `field.ts` `plantTrees` | Per tree a `Matrix.Compose` on `heightAt`, with random turn, lean, shape; leaf colour by kind, place, season. |
| Draw | `render/vegetation.ts` `tiled()` | Three mesh levels: clusters (270-440 tri), billboards (12 tri), impostors (2 tri). Thin instances in tiles: 125 m (clusters), 250 m (billboards), 500 m (impostors). |
| Cull | Per-tile LOD | Each level has its reach; tiles outside both camera and aircraft rings are disabled. |
| Season | `Field.setSeason` | Swaps instance colour buffer (summer, autumn). |
| Shadows | `sun.ts` | Billboards cast shadows (alpha tested) in first three cascades only (out to ~420 m). |
| Scene | `scene.ts` | Large-world rendering (floating origin, 64-bit matrices); dithered distance fade over last 15% of reach. |
| Physics | core `world.ts` `treeGrid` | 16 m cells, trunk and crown cylinders. All trees solid on all devices. |

## What remains to do

- **Leaves per species.** Spruce needles vs broadleaf cards; deciduous trees lose leaves in winter.
- **Marked areas for near trees.** The near clusters are expensive; use only near runways or points of interest.
- **KTX2 atlases.** Each species is 2.4 MB of PNG; compress to KTX2.
- **Baked normal maps** for billboards and sprigs to improve surface detail.
- **Alpha to coverage** for card edges when antialiasing is on.
- **Blending multiple impostor views** instead of snapping to nearest, to avoid visible pops when circling.
- **Wind animation.** Sway in vertex shader on LOD0 and LOD1, high preset only.
- **Measure on devices** to establish baselines and tune reach/density per preset.

## Before: primitive shapes (legacy)

Earlier trees used three simple geometric primitives:
- 4-sided stick (trunk)
- 6-sided cone (crown)
- 20-faced icosahedron (flat-shaded ball)

This approach had several issues:

- **Looks:** Faceted shapes in flat colour, no textures, every broadleaf identical. Appeared as "green lumps"
  from the ground, "polka dots" from above.
- **Performance:** No level of detail; a distant tree cost as much as a nearby one. No per-tree culling, coarse
  tile-level culling caused visible pop-in.
- **Physics mismatch:** Collision cylinders didn't match the visual mesh (icosahedron).
- **Fairness:** Thinning was preset-dependent; players on different devices hit different trees.

This system has been replaced by the current cluster/billboard/impostor approach.

## Principles

1. **Distance decides detail, not the preset alone.** Every device draws every tree near the aircraft
   and pilot; presets change how far each level reaches and how dense the far forest is.
2. **The physics sees one forest (fair across devices).** All trees solid on every device. Full density
   drawn near camera and aircraft, so nothing invisible is solid.
3. **A family, varied.** 3-4 models per species, varied by scale, turn, lean and colour per instance.
   Never a unique mesh per tree.
4. **Few draw calls, few passes.** Instanced per tile and level; only near trees cast real shadows;
   impostors never do.
5. **Engine-neutral content.** Tree models in glTF, built by script (like aircraft in `tools/models`),
   so other renderers can load them. Placement data stays in core.
6. **Measured.** Each step checked with `performance` reports and fixed camera spots per preset on
   reference devices.

## Fairness: the cost

Making all 13,277 Marshfield trees solid instead of Low's 30%, measured on a desktop (Node 26):

| Solid trees | Build | Lookup (worst case) |
|---|---|---|
| 3,992 (low) | 5 ms | 65 ns |
| 7,247 (medium) | 4 ms | 86 ns |
| 13,277 (all) | 5 ms | 105 ns |

About 26k grid entries, under 1 MB. With ~10 contact points at 240 Hz, that is ~0.25 ms of physics
per second on desktop, negligible. The real cost is drawing: full density must be drawn near aircraft
and camera, which distance rings already budget for.

## Decisions

- **Fair:** every tree solid on every device (2026-12-11).
- **Our own scripts** for tree models (Blender, like aircraft); revisit a foliage pack if look falls short.
- **Branch:** work on top of latest `ui-fast-forward`.

## Next steps (from TODO.md)

1. **Measure** on devices to establish baselines.
2. **Marked areas** for near trees (not across whole map).
3. **Remaining species** (billboards and impostors).
4. **Normal maps** for billboards (baked in Blender).
5. **Wind** (vertex shader, high preset only).
6. **KTX2 compression** for smaller downloads.
7. **Optimization** (alpha to coverage, multi-view impostor blending).
