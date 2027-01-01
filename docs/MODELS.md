# Models: the model file and the model editor

> **For agents.** How objects are described, edited and built: props, vehicles, people, buildings
> and aircraft. Code: core `model/` (tests: `model.test.ts`); models in `data/models/`.
> Read "The three files" and "The model file" before making a model; "Plan" has what is open.
> Placing objects on a map: RACING.md, "Map editor". Open work: todo/maps.md.

Frank wants to look at an object in 3D, click a part and change it himself, or tell an agent
"make this wider" (2026-12-22). For that, an object is a list of named parts, in a file that
people, agents and tools all edit, and not a finished mesh.

## The three files

| File | Says | Written by |
|---|---|---|
| Model file, `packages/core/src/data/models/<id>.json` | What an object is: its parts, colours, what is solid, where it came from | The model editor, agents |
| Objects file, `packages/core/src/data/maps/<map>/objects.json` | Which objects stand where on a map, and its roads | The map editor, geodata |
| glTF, `apps/web/public/models/aircraft/<id>.glb`, and `props/<id>.glb` (high), `<id>-low.glb` and so on for models with pieces from outside | Triangles the game loads | Built from the model file, never edited |

A map names an object only by its `kind`, the model's id. So an object can be redrawn without
touching any map.

**Being in the library puts a model in no build.** A build carries the models its own maps and races place,
as data (CONTENT_RELEASES.md, "Build selection and delivery"), and the game draws them from their files.

All use the same conventions, those of `Structure`: metres, x right, y up, z to the front; the
origin is the middle of the base; `heading`, `pitch` and `roll` in radians (the editor shows
degrees).

## The model file

A small format of our own, like an SVG in 3D. The types and what each field means are in
`model/model.ts`. A plain playground slide (the built-in one, `slide.json`, has a tower and a curved chute):

