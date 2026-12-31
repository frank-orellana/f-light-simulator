# History: apps/tools/asset-pipeline/tree-review/README.md

Moved out of apps/tools/asset-pipeline/tree-review/README.md on 2026-12-26. Not default reading. The folder was deleted on
2026-12-31, with all code of the old trees; the last commit that has it is `b1166809`.

## From "What worked in background mode"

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

- **Sapling 1.3.4**. curve.tree_add accepts the literal dictionaries in presets/*.py.
  The script reads the installed values and overrides them before execution so a
  pending preset cannot overwrite the seed. Sapling Tree evaluates the branch
  curves with its bark profile and sweep. Its separate leaves mesh has fixed UV
  quads. The existing oak baking file also contains these groups and black oak
  clusters. Use this path for repeatable, textured comparisons.

All four modules reported enabled in the tested profile. The scripts explicitly
enable modules for the process. A factory profile may lack the extension repository.
Use execute calls with data supplied directly. Skip file pickers, drag/drop,
node editor actions, modal pivot picking and interactive weight painting.
