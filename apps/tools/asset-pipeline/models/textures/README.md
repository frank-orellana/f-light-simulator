# Tree textures (sources)

Photo-scanned textures for the trees (`apps/tools/asset-pipeline/models/trees.py`), 1K versions, from
ambientCG, under CC0 (public domain, no attribution required):

- `LeafSet016_*`: green oak leaves, colour and opacity: https://ambientcg.com/view?id=LeafSet016
- `Bark012_*`: oak bark, colour and normal map (OpenGL): https://ambientcg.com/view?id=Bark012

`trees.py` composites the leaves into clumps in its photo atlas, their colour neutralised so the
game's per-tree tint (kind and season) still colours them. The bark goes into the atlas's bark
strip, and as it is (colour and normal map) onto the modelled trunks.