```json
{
  "version": 1,
  "id": "slide",
  "source": { "origin": "own", "licence": "own" },
  "placing": { "surface": "concrete" },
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

- **Shapes:** `box`, `cylinder` (also cones and tapers), `sphere` (a ball; with `stretch` an egg, with
  `dome` its upper half: heads, helmets, caps, roofs), `tube` (a bar along a path;
  with a list of radii, one for each point, it tapers: a limb, a mast; a tree's has no end where that is wholly inside
  another `tube` or at `y = 0` or lower),
  `plate` (a flat outline with a thickness: signs, side panels), `lathe` (an outline turned about
  y: tyres, bowls), `wing` (one side of a wing or tail, with its control surfaces), `loft` (a body
  through rounded sections), `foliage` (a tree's leaves, below), `mesh` (a piece of an outside model, "Importing models") and `group`
  (parts that move together).
- **`foliage`** is a list of bunches of leaves (`clumps`, each x, y, z and how far it reaches, m) and not of cards. The
  cards are made from it (`model/foliage.ts`), so one list serves every level of detail: 2 a bunch in medium, 3 in high, and 3 folded ones in ultra; low
  has 2 for two bunches of three, 80 at most, a little larger (1.13 times up to 120 bunches): those that keep the crown's outline. A card
  stays in its place from one level to the next, and ultra's fold is as far before it as behind. A model
  with foliage has all four levels. A bunch's cards are 50 degrees apart or more and not quite through one point, each
  turned its own way, the same each time. `upright` keeps the picture's top up instead, for a picture of a spray and not
  of a round bunch (the oaks' and pines' from Blender).
  `crops` are the parts of the material's picture that hold a bunch each, as shares of it: left, top, right, bottom;
  the cards take them in turn. Its material needs a see-through picture and `bothSides`. The light takes the crown as
  one round mass. Made solid it is one box: add
  a hidden ball or egg for what can be hit instead.
- **`sides`** on a cylinder, a ball, a tube or a lathe: how round it is. Missing: by its size, which is coarse on something as
  small as a whoop's duct.
- **`bevel`** on a box: how far its edges are rounded off, m, in high detail. Its sides stay flat, and the strips
  between them are shaded round: 44 triangles in place of 12.
- **`flutes`** on a cylinder: the grooves of an old stone column, how deep as a share of its radius (0.1), in high and ultra detail. Every other of its `sides` corners lies in, so 20 make ten.
- **`arc`** on a lathe: turned only from one heading to another (rad, clockwise from the front) and flat at both ends: a curved wall, a stand, a dam. `sides` are then those along the arc.
- **`mirror` and `repeat`** keep pairs and rows as one part: changing one rung changes them all.
- **Ids are stable.** The editor, undo and agents name a part by its id, `railing/post` in a group.
- **Solid parts make what can be hit.** Each is a box in the physics, with the shape in it that is solid when
  that is not all of it (core `solidShape.ts`): a cylinder or a cone, a ball, a tube's stretches, and a wing with its
  taper and sweep are exactly as drawn; a lathe, a loft or a plate's outline (an arch) is as few stretches as follow it (a loft with `round` of 0.75
  or more is an ellipse across, else square). An outside piece is the box around it. **What is open is open:** a `hole` in a
  cylinder or a tube (a tyre, a pipe, a bent playground tube) and the opening of a turned ring or bowl can be flown into
  from a radius of 5 cm on; smaller ones are closed. A round part costs no
  more to check than a box, so make the real parts solid (a person's body and limbs, an aircraft's wing) and not a box
  round them all. A solid group gives one box around everything in it (a wire net), with no way through: for what looks
  open (railings, a truss), make the parts inside solid instead. Or with `"solid": "round"` one round shape, across
  whichever axis it is round about (a stack of tyres stands, a wheel lies). The editor's Solid button shows them.
- **Parts nobody sees** (`seen` `never`) can be solid: plain boxes that stand for a shape too fine or
  too hollow to hit as it is (a kart, a tunnel's walls). The editor shows them faint.
- **Levels of detail** (core `levels.ts`): every model has low and high; medium and ultra are for the few that need them
  (trees), and a model has one once a part names it. `"detail"` is the level a part is in, or a list: `"high"` leaves it out of
  low, `"low"` is a plain stand-in only there (the tyre wall's cylinders), `["high", "ultra"]` is in both; none: in all the
  model has. So beside parts for ultra, a part only for `"high"` is not in ultra.
- A map shows the level nearest to the scenery setting, of two as near the lighter (`levelFor`): with low and high alone,
  Medium scenery shows low and Ultra high. `modelMeshes` and `trianglesOf` choose so themselves.
- **Low and medium** have fewer sides on round shapes and no bevels. Low has at most 500 triangles for a model on maps (a
  test): square-edged stand-ins for rounded bodies.
- **`placing`** makes it an object for maps, in the catalogue (`props.ts`). Uses with other needs
  get their own block (`aircraft`, below), so one format serves them all.
- **`stretch` and `bends`** in `placing`: whether a map may size it along each axis, and curve it along its length,
  z, to follow a corner (`model/bend.ts`). Neither goes with turned collision boxes, nor `bends` with
  pieces from outside. Model such a piece straight, front to back, its ends flat, so pieces join.
- **`category`** is the shelf of the catalogue it is on ("The catalogue", below).
- **Every problem is reported**, with the part it is in, and a misspelt field is a problem.
- **To add one:** the file, its line in `model/models.ts`, and its Spanish name ("The catalogue"). The editor
  and the agent's tools write all three.

### Colours, textures and paint

| | How | State |
|---|---|---|
| Colour, shine, metal, glow, see-through | A material, per part | Built |
| Several colours on one object | A material per part, per side of a box (`faces`), or in turn along a repeat (a red and white kerb) | Built |
| Seen from both sides | A material's `bothSides`, for outside models of thin sheets that vanish from behind | Built |
| Pattern pictures: wood, tread plate, asphalt | A material's `texture`, repeated every so many metres; no stretching when a part is resized | Built. "Add a picture" under a material ("Pictures", below) |
| Leaves, wire, nets | A `texture` with `cutout`: nothing where the picture is see-through | Built |
| Stickers: numbers, logos, stripes across parts | A picture projected on the parts it touches | Later, in the editor |
| Free painting with a brush | One picture for the whole model, each surface with its own area in it, laid out by the tool | Later. Resizing a part after painting stretches its paint, so paint last |

### Pictures

- **To add one:** open a material in the editor, "Add a picture…": a PNG, JPEG or WebP, its name, and where it is from
  (our own, or a page that gives it as CC0). It is made at most 1024 pixels a side, kept in
  `apps/tools/asset-pipeline/models/surfaces` and listed in that folder's README with its page. Commit both with the model.
  By hand: put the file there and add its line.
- **To look at them:** the small picture beside a material, or "Pictures…" under the materials: each one large, its pixels,
  file size, graphics memory (uncompressed, with its smaller copies), how much is see-through, where it is from (the README's line), and the
  models and materials that use it, with the metres it covers. With a material open, "Use it in …" puts it there
  (`PicturesDialog.vue`).
- **The colour tints it:** white leaves it as it is.
- **`cutout`** draws a point or leaves it out, so it needs no sorting and costs little more than a solid surface; a part of the
  picture under 40% solid is left out. With `bothSides`, a leaf is lit alike from both sides, by the way its corners
  face. For glass use `opacity`. What a cutout lies on is never cut away behind it ("One surface", `covered.ts`).
- **In the game,** a model with pictures or outside pieces is drawn from its `.glb` (`needsGlb`), a draw for each material, where a
  model of plain colours takes one. So few materials, and pictures only where a colour does not do.
- **Not there:** normal maps, a picture turned or moved on its surface, and pictures on an object bent on the map (it shows
  the plain colours).

### Why our own format

| Option | Why not as the file we edit |
|---|---|
| glTF | Holds finished triangles: a tube's radius is gone. It is what we build to, so the game stays engine neutral |
| X3D | The closest to "SVG in 3D": boxes, cylinders and extrusions in XML. But large, with no loader in Babylon, and nothing for collision, mirroring or low detail |
| OpenUSD | Has basic shapes, but is made for film pipelines: heavy to read and write in a browser |
| OpenSCAD and other scripts | A program: a tool cannot safely write back "this part, 10 cm wider" |
| Blender files | Binary: no useful diffs, and Blender is needed to read or change them |

## How it is built

- **Core** (no Babylon): `model/model.ts` (types, parser), `place.ts` (groups, mirrors, repeats),
  `mesh.ts` (triangles, by part and material), `solids.ts` (boxes, size), `edits.ts` (each edit
  returns a new model; `editor/history.ts` keeps them for undo), `modelJson.ts` (the file's text).
- **One mesh builder for both uses.** The editor shows its result at once; the build writes the
  same to `.glb` (models with `placing` or `aircraft`). So what is edited is what the game shows. Blender is not needed.
- **Triangles go round so that (b - a) x (c - a) points out.** Babylon's own shapes go the other
  way, so a mesh made from them needs `Material.ClockWiseSideOrientation`. The `.glb` files don't:
  the loader sees to it.

### The editor

A page of the track builder, not a new app: `pnpm --filter race-track-builder dev`, then "Models"
at the top, or `http://localhost:5180/?model=<id>`. From an object picked on a map: "Edit this model", in another tab.

- Click a part, or pick it in the list; move, turn or resize it by handles or numbers; colour it;
  add, copy, group, mirror, repeat, delete; undo and redo. It can show the solid boxes, the low
  detail, and a person and any of the aircraft beside it for scale.
- **Model**, **Triangles** and **Solid boxes** in the bar each show or hide one of them: turn Model off for its boxes or its
  triangles alone. Its parts can still be picked then.
