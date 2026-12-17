# Blender tree review

From the repo root in Windows PowerShell, with Blender 5.3.1 and the installed
extensions in the usual user profile, run

```powershell
$p = 'apps/tools/asset-pipeline/tree-review'
& 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe' -b -P "$p/probe.py"
& "$p/review.ps1"
```

The probe uses the local oak experiments and reports failures independently.
Generation needs only Sapling 1.3.4. Each candidate starts a fresh process.
Use `-SheetsOnly` to reassemble existing renders. Outputs live in
`../data/trees/review` (O-review.png, P-review.png, the individual views,
stats and needles.png). Existing review outputs are overwritten.
No runtime assets or original experiments are written.

## What worked in background mode

All four modules reported enabled in the tested profile. The scripts explicitly
enable modules for the process. A factory profile may lack the extension repository.
Use execute calls with data supplied directly. Skip file pickers, drag/drop,
node editor actions, modal pivot picking and interactive weight painting.

- **Sapling 1.3.4**. curve.tree_add accepts the literal dictionaries in presets/*.py.
  The script reads the installed values and overrides them before execution so a
  pending preset cannot overwrite the seed. Sapling Tree evaluates the branch
  curves with its bark profile and sweep. Its separate leaves mesh has fixed UV
  quads. The existing oak baking file also contains these groups and black oak
  clusters. Use this path for repeatable, textured comparisons.
- **Modular Tree 5.6.0**. mtree.quick_generate with OAK, seed 13 and add_leaves
  disabled produced a 79,215-face mesh with no material. It uses native m_tree,
  custom nodes and tree/leaf presets including OAK and PINE. The bundled
  geo_nodes_2_93.blend contains twig, leaves_distribution and TexturesCom images.
  The bare mesh test establishes a second branch generator. Leaf distribution
  and export remain unverified.
- **Easy Tree 1.0.1**. object.add_tree_tool appends Simple Tree Generator
  but fails writing the season ID property at operators.py:162. The library
  contains skeleton, twig, leaf, season, wind and mesh groups, Bark001 and
  LeafSet014/017/024 PBR sets. Tall, thin, dead and large are operator presets.
  Direct group loading is possible. Setting the modifier inputs needs a separate
  Blender 5.3 compatibility test.
- **Ceiba 1.0.0**. ceiba.create_card_from_files accepted oak_sprig.png.
  Curve Bend, Scatter and Wind group builders all succeeded. The extension
  takes external images. Cross assembly, scatter realization and painted masks
  were not tested. It is a candidate for sprig comparisons after selection.

All four manifests declare GPL-3.0-or-later. Individual files such as Sapling's
black_oak preset carry GPL-3.0-only notices. These declarations alone do not
establish redistribution rights for textures or baked derivatives. Verify
provenance separately before shipping. No extension code or textures are vendored.

## Reading the sheets

The camera looks horizontally, down 40 degrees and straight down under one sun
and sky. Each orthographic frame fits the projected vertices, so compare height
labels for scale. Counts use evaluated wood and foliage triangles, rectangular
leaf faces and unique assigned materials. They describe the source scene.

O1, O2 and O3 explore black, Cambridge and coast live oak forms with their
cluster images and oak bark. P1 to P3 are eastern white pine studies adapted
from Monterey pine with different crown shapes, clear trunk lengths, branch
rings and pine bark. A seeded transparent shoot carries five-needle bundles
(roughly 5 to 8 cm at nominal card size). See PRESETS and build in generate.py
for all overrides. Inspect needles.png at full resolution. Whole-tree denoising
softens fine needles. Check close-up intersections and the thin leaders before
approving a master.

## Performance handoff after visual selection

Keep the selected source and seeds. Derive branch detail by thickness and
importance, collision proxies and larger baked sprigs with separate tint masks.
Compare rectangles against fitted, folded and crossed cards at matching views
and projected coverage. Retain the existing billboard and multi-angle impostor
pipeline for distance. Measure crossover distances per device. Record triangles,
alpha overdraw, draw calls, resident texture bytes, CPU time and FPS on fixed
desktop and Quest 3 routes with pnpm bench and device profiling before setting
budgets. Material counts alone cannot predict draw calls or frame rates.

## Four-tree optimization trial

Run from the repo root after generating the reference sheets. This overwrites
the review derivatives under ../data/trees/review. Run the GPU test separately
from pnpm bench and other GPU work.

```powershell
$p = 'apps/tools/asset-pipeline/tree-review'
$b = 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe'
$ids = 'O2','P1','O1','P3'
foreach ($id in $ids) {
    & $b -b -t 8 --python-exit-code 1 -P "$p/generate.py" -- --master $id
    if ($LASTEXITCODE) { throw $id }
    & $b -b "../data/trees/review/$id-master.blend" -t 8 --python-exit-code 1 -P "$p/derive.py"
    if ($LASTEXITCODE) { throw $id }
}
& $b -b --factory-startup --python-exit-code 1 -P "$p/package.py" -- @ids
node "$p/measure.mjs"
& $b -b --factory-startup --python-exit-code 1 -P "$p/distance.py" -- @ids
& "$p/compare.ps1"
```

Each packed master preserves the source curves, cards and textures. For each
ID open comparison.png in its folder. Inspect rect0.glb and rect1.glb for the
recommended near and intermediate meshes. The fit and fold GLBs use the same
centres and orientations. All are normalized to one tree height. model.json
records source height, card counts, triangle counts, frame and directions.

- The branch sweep retains more sides on thick wood and lowers the radius
  cutoff on long limbs. The two levels use different cutoffs and foliage cell
  sizes. There is no whole-tree decimation. The new tubes approximate the
  control paths without the master’s Bezier smoothing.
- A transparent bake of 28 nearby source cards represents a leafy spray.
  The rotated spatial grid blends the mean with a source shoot. Each cluster
  gets a seeded orientation fixed in model space. mask.png retains coverage
  separately. Fitted octagons cut the clear corners. Folded cards use a ridge.
  Very close views can expose repeated sprays and thin disconnected tips.
- solids.json holds tapered wood segments and coarse foliage spheres in game
  axes. Verify contact behavior in flight before adoption. The distance folder
  holds six billboard views with leaf masks, 64 hemi-octahedral views and
  normals with the leaf channel. WebGL renders the rectangular LOD0 using
  the production view directions, cell sizes, crop and dilation functions.
  Each trial has its own frame. These are review atlases, outside the live
  multi-species texture layout. No transition distance was selected.

### Desktop measurements on 16 December 2026

Chromium WebGL2, ANGLE D3D11, RTX 2060, 1280 square, 64 trees in an 8 by 8
grid with two instanced draws. Bark and spray use two 512 square RGBA8
textures with mip chains (2.67 MiB combined per tree type, shared across
instances and detail levels). The separate mask is offline. No shadow,
wind, terrain or physics pass. Views rotate among ground, 40 degrees and
overhead. Scale fits each species' bounding sphere, so projected areas vary.
Compare shapes within one model most directly.

| Tree | Rect triangles L0 / L1 | Rect cards L0 / L1 | Rect ms L0 / L1 | Fit ms L0 / L1 | Fold ms L0 / L1 |
| --- | ---: | ---: | ---: | ---: | ---: |
| O2 | 26720 / 5644 | 6146 / 1273 | .658 / .275 | .900 / .313 | .892 / .333 |
| P1 | 8838 / 1990 | 2139 / 429 | .442 / .221 | .542 / .238 | .571 / .271 |
| O1 | 34728 / 7634 | 5365 / 1220 | .729 / .342 | 1.012 / .375 | .917 / .400 |
| P3 | 9598 / 2500 | 2424 / 468 | .442 / .229 | .583 / .267 | .538 / .267 |

All variants reached 60 FPS in a separate 30-frame browser-paced pass. The
table reports elapsed time per 64-tree frame from the median of five batches
of 24 frames after warmup, including amortized synchronous readback. These are
throughput measurements. CPU submission measured 0 to .004 ms per frame,
near timer resolution. results.json includes all five times, mesh buffer
bytes, measured paced FPS and reciprocal batch throughput.

At 40 degrees additive coverage counts fragments before depth and alpha
rejection (saturates at 255 layers). O2 L0 fitted cards reduced estimated
coverage from 4.31M to 2.32M fragments and P1 from 4.20M to 2.43M, yet
rectangles were faster in this run. Keep both choices for mobile/Quest tests.
Use O2 and P1 rectangles for the next in-game comparison. Check pine tip
continuity and crown thinning across LOD transitions. No Quest measurements
or in-game candidate frame rates are implied by the simulator baseline.

## Live trials in the game and Geodata

From the repo root run `pnpm --filter @f-light/web dev`. Use the port Vite prints.
The local GLBs must be under ../data/trees/review or the corresponding F_LIGHT_DATA
directory. The dev server exposes only the 24 named GLBs. No experimental assets
are in the production build. The original trees are the default.

Open Geodata's **3D Preview** for a built place. Its shortcut uses port 5173.
If another checkout occupies that port, use the new server's URL with
`?preview=marshfield&tree_model=new` or substitute the place slug. Draft places
require the Geodata server (default 8790). Under **Nearby trees** choose
**Focus oak** or **Focus pine**, then **Original** or **Experimental**.
Switching rebuilds scenery at the same camera position. Wait for the foliage
status and load activity to settle before comparing FPS, CPU, draws and triangles.
Zoom out through the transition and check the scene from overhead too.

For free flight append `?tree_model=new` or `?tree_model=old` to the game URL.
Use Medium or High scenery. Low uses the original billboards from the camera.
Selecting the experiment in a Low preview sets that preview to Medium.

| URL key | Choices (first is default) |
| --- | --- |
| tree_model | old, new |
| tree_oak | O2, O1 |
| tree_pine | P1, P3 |
| tree_lod | 1, 0 |
| tree_card | rect, fit, fold |
| tree_range | 35, 60, preset (100 m Medium or 150 m High) |

This is a visual trial. One fixed-card level replaces near place trees within
the selected range. Broadleaf and scrub positions use the oak, conifers use
the pine. The original distant vegetation, shadow casters, world tiles and
collision remain. Shape changes at the transition and visual differences
from collision are expected. Missing models fall back to the original set.

### Repeat the measurements

Run the UI test and then the game trial separately. The UI test uses an
isolated local server by default. Set TREE_PREVIEW_URL to a running dev URL
including its trailing slash to exercise local Geodata and world streaming.

```powershell
pnpm exec node apps/web/e2e/treePreview.ts
$env:TREE_PRESET = 'medium'
$env:TREE_CASES = 'old,close,mid,new,repeat'
$env:TREE_SCENES = 'woods'
pnpm exec node apps/web/e2e/treeTrial.ts
adb devices -l
# Replace SERIAL with one or more authorized device serials, Chrome in front
pnpm exec node apps/web/e2e/treeTrial.ts SERIAL
```

The trial writes per-scene JSON and PNG under apps/web/.perf/tree-trial-*.
It uses the benchmark's summer Tourer at Marshfield with external world and API
traffic blocked. old and repeat are controls. close, mid and new test LOD1
rectangles at 35 m, 60 m and preset range respectively. near tests LOD0,
alternate uses O1/P3, fit and fold change cards, all at 35 m. TREE_SMALL=1
requests 720 by 360. Check recorded dimensions. Leave it unset for 1280 by 720.
Use TREE_SCENES=flight for the moving route. Slow devices stop after 15 seconds
per sample. Avoid comparing incomplete routes.

### USB and desktop results, 17 December 2026

Medium woods FPS at 1280 by 720, Chrome on Android via ADB and Chromium
on desktop. Dashes indicate combinations without a comparable final run.

| Device | Original | 35 m | 60 m | 100 m | Original again |
| --- | ---: | ---: | ---: | ---: | ---: |
| RTX 2060 | 60.0 | 60.0 | — | — | 60.1 |
| Galaxy S21 Ultra | 60.2 | 58.1 | 48.1 | 38.7 | 60.0 |
| kPad | 6.9 | 3.5 | 2.1 | 1.9 | 6.9 |
| BV4900 Pro | 2.0 | 0.5 | — | — | 2.0 |

The BV controls came from the earlier sweep. Its 35 m retry after an interrupted
run captured only eight frames. The kPad captured 53, the S21 and desktop 240.
At 35 m the S21 p95 frame interval rose from 20.6 to 23 ms, the kPad from
263 to 531 ms. Median script time went from 8.9 to 8.3 ms and 18 to 18.7 ms
respectively. Draws fell from 284 to 222, estimated scene texture memory from
146.6 to 140 MiB, while submitted triangles went from 364k to 831k.
The 700-frame Medium flight route reached 60 FPS on desktop and 59.9 on the
S21 at 35 m. Much of that route is above the fixed foliage range.

On S21 High at 35 m, O2/P1 LOD1 rectangles reached 53.1 FPS, O1/P3 51.5,
fitted 51.0, folded 40.5 and O2/P1 LOD0 rectangles 36.5. The original fell
from 59.7 to 49.6 across this sweep. Treat small differences as inconclusive.
Keep the original default, especially on low-end devices. Use the 35 m trial
to investigate tighter culling and cheaper geometry before wider adoption.
