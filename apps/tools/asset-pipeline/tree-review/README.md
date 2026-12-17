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