- **Shadows** (`modelShadows.ts`): on a ground and on the model itself, filtered as the game's scenery shadows and drawn once
  until the model changes. The sun is as high as over the National Mall at 10 in October (35°, core `sunAt`), from the
  model's right. The map fits the model, so edges are sharper than in the game, where a pixel is 29 cm.
- **Moving the view:** the model follows the fingers (or the right mouse button) exactly, at any distance: two fingers move it
  and zoom, one finger over the view's height is half a turn. The camera stops 3 cm from the point it turns about, never
  passing through it. To test touch by script, give Chrome more than one finger first (CDP `Emulation.setTouchEmulationEnabled`,
  `maxTouchPoints: 5`): with Playwright's `hasTouch` alone Babylon ignores the second.
- **On a phone** (`compact.css`: up to 900 px wide or 500 high) the view fills the page, under one row with the model, undo, redo
  and Save. Tools, Parts and the picked part open one at a time from the row at the bottom: under the view, or
  beside it when the phone lies down.
- What only an aircraft has (wing parts, roles, controls, masses, what only the pilot sees) shows once its category is
  Aircraft.
- Under the mouse, in 3D or in the list, a part (or all of a group) is tinted and outlined in both. Groups collapse in
  the list, remembered by the browser for each model; picking a part inside one opens it.
- **The list of parts** (`partSections.ts`) starts with what the view draws. Below, folded at first, are the parts only in the
  other levels of detail, with their triangles there, and those never drawn (weights, solids). A group stays in one piece: while any of
  it is drawn it is listed above, with its parts not drawn now faint.
