# Blender tree review

**Stopped** (Frank, 2026-12-29): no more work on these trees; to be deleted (docs/todo/trees.md, "remove all code of the old trees").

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

The scripts enable the extensions for the process; a factory profile may lack the extension
repository. Use execute calls with data supplied directly. Skip file pickers, drag/drop, node editor
actions, modal pivot picking and interactive weight painting.

- **Sapling 1.3.4**, the one used. `curve.tree_add` accepts the literal dictionaries in
  presets/*.py. The script reads the installed values and overrides them before execution, so a
  pending preset cannot overwrite the seed. Its separate leaves mesh has fixed UV quads.
- **Also probed:** Modular Tree 5.6.0 (`mtree.quick_generate` makes a bare branch mesh; leaf
  distribution and export unverified), Easy Tree 1.0.1 (`object.add_tree_tool` fails at
  operators.py:162 in Blender 5.3) and Ceiba 1.0.0 (sprig cards from images; a candidate for sprig
  comparisons).

Licences: all four declare GPL-3.0-or-later; some files (Sapling's black_oak preset) are
GPL-3.0-only. That does not establish rights to redistribute textures or baked derivatives: verify
provenance before shipping. No extension code or textures are vendored.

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

## In the game

The game draws pictures of the trees, never their meshes: the meshes of the first trial halved the
frame rate of a phone, and so are gone. `bakeSet.mjs` bakes O1, P1 and P3 into a whole tree set in the
game's own format, in a few seconds. From the repo root:

```powershell
$p = 'apps/tools/asset-pipeline/tree-review'
$b = 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe'
foreach ($id in 'O1','P1','P3') {
    & $b -b -t 8 --python-exit-code 1 -P "$p/generate.py" -- --master $id
    if ($LASTEXITCODE) { throw $id }
    & $b -b "../data/trees/review/$id-master.blend" -t 8 --python-exit-code 1 -P "$p/derive.py"
    if ($LASTEXITCODE) { throw $id }
}
pnpm exec node "$p/bakeSet.mjs"
```

It writes `../data/trees/blender`. To see it, run `pnpm dev` and add `?tree_set=blender` to the address,
or choose **Trees: Blender** in Geodata's 3D preview (the trees past the place change on a reload).
The released game has only its own set.

The set takes shapes and painted needles from here. Bark and oak leaves are the game's own CC0 photos
(`../models/textures`), since the add-on's pictures have no licence the game could use.
What it costs: docs/PERFORMANCE.md, "The Blender tree set".
