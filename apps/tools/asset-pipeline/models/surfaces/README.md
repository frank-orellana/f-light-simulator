# Pictures for model materials

Pictures (`.jpg`, `.png`) that a model file's material may name as its `texture`
(docs/MODELS.md): wood, tread plate, asphalt. They repeat over a surface, so use seamless ones.

- Each goes inside every model that uses it: 512 × 512 and under 200 KB is plenty.
- Only our own or CC0 ones (ambientCG, Poly Haven), each listed below with its page. "Add a picture" in the
  model editor writes the line, makes a large picture smaller, and says when a name is taken.
- See-through places (leaves, wire) need a `.png` and `cutout` in the material's `texture`.

Pictures named `<model>-1.png` came inside an outside model (docs/MODELS.md, "Importing models"): their
source and licence are in that model's file.

## The pictures
- `oakBark.jpg`: CC0, <https://ambientcg.com/view?id=Bark012>, built neutral and `256 × 256` by `models/broadleafAtlas.ts`
- `oakSpray.png`: CC0, <https://ambientcg.com/view?id=LeafSet016>, built by `models/broadleafAtlas.ts`
- `coniferNeedles.png`: our own, drawn by `models/needleAtlas.ts`; four branches of needles (2 × 2), for every conifer
- `willowCurtains.png`: our own, drawn by `models/willowAtlas.ts`; four vertical hanging curtain strips (4 × 1), for `weepingWillow`
- `leafClumps.png`: CC0, <https://ambientcg.com/view?id=LeafSet016>, built by `models/broadleafAtlas.ts`
