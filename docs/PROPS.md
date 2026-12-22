# Props: the prop file and the object editor

> **For agents.** How the game's objects (playgrounds, barriers, bridges, race items) are described,
> edited and built. Nothing in this file is built yet, except the catalogue and the objects file
> (core `props.ts`). Placing objects on a map: RACING.md, "Map editor". Read "The three files"
> and "The prop file" before making any prop; "Plan" has the order. Open work: todo/maps.md.

Frank wants to look at an object in 3D, click a part and change it himself, or tell an agent
"make this wider" (2026-12-22). For that, an object is a list of named parts, in a file that
people, agents and tools all edit, and not a finished mesh.

## The three files

| File | Says | Written by |
|---|---|---|
| Prop file, `packages/core/src/data/props/<id>.json` | What an object is: its parts, colours, what is solid, where it came from | Object mode in the track builder, agents |
| Objects file, `packages/core/src/data/maps/<map>/objects.json` | Which objects stand where on a map, and its roads | The map editor in the track builder, geodata |
| Model, `apps/web/public/models/props/<id>.glb` and `-low.glb` | The triangles the game loads | Built from the prop file, never edited |

A map names an object only by its `kind`, the prop's id. So an object can be redrawn, or
swapped for an outside model, without touching any map.

All three use the same conventions, those of `PropBox` and `Structure`: metres, x right, y up,
z to the front; the origin is the middle of the base; `heading`, `pitch` and `roll` in radians
(the editor shows degrees). A part's `at` is its middle.

## The prop file

A small format of our own, like an SVG in 3D. A playground slide:

```json
{
  "version": 1,
  "id": "slide",
  "source": { "origin": "own", "licence": "own" },
  "surface": "concrete",
  "materials": {
    "red": { "colour": "#c8332b", "rough": 0.4 },
    "steel": { "colour": "#9a9da0", "rough": 0.35, "metal": 1 }
  },
  "parts": [
    { "id": "chute", "shape": "box", "at": [0, 0.9, 0.6], "size": [0.6, 0.05, 3], "pitch": -0.6, "material": "red", "solid": true },
    { "id": "rail", "shape": "tube", "path": [[0.28, 0, -1.1], [0.28, 1.75, -0.64]], "radius": 0.02, "material": "steel", "mirror": "x" },
    { "id": "rung", "shape": "tube", "path": [[-0.28, 0.3, -1.02], [0.28, 0.3, -1.02]], "radius": 0.015, "material": "steel",
      "repeat": { "count": 5, "step": [0, 0.3, 0.079] }, "detail": "high" }
  ]
}
```

- **Shapes, version 1:** `box` (size, rounded edges), `cylinder` (radius, top radius, height:
  also cones), `sphere`, `tube` (a radius along a path), `plate` (a flat outline with a
  thickness: signs, ramps, side panels), `lathe` (a profile turned about y: tyres, cones, bowls)
  and `group` (parts that move together). The same shapes `parts.py` makes for the quads.
- **`mirror` and `repeat`** keep pairs and rows as one part: changing one rung changes them all.
- **Ids are stable.** The editor, undo and agents name a part by its id (`frame/leg` in a group).
- **Solid parts make the collision boxes.** The physics only knows boxes: a `solid` box gives
  itself, a cylinder or plate the box around it, a tube one box per straight stretch. A list of
  `boxes` in the file replaces them when simpler ones do.
- **Low detail** is built from the same file: fewer sides on round shapes, and no parts marked
  `"detail": "high"`.
- **Outside models** have `model` instead of `parts`, with their boxes written by hand. They can be
  placed, scaled and recoloured, not edited part by part. `source` records author, page, licence
  and credit (RACING.md lists the sources allowed).
- **Not in it, on purpose:** formulas, scripts, cutting one shape out of another, and single
  triangles. An object that needs those is made in Blender or bought, and comes in as a `model`.

The catalogue fields in `props.ts` today (`source`, `surface`, `stretch`, `boxes`) move into these
files, and `PROPS` is read from them. Road kinds have no parts: their shape comes from the
centreline.

### Why our own format

| Option | Why not as the file we edit |
|---|---|
| glTF | Holds finished triangles: a tube's radius is gone. It is what we build to, so the game stays engine neutral |
| X3D | The closest to "SVG in 3D": boxes, cylinders and extrusions in XML. But large, with no loader in Babylon, and nothing for collision, mirroring or low detail |
| OpenUSD | Has basic shapes, but is made for film pipelines: heavy to read and write in a browser |
| OpenSCAD and other scripts | A program: a tool cannot safely write back "this part, 10 cm wider" |
| Blender files | Binary: no useful diffs, and Blender is needed to read or change them |

The cost of our own is one parser and one mesh builder, both small and in core.

## How it is built

- **Core** (no Babylon): the parser, which lists every problem as `parseMapObjects` does; the
  edits, each returning a new prop, with the builder's `History` for undo; and the mesh builder,
  which turns a prop and a detail level into vertices per material.
- **One mesh builder for both uses.** The editor shows its result at once; a script (`pnpm props`)
  writes the same result to the `.glb` files. So what is edited is what the game shows. This
  replaces the `props.py` planned earlier; Blender is not needed for props.
- **Object mode in the track builder**, not a new app: it has the game's renderer, picking,
  gizmos and undo. Open a prop from the catalogue or from an object on the map; click a part;
  move, turn or resize it by handles or numbers; change its colour; add, duplicate, delete. Show
  the solid boxes, the low detail version and an aircraft beside it for scale.

### Working with an agent

The builder's dev server also speaks MCP, the protocol that lets agents use tools, so Claude Code,
Codex and Antigravity connect to the same editor:

| Tool | Does |
|---|---|
| `selection` | The open prop, the picked parts and the camera: what "this" means |
| `read_prop` | The prop as it is now, saved or not, with its revision |
| `edit_prop` | Core edits by part id, all or none; refused if the revision is old |
| `picture` | The view as the user sees it, or from a given side |

- Agents edit through the editor, not the file, while it is open. Their edits go on the same undo
  list as the user's, and neither overwrites the other's.
- The chat stays in the agent's own window (the builder can sit beside it in VS Code). No chat
  panel or VS Code extension for now.
- It answers only on this PC: narrower than the rest of the builder, which paired devices can open.

## What it is not for

- **Aircraft** keep their Blender scripts: wings, bodies and props are sized by the flight spec,
  so making a wing bigger changes how it flies. Later, maybe: picking a part shows the spec or
  look value behind it, with sliders for those that only change the look.
- **Trees** keep `trees.py` and TREES.md. Their problem is how leaves look near and far, which part
  editing does not solve.
- **Detailed or organic things** (people, vehicles, statues): outside models.

## Plan

Each step is useful alone. After step 4, compare it with asking an agent in plain chat before
building more.

1. **Format in core:** parser, mesh builder, solid boxes; the kerb, tyre wall, footbridge and
   pillar as prop files, and `PROPS` read from them.
2. **`pnpm props`:** writes the models, high and low.
3. **Object mode:** open, pick, move, turn, resize, colour, undo, save.
4. **Agent tools:** the MCP server, tried on a playground slide made by Frank and an agent together.
5. **More props:** swings, climbing frame, container, tunnel, ramp; then outside models.
6. *(maybe)* Aircraft look sliders.