- **Unsaved changes are kept in the browser** (`unsaved.ts`, as the track builder's are), one copy for each model: after a crash, a
  reload, a hot reload or opening another model they come back when the model is opened, as one step to undo; the rest of the
  undo history does not. If the file changed meanwhile, it asks which to keep. A model never saved comes back at its own
  address (`?model=<id>`), or by typing its name again under "New model". Saving, or undoing them all, drops the copy.
- An edit that would break the model is refused, saying why: what is on screen can be saved.
- **Save** writes the model file and its `.glb` files, and lists a new model in
  `model/models.ts`. Commit them together. An open track builder shows them once loaded again.
- **Delete** removes the open model's file, its `.glb` files, the pictures only it uses, its line in
  `models.ts` and its Spanish name. Refused while a map, course, another model or the code uses it, and
  the uses are listed; lines that only have its name are shown to be read first. A copy of all it removes
  is kept in `.cache/deleted-models/<id>-<time>` (not in Git): put the files back from there, or with Git.
- **An agent changes models through its tools** ("Working with an agent"). One without them edits the
  JSON file: the open editor shows the change at once, as one more step to undo; with unsaved work, it asks
  which to keep. After editing by hand, run `pnpm models --files <id>`. "Copy its name" gives
  `footbridge: railing/post` to paste to an agent.
- Code: `apps/tools/race-track-builder/src/ModelEditor.vue` and its panels, `modelView.ts` (3D),
  `modelsApi.ts` (the server side), `modelFiles.ts` (saving, deleting), `modelReferences.ts` (uses).

### The catalogue

How both pages of the track builder find a model: to open one, to add a copy of one to another, to
place one on a map or swap one for another.

- **Search** by words of the name, in any order, without minding accents or capitals; the category's
  name and the id find it too. Names that start with the first word come first. Enter picks the first; the
  arrow keys go through the pictures; Esc empties the search, then closes.
- **Categories:** aircraft, vehicles, people, racetrack, playground, buildings, bridges, fences, street,
  nature, forest, indoor (`MODEL_CATEGORIES`). Each shows how many the words find in it.
- **Sets** (`themes` in the file, from `MODEL_THEMES`): models from any category that make one kind of
  map together. Japanese garden and minigolf so far. The model editor ticks them, under Category.
- **Recent** has the last 24 picked in this browser. The list goes by name, by size or by triangles (the most first).
- **The one looked at** (pointed at, or with the focus) is large at the side, turning, with its size, triangles,
  solid boxes, where it came from, and the released maps and courses that use it: a model on none is in no build.
- **Pictures** are drawn from the models as they come into sight, so there are no files to update.
- **Season** (forest trees, here and in the editor's bar): shows them in spring, summer, autumn or winter. It
  changes only what is shown, never the model: materials named `leaves` or `needle…` take the season's colour, and in
  winter the leaves of all but the evergreens go. A new tree counts as an oak unless its needles are named so or it has
  a line in `forestTrees.ts` (`TURNS`).
- **Names:** English reads the id (`crawlTunnel` is "Crawl tunnel"); Spanish is in
  `src/i18n/modelNames.es.ts`, and a test finds a built-in model without one.
- Code: core `model/catalogue.ts` (search, uses), `ModelCatalogue.vue`, `modelPictures.ts`, `modelUses.ts`,
  `modelPieces.ts` (the shapes of outside pieces, for the pictures and the triangle counts).

### Finer models

`kartPro`, `scooter`, `bicycle`, `ornateLamp`, `cafeSet`, `kettleGrill`, `toolTrolley` and `raceTrophy` are the high
quality ones: 3,500 to 9,500 triangles, bevelled boxes, 24 to 48 `sides` on what is seen close by. Each has a
second set of parts of its own for low detail (`…Low`, `"detail": "low"`), under 420 triangles: past some 2,000, that
looks better than leaving parts out. Use a few on a map, not rows of them.

### Minigolf pieces

One lane system: 1.2 m wide over its borders, felt 6 cm up, both ends open at 1.2 m from the middle. So any
piece joins any other 2.4 m further on (a corner 1.8 m, a green 2.4 m). `golfRamp` climbs to
`golfLaneHigh`, 60 cm higher. The openings are 50 cm or more, wide enough for a racing drone. `golfFlag` is
a hole for anywhere. A test keeps the ends the same.

### Working with an agent

The builder's dev server speaks MCP, the protocol that lets agents use tools, at
`http://localhost:5180/mcp`, so Claude Code, Codex and Antigravity work in the editor the user has open:

| Tool | Does |
|---|---|
| `list_models` | Built-in models by text and category: id, name, size, where used |
| `selection` | The open model, the picked part, the camera, unsaved changes: what "this" means |
| `open_model` | Shows a model in the editor |
| `read_model` | The model as it is now, saved or not, with its revision, and how edits are written |
| `create_model` | A new model by id, Spanish name and category, or as a copy of another |
| `edit_model` | A list of core edits by part path, all or none; refused if the revision is old |
| `picture` | The view as the user sees it, or all of the model from a named side |
| `save_model` | Writes the open model, as the Save button |
| `delete_model` | As the Delete button, with the same refusals |

**To use it:** start the track builder, open the model editor (`/?model`), and start the agent in the repo.

| Agent | Its settings, in the repo | First time |
|---|---|---|
| Claude Code | `.mcp.json` | Approve `f-light-models` when it asks; `/mcp` shows it and connects it again |
| Codex | `.codex/config.toml` | Read only in a project that Codex trusts |
| Antigravity | `.agents/plugins/f-light-models/` (`mcp_config.json`) | |

- They name port 5180, whichever copy of the repo serves it, and **the tools change that copy's files**
  (the server tells the agent which). For a builder on another port: `TRACK_BUILDER_PORT=5186 claude`; for the
  other two, change the port in the file, without committing it.
- Start the builder before the agent. If it was not running, connect again (`/mcp` in Claude Code).
- **With the editor open**, edits go through it, not the file: one call is one step on the user's undo list,
  and nothing is written until a save. Only the open model can be edited. Opening, creating or deleting is
  refused while it would lose unsaved changes.
- **With no editor open**, reading, creating, editing and deleting work on the files at once, with no undo;
  `selection` and `picture` answer with the editor's address.
- **Several editor windows, on this PC and on paired phones and tablets:** the one last touched (or that last
  got the focus) answers, on whichever device; `selection` says where (`on`). To watch an agent work on a phone: open the
  builder there by the PC's network address, `?model`, and touch it; typing to the agent on the PC does not take it back,
  a click in the PC's editor does. An edit shows only in the window that answers until it is saved; then the others
  that show the model take it, or ask if they have changes of their own.
- A phone that sleeps may not answer (20 s, then the agent is told) or may lose its connection: then the next window
  last used answers, or the files with none open. It is back when its page is.
- Vite's websocket does not pass the guard of the server's pages, so `editorWindows.ts` asks it itself, at each
  call: an unpaired device's window never answers, nor one unpaired while open.
- Saving or deleting a model restarts nothing: the page, its undo list and the agent's connection stay. If
  the builder itself starts again, a call waits up to 8 s for the page to come back. A change in
  `packages/core` code or in the builder's settings may load the page again, which loses unsaved work.
- A revision is a hash of the model's file text, so the same for the open model and its file.
- `/mcp` answers only programs on this PC (`thisPc.ts`): the agent runs here. Not paired devices, and not web pages, by the
  connection's address, `Host` and `Origin`.
- The chat stays in the agent's own window (the builder can sit beside it in VS Code). No chat
  panel or VS Code extension for now.
- Code: `modelMcp.ts` (the tools), `modelEdits.ts` (the edits, and their description for agents),
  `editorWindows.ts` and `src/agentBridge.ts` (server and page, over Vite's websocket).
- After changing any of it: `pnpm --filter race-track-builder agent-trial` makes, changes, undoes, saves and
  deletes a model with a real client and a browser, across a restart, on a builder of its own. Look at
  its pictures in `.cache/agent-trial`.

## Aircraft: the model first, the physics from it

Frank's idea (2026-12-22), proved on the Cadet. Most of `AirplaneSpec` is measurements that can be
read off a model whose parts say what they are; the other aircraft still have hand-written flight
data ("Every aircraft has a model file", below).

| In the spec | Comes from |
|---|---|
| Wing, tailplane and fin: span, chord, place, incidence, dihedral | Measured: parts with the role wing, stabiliser, fin |
| Ailerons, flaps, elevator, rudder: chord, span | Measured: parts with that role |
| Body length, width, height; propeller centre and diameter; wheels, gear height and track | Measured |
| Centre of gravity, inertia | Worked out from the parts' masses and places |
| Mass | Typed when known (a kit's weight), else estimated from materials and volumes |
| Control throws, airfoil | Typed on the part: a shape does not say how far it moves, and an airfoil is chosen by name |
| Motor or engine, battery, propeller pitch | Typed, or picked from a list |
| Drag details, spoiler effect | Estimated from the shape, and corrected by hand where a real one is known |

- **A typed value beats a measured one**, and the editor shows which is which. The whoop and racer
  are tuned to real flight logs: their values stay as typed.
- **It makes a plausible aircraft, not a certified one.** The flight model works from spans, chords
  and areas, not from the air round the exact shape, so two wings that differ only in their tips fly
  alike. Tuning by flying stays.
- **Changing a shape changes how it flies.** So the editor shows the numbers that matter as they
  change (wing loading, balance point; stall speed later), and the flight tests run on the result.

### In the file

- **`role`** on a part says what it is: `wing`, `stabiliser`, `fin`, `fuselage`, `propeller`, `wheel`,
  `noseWheel`; for drones and helicopters `rotor` and `tailRotor`, which turn about their own height (y), and
  `camera`, an FPV camera the game tilts. One part each (the fuselage can be several, one behind the other); the wing, stabiliser and wheels mirrored.
- **`seen`** says who sees a part, when not everyone: `pilot` (the cockpit), `outside` (dark windows,
  which the pilot looks out through), `never` (a battery, there for its weight). On a group, all in it.
- **The cockpit** is a group with the role `cockpit`, seen by the `pilot`; its origin is the pilot's
  eye, so moving it moves the view. Surfaces are drawn from outside only, so from the seat the
  fuselage is not there: what the pilot must not see through (floor, sides, wall behind) needs
  parts in the cockpit; the pilot can look back too, so close the cabin all round. The editor's "From
  the seat" shows what the pilot sees. A model without a
  cockpit gets the game's plain one. In the Tourer and the piston helicopter the gauges, compass, yoke or
  stick, knobs and pedals are the game's (`cabin.ts`), in fixed places round the eye: keep the panel's face
  and the glare shield where they are. Cameras cut what is nearer than 5 cm: in a small cockpit put nothing
  that near ahead of the eye. A wing's `inside` is how much of it runs through the cabin: the pilot does not see that.
  The .glb joins a cockpit's plain colours in one draw, so use as many as you like; one that glows, shines as metal
  or lets light through costs a draw of its own.
- **One surface where two would be** (`covered.ts`): what a stripe, badge or sign covers of the part under it is cut away
  when the game or the .glb is built, else the two flicker from afar. Lay parts on one another as you like. The editor does
  it once your edits pause. It leaves what is under glass, turns, or only some views show: keep those apart. A test finds what flickers
  (`flickers`). Cameras help too: a near plane as far out as the view allows (`cameras.ts`).
- **What is inside a solid part is not drawn on a map** (`buried.ts`): a triangle goes when all of it is in one closed,
  convex, opaque part that moves and is seen with it, or against that from outside. So let posts and beams into each other
  freely; a hollow or L-shaped part hides nothing. Corners in one place with one normal are kept once. The picture stays the
  same: over the whole library 10 % fewer triangles and 17 % fewer corners. Not for aircraft: their pilot looks from inside.
- **`mass`** on a part, kg for all its copies. Put what is inside (battery, radio) in as parts too:
  they set the balance. Each is taken as solid and the same all through.
- **`controls`** on a wing: `aileron`, `flap`, `elevator`, `rudder`, from and to along the span, the
  share of the chord that moves, and the throw.
- **`aircraft`** holds what is typed: motor, battery, mixer, spoilers, and `mass` and `balance` when
  known (they beat the measured ones). Without a `motor` the file gives only the look, and the flight
  data stays in core: the Tourer, the drones and the helicopters.
- The model stands as parked, wheels on y 0. Core `measureAirplane(model)` (`model/aircraft.ts`) gives
  the `AirplaneSpec`, or says what is missing. The editor shows the main numbers.

### The Cadet proof (2026-12-22)

`data/models/cadet.json`, drawn as the Blender model it replaced. Its measured spec passes all 14 of
the Cadet's flight cases (`behaviour.test.ts`; sizes in `modelAircraft.test.ts`) and flies close to the
hand-written one (stall 27.6 km/h against 27.7); its drawn fin is larger (0.037 m² against 0.032) and
its inertia differs (pitch 0.111 against 0.094 kg·m², roll 0.085 against 0.123).

- **Trim is still set by flying.** Two motor angles were typed again, as on a real kit: 1.7° of right
  thrust, not 0.9°, for the larger fin; 4° of down thrust, not 2°, as the propeller pulls from below
  the balance. Any new shape will need that step.
- **The part masses are estimates**, not weighed, and the battery was placed so that it balances at a
  quarter of the chord, as a builder does. Weighing a real one would settle the inertia.
- **Dihedral:** drawn and flown at 7°, as today, to stand in for what a high wing adds. A model drawn
  with a real one's 4° would hold a bank less well until the flight model adds that itself.

**In the game** it is the Cadet 140 (the only one: Frank flew both). Core
`aircraft.ts` measures its spec when it is first asked for (`cadetSpec`).
`pnpm models` writes `models/aircraft/cadet.glb` with a node for each part that
moves, on its hinge (`aileron_L`, `prop`, `wing_R_inner`, …; `glb.ts`). For that:

- the propeller part holds the blades only, in one material: at speed it gives way to a disc;
- the cowl is a fuselage part of its own, seen from the cockpit; the material named `glass` is drawn
  in front of the body it lies on. The menu picture is taken by Blender
  (`pnpm models cadet`).

**Every aircraft has a model file** since 2026-12-23. For the ones that give only their look:

- **They are drawn to their flight data** (`modelAircraft.test.ts`): motors, rotor heads, propeller
  sizes and where they stand. Move one of those and the test says so; the look between them is free.
- A drone's rotors (one part, `"mirror": "xz"`) become `prop_0` to `prop_3`, each a pale disc when it spins.
- A helicopter's `rotor` and `tailRotor` hang on the turning heads of `render/heli.ts`, which draws
  their blur.
- **Until the `.glb` has loaded**, the game and the start menu draw the aircraft from its model file, low
  detail (`render/lowModel.ts`), so give the low detail the same colours and outline.
- What the FPV camera or the pilot sits in is `seen` `outside`. In the Tourer the cowl stops ahead of
  the instrument panel, and the last of it (`cowlBack`) is seen from outside only.

**Not measured yet:** V-tails, tailwheels, two wings, drones and helicopters.

## Models inside models

"Another model…" in the editor puts a copy of one model in another, as a group (`addModel`,
`takeAgain` in `edits.ts`). Never by reference: a change to the first would change, and could break,
every model that has it.

- The group's `from` names the model it was copied from. "Update the copy" takes that model again, as
  it is now: the group stays where it is, what was changed inside it is lost.
- Materials come along; one whose name is taken by another look gets a new name.
- Left out: what only its pilot sees, its roles, and in an aircraft its controls. A model with nothing
  solid (a parked aircraft) is one solid box on a map.
- Its outside sources go in `includes`, with their files and credits, and go when the copy does.

## Karts, cars, trains

The format suits them: wheels, wheelbase, track, mass and seat are parts and measurements like an
aircraft's. What is missing is the physics: core has flight models only. Something that drives
needs its own model (tyres, steering, suspension); a train that follows a line, and karts as moving
scenery, need little more than a path (`RoadPiece`).

## Importing models

When to keep an outside mesh and when to build in our own format: [SOURCES.md](SOURCES.md).

In the editor, "Bring in an outside model": a `.glb`, its new name, its longest side in metres, where
it came from and its licence (RACING.md lists the sources allowed). Then name its parts, paint and
place them, and save. Other formats (OBJ, FBX, `.gltf` with files beside it) go through Blender first.

- **Each piece becomes a part** of the shape `mesh`: one per object and material in the file, by the
  names it has there, all in the group `imported`. `piece` names it (`<file>/<name>`); `size` is the box it fills, so
  it is moved, turned, mirrored and stretched like a box.
- **Measured and hit as that box.** Core never reads the file: collision boxes, balance and flight
  data take a `mesh` part as its box. Solid boxes of a better shape are parts of our own, `seen`
  by `never`. A propeller measures as its box's diagonal: use our own blades where that matters.
- **As an aircraft:** put our own `wing` parts, with roles and controls, where its wings are, seen by
  `never`: the flight data comes from them. Then give its ailerons, elevator and rudder `moves`, and
  they turn on those hinges. A control that is not a piece of its own in the file cannot move.
- **Not reshaped inside**: "make the tube thicker" needs our own parts. A mesh in one piece must be
  cut first, in Blender for now. Pieces can be replaced by our own shapes one at a time.
- **Low detail** is the same shape unless parts say otherwise (`detail`): give it plain stand-ins.
- **No rounder Ultra level**: tried on the Tourer (2026-12-24), twice the sides on every round shape could not be
  told apart in chase or from the cockpit, and its file grew 76%. Add real parts in `high` instead.
- **Refused, saying why:** over 50,000 triangles, a picture over 1 MB, compressed files (Draco,
  meshopt), CC BY without a title, author and page. Bones and animation are left out.
- **Files:** the outside file as it came in `apps/tools/asset-pipeline/models/imported/<id>.glb`
  (`source.file`), its pictures in `surfaces/<id>-1.png`; commit them with the model. They are
  written when it is brought in, so delete them if you don't save it. Reader: `readGlb.ts`.
- **In the game**, objects on maps that have such parts load their `.glb`, and are not seen until then;
  our own shapes in plain colours are drawn from the model file.

### A model as a building of a map

Geodata takes a model of the library as a building when it makes a map's tiles (`apps/tools/geodata/src/place/libraryModel.ts`): the model says what it looks like,
the place where it stands (`Standing`: the ground it is counted from, metres east and north of there, heading, which of the open map's buildings it clears). `washingtonLandmarks.ts` has six to copy from, `hooverDam.ts` one that stands where no city's data is (its box goes in core's `CITIES`). `alcatraz.ts` puts four in place of a scan's own block.
A change in the editor is on the map once its tiles are made anew.

- **Colours only:** a city's tiles have no pictures, and a `mesh` part would come out as the box round it.
- **Windows by name:** `facades` in `Standing` gives a material a facade the game draws (`strips` of offices, `glass`), as Logan's control tower has (`loganTower.ts`). The rest stay plain walls,
  clean at any distance: right for dressed stone and painted steel. A material named `concrete` is poured concrete, with grain, stains and the lines between its lifts close up
  (`render/concrete.ts`); `facades` makes another material so, as the dam's powerhouse. Level tops of a library bridge's material named `lanes` are a road with white
  dashes between its lanes, along the longer side of each part (`laneCorner` in `render/facades.ts`): for a straight road, with none where a yellow line runs in its middle.
- **The ground is at height 0:** what starts within 5 cm of it goes down into a slope; what is higher, as a pool, stays where it is.
- **Hidden faces are dropped** as the tile is made (`hidden.ts`), so build of whole blocks and let them touch or go into each other; a gap of 1 cm between two shows both their ends.
- **Make full what nobody gets into:** a hidden block in each closed room, a wedge under stairs (group `inside` in the Capitol, the White House and the Lincoln Memorial). Else one flies about in there, and its inner faces are drawn.
- **The game asks each part alone** whether a place is solid: the first face over it has to be a top. So blocks that stand on or in each other go in parts of their own (`layers`), and a block
  over open air keeps its underside, seen or not.
- **A bridge** is a row of the table in `libraryBridges.ts`: its model, city, middle and heading, and `instead`, the strips that the laser scan and the city's own model leave out (`of`: its name in
  that model). Its height 0 is the sea, not the ground; its underside is kept, and it is cut in lengths of up to 300 m, each in the tile it stands in, so build the deck of repeated pieces no longer
  than that. Piers and pylons go down to about -3 m, or they end in the air over the water. Let its road end at the height where the scan's or the city's begins.
  End the strips along the deck's own end, askew if that is askew, a metre short of it, and give the asphalt the colour of the scan's road (`roof` in `scans/<name>.solids.json`), or the join shows. Where the city's model has a road
  that no scan has, at another height, `meets` says how far to move it (the Zakim's). Where it runs on to the ground, `banks` levels that to its height (the Golden Gate's approaches). No tree stands in the strips. In a scanned city remake the scan
  (`pnpm --filter geodata scan-buildings <name>`), then the tiles, then `pnpm places check-bridges <lat,lon> 2`.
- **A roof one goes under** (a canopy, a lamp's head) is one material all over, with a thin block on top for another: a block with `faces` of a second material becomes two open shells, and what is under
  the upper one is solid to the game, down to the ground. Bridges are exempt: their parts count together.
- **Cheap ornaments:** a cone (`topRadius` 0) flat on a wall takes 8 triangles, a disc 24; a `tube` of 3 `sides` makes a garland; `flutes` groove a column.

### A model the game places itself

The hangars, windsocks and PAPI units of the airfields are `hangar`, `windsock` and `papiUnit`. The game reads their files (core
`model/airfield.ts`, apart from the catalogue, which it does not carry) and stands copies as thin instances: one draw call for all hangars, one for all units.

- **`hangar`** is stretched to the walls of each flat-roofed hangar with one door on the map; those with a pitched, lean-to or round roof, or whose paints are known, are drawn with the houses (core `hangars.ts`, `render/houses.ts`) (22 x 8 x 26 m as drawn: change `HANGAR` with it), so keep its ornaments few and square.
- **`windsock`:** what is in the group `sock` turns and lifts with the wind, on the group's own pivot. The rest stands still.
- **`papiUnit`:** the box only. Its red and white light is the game's (`airfieldAids.ts`), and so is the circle round a windsock.

### Turning a building made in code into our own shapes

The six landmarks of Washington (`capitol`, `whiteHouse`, `lincolnMemorial`, `jeffersonMemorial`, `washingtonMonument`,
`wwiiMemorial`) came from geodata's code on 2026-12-30, by a script that is not kept: it knew how those were made. The code is gone. What worked:

- **Axes:** geodata's x east, y up, z north are a model's x, y and z as they are. Move the middle to the origin, and turn a
  building that stands askew until its own walls run along the axes, or nothing in it can be mirrored.
- **Pieces:** join corners at the same place, split into connected pieces, and sort the corners of each by height: a rectangle at
  every height is a box or `loft`, a ring a `tube`, an outline the same at two heights a `plate`, steps of one size a repeated box.
- **Copies:** the same piece at even steps is a `repeat`, round a middle a group turned, on both sides a `mirror`. This is what makes it
  possible to edit: the Capitol is 267 parts, not 2,000.
- **Levels:** all near parts in groups with `detail: 'high'`, the code's `far` shape in one with `detail: 'low'`; medium takes the nearest.
- **Check** by measuring from each corner of the old shape to the new surface (all within 0.12 m, but for the flags), then by pictures from each side.
- **Triangles rise** by a fifth to 2.4 times in the model (the Capitol 10,115 to 19,008): a flat sheet of 2 becomes a box of 12. On a map, without the hidden faces, it is 10,500.
- **Left out or simpler:** some of the Lincoln Memorial's ornaments; the World War II Memorial's ramps are straight pieces; flags blow due west.

### Turning an outside tree into our own shapes

There is no tool for it: the script that did our nine trees (2026-12-29) relied on how those were made. It works for
a tree whose limbs are plain tubes and whose leaves are flat cards; anything else is redrawn in the editor, or stays
a `mesh`. `glbPieces` (`readGlb.ts`) reads the file, `modelToJson` writes the model. What worked:

- **Wood:** join vertices at the same place, then split into connected pieces: each is a limb. Its rings are the
  vertices with the same v in the picture; a ring's middle is a point of the `tube`'s `path`, its mean distance from
  there the `radius`. Put the rings in order by radius, thickest first, where v does not run along the limb (Blender's).
- **Leaves:** each card is 4 vertices. Cards round one point are a clump: their middle, and half a card's longer side
  as its size. Loose cards: take the three nearest each other, from the outside in. The cards' picture corners are the `crops`.
  A picture of a spray, not a round bunch, needs `upright`.
- **Low:** limbs that don't fit in about 170 triangles go in a group with `detail` medium, high and ultra. The trunk gets
  8 sides, as low and medium halve them.
- **Then** compare pictures of old and new, and count triangles.

### Polishing a forest tree

After a tree is converted to tapered `tube`s and `foliage` (worked out on `spreadingOak`, then on the two Blender oaks
and the two pines, 2026-12-29), polish and optimize it without changing the file format:

- **Leaf atlas (512 × 512 PNG, 4 quadrants, under 120 KB):**
  - Build each quadrant as an asymmetric forked twig spray (2–3 sub-lobes with concave bays), not a concentric
    round rosette, so outer clumps break up cleanly without extra triangles.
  - Paint subtle dark woody inner twigs underneath the leaves (`rgb(104,96,82)` works cleanly under green tinting)
    and shade from darker inner leaves near the forks (`0.68–0.80`) to sunlit outer tips (`1.00–1.15`), with a
    small brightness/warmth spread across the four quadrants around a neutral-bright mean RGB (`~[202, 207, 184]`).
  - Keep **1 connected component per quadrant** (drop detached specks) inside a `5 px` border (`10 px` clear gap
    across the midlines), dilate RGB `8 px` strictly within each quadrant, and set clear pixels (`alpha < 8`) to
    `alpha = 1` with the bled/mean RGB so mipmaps never fringe or bleed across quadrants.
  - Keep tight opaque fill around **`~57–65%`** inside each crop box (avoid long outlier spurs that inflate
    transparent `discard` fragment work). Measure each quadrant's tight opaque bounding box (`alpha >= 32`,
    `+2 px` pad, clamped inside its quadrant) and write those four UV boxes into the foliage part's `crops`. List
    the texture's source in `surfaces/README.md`.
  - `pnpm --filter asset-pipeline broadleaf-atlas` rebuilds `leafClumps.png`, `oakSpray.png`, and the neutral
    `256 × 256` `oakBark.jpg` from the CC0 sources in `models/textures/` (via `leafAtlas.ts`), keeping the leaves
    bright and neutral-tinted so species greens and autumn colours stay vivid.
  - `pnpm --filter asset-pipeline leaf-atlas OUT.png A.png B.png C.png D.png` does the specks, borders, colour under the
    clear pixels and packing, and prints the `crops`; with one picture it cleans that one in its place.
  - Conifers share `coniferNeedles.png` (four branches of needles, near white): give each its colour in the material.
    A new picture has another mean colour: change the material's `colour` by the ratio, so that the tree keeps its own.
  - `pnpm --filter asset-pipeline needle-atlas` redraws it (`models/needleAtlas.ts` has the branches' shapes). Its fill is
    about 40%, not 60%: without clear gaps between the twigs, right into the middle, a card reads as one round leaf.
    Check that as much of it stays leaf at 64 and 32 px as at 512.
  - `pnpm --filter asset-pipeline willow-atlas` draws `willowCurtains.png` (four tall hanging curtain strips in a
    `4 × 1` atlas, `models/willowAtlas.ts`). Use `"drape": true` on the `foliage` part so cards hang vertically
    round the upright axis and stay stationary across `medium`, `high`, and `ultra`.
- **Textures for forests (GPU memory & draw calls):**
  - Size bark textures to **`256 × 256`** (`4×` less GPU VRAM and cache bandwidth than 512 × 512: `0.33 MB` vs.
    `1.33 MB` RGBA8 with mipmaps, ~17 KB JPEG).
  - Share one bark texture and one broadleaf (or conifer) leaf atlas across species where possible so instanced
    forest tiles stay in single batches.
- **Wood skeleton (`tube`s and `detail`):**
  - Put the sculpted wood in a `detail: ["medium", "high", "ultra"]` group: curved flared `trunk` starting below
    `y = 0` (`~-0.25`, `sides: 8`), staggered-height 4-point arched primary limbs (`sides: 5`), and polyline-anchored
    `twigs` (`sides: 3`, 2-point tapered tubes). Keep `hitTrunk` tall enough to meet the crown.
  - Add 3–4 ground-hugging buttress `roots` (`detail: ["high", "ultra"]`, `sides: 4`, tapering below `y = 0`).
  - Add a lightweight `woodLow` group (`detail: "low"`): 2-point tapered trunk + straight 2-point primary limbs
    (~55–60 tris, keeping the trunk top radius thick enough to tuck limb bases inside).
- **Prune buried interior clumps (overdraw is the main GPU cost in woods):**
  - Protect outer boundary/silhouette clumps and iteratively remove ~25–30% of the most heavily buried interior
    clumps (boosting remaining neighbors that lost overlap by ~`+4%`). On `spreadingOak` (`81 → 56` clumps),
    side-view average overdraw dropped from **`11.4 → 8.2` cards deep** (worst spike **`46 → 25`**) while
    silhouette coverage slightly increased.
  - A tree of hundreds of small clumps (`blackOak`, 407) needs merging, not only pruning: about 80 larger ones (70 for a
    conifer), chosen at the outline first and grown until the outline is as before. Leave a conifer more of its inner
    clumps than an oak: its crown is thin at the top and goes hollow.
  - Then look from above and below too: one clump moved into a gap there mends what the sides don't show.
  - Count both the opaque cards and every card's fragments per covered pixel (clear ones cost as well). From the side,
    aim at 9 or fewer fragments in ultra; the opaque ones are then about 5.
- **Solids:** `hitCrown` is a ball, or a cone with its top cut off (`topRadius`), that fits the crown's outline from the front, the
  side and above: small enough to leave little air in it, large enough to miss under about 10%. `hitTrunk` follows the drawn
  radius above the foot's flare and goes up into the crown. A trunk that forks low gets a solid, unseen `tube` for each leader.
- **Budgets and check:** target **`low <= 220` tris** (core test allows `500`) and **`ultra <= 1,200–1,500`**
  (`spreadingOak`: **`207` low / `470` medium / `758` high / `1,094` ultra**). Single-placement fantasy and
  landmark trees (not for tree sets) have higher limits — see `docs/TREES.md`, "In the model library"
  (`low <= 500`, `medium 1.5k–3k`, `high 3k–6k`, `ultra 5k–10k`). `foliage.ts` handles
  non-orthogonal card jitter, balanced center offsets, cycled `crops`, in-plane roll, folded ultra cards, and
  volumetric crown ambient occlusion (`COLOR_0`, cooler/dimmer deep inside and warm-bright on the sunlit crest)
  automatically across all four levels. Check all four LODs (`low`, `medium`, `high`, `ultra`) from `corner`,
  `front`, `top`, and `bottom` in the editor, then run `pnpm check`.
  *(To bump an existing texture cleanly while the editor is open, use a new filename; delete the old one once saved.)*

## What it is not for

- **The forests' trees.** They are drawn by the thousand in their own way (TREES.md). A single tree to place on a map can
  be a model: `tube`s with a list of radii for the wood and `foliage` for the leaves, as in all of
  "Forest trees" (TREES.md, "In the model library").
- **People, animals, statues:** outside models.
- **Not in the format, on purpose:** formulas, scripts, and cutting one shape out of another.

## Plan

Each step is useful alone. Done: 1 the format in core, 2 the build (`pnpm models`), 3 the editor,
5 the Cadet proof and the switch ("Aircraft"), and importing outside models. Open:

4. **Agent tools:** built ("Working with an agent"). Open: the trial, a model made by Frank and an
   agent together. Then compare it with asking an agent in plain chat (as the slide and the swings
   were made: files written by an agent and looked at in the editor) before building more.
6. **More models:** 177 first versions are in, on no map yet, for Frank to pick from and improve.
   Left: stickers and painting. Worth knowing about them:
   - `kestrel` is the Kestrel 160's look only: its flight data is still `KESTREL`. `motorGlider` and
     `aerobat` have flight data that measures and flies in a test, not in the menus; `biplane`,
     `lowWingTourer` and `businessJet` are parked only.
   - The barn, hangar, marquee, greenhouse and castle gate can be flown through; bridges have room
     under them; `ventDuct` and `hoopGate` are to fly through.
   - Room walls (`wallPanel`, `doorway`, `windowWall`) are all 4 m wide and 2.7 m high, with
     `staircase` to go with them.
   - The people are one figure with other clothes and arms; they do not move.
