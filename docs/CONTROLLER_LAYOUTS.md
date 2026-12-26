# Controller layouts and browser mappings

> **For agents.** Why the controller database keeps layouts and browser mappings apart (Frank's
> ask), and the rules. Core module: `packages/core/src/controllers/layouts.ts` (tested in
> `test/controllerLayouts.test.ts`); types in `db.ts`; editing in `edit.ts`. Matching at runtime
> and the rest of the database: CONTROLLER_DB.md.

## What Frank asked for

A controller's **layout** (its inputs, what kind each is and what it does in the game) is the
same whichever browser opens it. Its **mappings** (which raw channel each input arrives on)
differ per browser, and usually one mapping for any browser is enough, with a browser's own
mapping only where that browser reads it differently. The **actions** belong to the controller,
not to a mapping: changing them, or the layout itself, applies to every mapping, and the app has
to say so.

His table, one per layout:

| Input | Kind | Actions | Any browser | Chromium | Gecko | + add |
| --- | --- | --- | --- | --- | --- | --- |
| SA | switch, 2 positions | arm motors, gear | axis 5 | default | axis 6 | |

## The words

| Word | What it is |
| --- | --- |
| Controller | the product: RadioMaster Pocket (`ControllerModel`) |
| Input | one physical control by the maker's name (SA), its kind, positions, place on the drawing and **actions** (`KnownInput`). Shared by every layout and mapping of the controller |
| Layout | one way the controller reaches the game ("RadioMaster Pocket, USB"), with the names the device goes by in any browser (`ControllerLayout`). Another layout only for another way in (Bluetooth, Betaflight on a Tinyhawk) or a use that reads differently |
| Mapping | where each input arrives in some browsers, systems or platforms (`BrowserMapping`). The one for **any browser** is the default; the others list only their differences |

## Records

```ts
interface ControllerLayout extends Fact { id; modelId; kind; via?; notes?; names: string[] }
interface BrowserMapping   extends Fact { id; layoutId; when: MappingFor; channels: ChannelFact[]; absent?: string[]; notes? }
interface MappingFor { browser?; minVersion?; maxVersion?; os?; platform?; standard?; axes?; buttons? }
interface LayoutDb { models; inputs; layouts; mappings; issues }
```

- **Names live on the layout.** A controller key or Gamepad id says which device it is, not which
  browser. Which mapping fits is then only the browser, system, platform and counts in `when`.
- **Any browser** is a mapping with no browser, OS or version (`isAnyBrowser`). It may still name a
  platform (the Quest remotes' is for WebXR) or counts. A layout has at most one per platform
  (`layoutProblems`); the one for every platform is the default (`anyBrowserMapping`).
- **A browser mapping lists only what differs.** `resolvedChannels` gives its own channels, then
  each input it does not place from the any-browser mapping, unless that channel is already used
  here (one input per channel, but a hat's two ways, as `mapChannel` keeps it). Nothing is taken
  over unless both say the same counts and the default is for this platform too (`canInherit`):
  buttons are numbered after the axes, so channel 5 means something else with other counts, and may
  with counts that only one of them knows.
- **An input a browser does not report** goes in its mapping's `absent`, or the default would show
  there, and be flown, though nothing arrives.
- **Shipped mappings need a shipped default.** The game gets only what is shipped, so a mapping
  that takes inputs from a default that is not would lose them there; `layoutProblems` says so.
- **Cells** (`cellOf`): `own` (this mapping says so), `any` (from the default, shown as "default"),
  `absent`, `none`. `sameAsAnyBrowser` finds own cells that only repeat the default, so the app can show them
  as the default and offer to drop them. Dropping one also drops its test in that browser: say so.
- **1209:4f54 is every EdgeTX radio's key,** not the Pocket's alone, and its mapping is for any
  browser. A radio with other counts starts its calibration from the Pocket's as a guess.

## Moving the data

A one-time conversion from the old shape (a connection with one layout per browser). seed.json
and shipped.json were rewritten once. The server converts its stored records by itself, on the
first read (`apps/server/src/d1/moveLayouts.ts`, to be deleted once the owner's has been:
todo/controllers.md). Controllers, inputs with their actions, and issues are unchanged; each
connection becomes a layout with every name its layouts matched. The mappings are not copied as
they are (Frank: most of that data is broken; what he tried in Chrome with the Xbox, the
RadioMaster and the HOTAS is what to keep):

- The mapping tried on the real controller in Chrome becomes the layout's any-browser one, with its
  counts and no browser, system or platform.
- With the same counts, another browser keeps only what differs, and goes when nothing does.
  Chromium on the same system (the desktop app) follows Chrome's. A default nobody tried goes.
- With other counts a mapping stays whole: Android numbers the channels its own way.
- Where nothing was tried (the seed), mappings stay for the browsers they name.

`layout` is a kind of record before and after, so the server converts only while there are `connection`
records, and all in one batch: a second run, or half of one, would turn new layouts into mappings.
Portable files from before are refused: there is one version of each format (AGENTS.md).

## The app

One page per controller, with one table per layout (`LayoutTable.vue`; the rest of the manager:
CONTROLLER_DB.md, "The manager").

- **Header:** photo, name, status, Record, More. Under it the layout picker when the controller has
  more than one (USB, Bluetooth), "+ New layout", and the names the layout goes by (add one from a
  controller connected or seen, take one away).
- **The table:** Input, Kind, Actions, then one column per mapping, any browser first, and
  "+ Add mapping". A column header says what it is for ("Chromium, Windows, Electron"), its
  status, its counts, how many inputs it maps, Live when this browser reads it, and a menu: edit
  what it is for, Record into it, Copy from another mapping, Make it the one for any browser, Drop
  what repeats the default, remove. The column for this browser is highlighted. A cell shows the
  channel ("axis 5", "button 3", "hat up", inverted marked), "default" in grey when it comes from
  any browser, "not in this browser" (`absent`), or "not mapped".
- **Editing the layout** (an input's name, kind, positions, place, actions; adding, ordering or
  removing inputs; the drawing): from the first three columns. The dialog has no channel part, and
  says "Changes apply to every mapping of this controller (N mappings in M layouts)."
- **Mapping an input:** a click on a cell. The dialog has only the channel (listen and move it, or
  pick it; inverted; a hat's way; Confirm), with the input's kind and actions shown read-only. In a
  browser column it also offers "Use the default" and "Not in this browser".
- **Live channels and the drawing** stay beside the table and light the column for this browser.
- **Record** asks which mapping it is for: any browser, or this browser and system alone. Any browser
  comes first while it is empty or was tested in this browser; else this browser's own, so what was
  tested in another stays. The mapping is made only on saving.
- **Ship** stays per controller: every layout and mapping of it goes into the game's file.

## Decided here, for Frank to overrule

- USB and Bluetooth are layouts of their own (Frank: "fine where it makes sense"), each with its
  default and browser mappings. Inputs and actions stay the controller's, not the layout's: both
  have the same switches, only the channels differ. A controller whose inputs really differ by
  connection is another controller entry.
- The Quest remotes' mapping (no browser, WebXR) counts as their any-browser mapping.
