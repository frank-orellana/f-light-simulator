# Outside models and data

**For agents:** read this before you build a bridge, a landmark, a building or a new area (asked by Frank, 2026-12-31).
Look in the Tiltshift library first: for a model, and above all for the data its models were made from.

## The Tiltshift library

`D:\dev\flight-simulator\data\tiltshift\` on Frank's PC: 2,156 landmarks as `.glb` and the sources of each. Its code and models
are open ([tiltshift-maps/tiltshift](https://github.com/tiltshift-maps/tiltshift), MIT), so from another computer read them there.
**Read only, shared by all copies:** never change, move or add a file; what you make of it goes into our own folders.

| Want | Look in |
| --- | --- |
| Is there a model? | `catalog/models.json`: `city`, `name`, place (WGS84), `file.triangles`. New York 807, San Francisco 354, Washington 260, Austin 240, Boston 201 |
| What was it made from? | `catalog/sources.json` (joined by the model's id), `links.json` |
| Which data is there for a city? | `catalog/datasets.json`: `city`, `name`, `url`, `terms`, `termsUrl`, `use` |
| How was it built? | `repo/cities/<city>/`: the recipe, with dimensions and the sources they came from |
| How do they fetch and join data? | `repo/docs/sources.md`, `repo/compiler/sources.py`, `dc_sources.py` |
| Look at it | `index.html`, or bring the `.glb` into the model editor |

- **Axes:** metres, x east, y up, **z south** (ours is north: turn z round, and the triangles' winding with it).
- **Place:** the catalogue's placement, never its camera centre. Heights count from the model's own ground: put it on ours.
- **What they are:** plain colours a corner, flat shading, both sides drawn, cables of six sides, no textures. Our city tiles hold
  plain colours too, so that is no loss there. Colours are a map's, brighter than real ones: match them to photos.
- **Left out by the conversion:** plants, shaders, night lighting, the fit to the terrain.
- **Check for yourself** size, direction and place against our photo, scan or the city's model. Take out the building it replaces.
- **As it is, or in our format** (Frank, 2026-12-31): a model from here or elsewhere that is good enough (looks, frame rate, size, licence)
  keeps its mesh and is used directly. One that must be changed, or that we make ourselves, is made in the model editor's format
  ([MODELS.md](MODELS.md)) from the beginning: don't edit an outside mesh. What the pipeline does by itself for every model (axes, place,
  colours to our light, hidden faces) is not a change. Our standard does not go down to fit a model.
- **Made or begun already:** ours stays if it looks and runs about as well, or better; being in the model editor is worth something in itself.
  Else take theirs: don't remake what is there and good.
- **Measure theirs before you trust it:** against the laser scan its Zakim is 3 to 13 m too low and the Key Bridge's piers are up to 20 m off
  (2026-12-31), so our four bridges stayed.

## The sources behind it

Follow them past the one model: a city's data serves the whole city, and a country's service every place in it. Prefer data that
the pipeline can fetch for any area (geodata, `CITIES` in core and `place/cities.ts`) to work by hand for one building. Used already:
Boston's 3D model of June 2026, Washington's of 2013, America's laser scans and aerial photos.

## Licences and the record

- Tiltshift's own work is MIT: its notice (`LICENSE`, `NOTICE.md`) goes with what we ship of it.
- **Each dataset has terms of its own.** Read them at the publisher before anything made from it ships; the catalogue's `terms` is a pointer,
  not proof. Not clear: say so and don't ship it.
- Photos and drawings marked as reference: to measure and compare by, never copied into the game.
- **A record for each model or dataset taken in**, in the same commit, in `apps/tools/geodata/src/provenance.json`: `id` (the publisher's, or the
  model's), `url`, `publisher`, `licence`, `attribution`, `coverage`, `acquired` (date), `transformations`, `assets` (what of ours is made from it).
