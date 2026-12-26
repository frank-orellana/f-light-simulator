# History: docs/CONTROLLER_LAYOUTS.md

Moved out of docs/CONTROLLER_LAYOUTS.md on 2026-12-26. Not default reading.

## As first written (Frank's ask and the change of shape, 2026-12-24)

# Controller layouts and browser mappings

> **For agents.** Why the controller database keeps layouts and browser mappings apart (Frank,
> 2026-12-24), and the rules. In use since that day, in the data, the game and the app. Core module:
> `packages/core/src/controllers/layouts.ts` (tested in `test/controllerLayouts.test.ts`); types in
> `db.ts`; editing in `edit.ts`. The rest of the database: CONTROLLER_DB.md.

## What Frank asked for

The controller app mixes two things. A controller's **layout** (its inputs, what kind each is and
what it does in the game) is the same whichever browser opens it. Its **mappings** (which raw
channel each input arrives on) differ per browser, and usually one mapping for any browser is
enough, with a browser's own mapping only where that browser reads it differently. The **actions**
belong to the controller, not to a mapping: changing them, or the layout itself, applies to every
mapping, and the app has to say so. Until then the input dialog edited the channel, the control and
its actions at once, and a "Connections and layouts" view showed the same thing a second way.

His table, one per layout:

| Input | Kind | Actions | Any browser | Chromium | Gecko | + add |
| --- | --- | --- | --- | --- | --- | --- |
| SA | switch, 2 positions | arm motors, gear | axis 5 | default | axis 6 | |

## The words

| Word | Was | What it is |
| --- | --- | --- |
| Controller | model | the product: RadioMaster Pocket |
| Input | input | one physical control by the maker's name (SA), its kind, positions, place on the drawing and **actions**. Shared by every layout and mapping of the controller |
| Layout | connection | one way the controller reaches the game ("RadioMaster Pocket, USB"), with the names the device goes by in any browser. Another layout only for another way in (Bluetooth, Betaflight on a Tinyhawk) or a use that reads differently |
| Mapping | layout | where each input arrives in some browsers, systems or platforms. The one for **any browser** is the default; the others list only their differences |

In code: `ControllerLayout` replaced `Connection`, `BrowserMapping` replaced `KnownLayout`,
`KnownInput` stayed as it was (its `actions` were already the controller's own).


- **Names live on the layout.** A controller key or Gamepad id says which device it is, not which
  browser: `match.key` and `match.ids` of every old layout of a connection become the layout's
  `names`. Which mapping fits is then only the browser, system, platform and counts in `when`.

## Moving the data: results, checks and rules as written

## Moving the data

seed.json and shipped.json were rewritten once. The server converts its stored records by itself, on
the first read (`apps/server/src/d1/moveLayouts.ts`, to be deleted once the owner's has been).
Controllers, inputs with their actions, and
issues are unchanged; each connection becomes a layout with every name its layouts matched. The
mappings are not copied as they are (Frank, 2026-12-24: most of that data is broken; what he tried
in Chrome with the Xbox, the RadioMaster and the HOTAS is what to keep):

So the Pocket over USB, the HOTAS and the Xbox pad each have one mapping, and the Pocket over
Bluetooth, a layout of its own, has the default and two for Android. Every name,
count and system in shipped.json was tried before and after: what was known still is, and what fitted exactly flies the same,
but for two: the desktop app's pitch over Bluetooth, which was the other way round from Chrome's
and now follows it, and a guess for ExpressLRS radios with 8 axes, never tried.

To know when trying controllers:

- 1209:4f54 is every EdgeTX radio's key, not the Pocket's alone, and its mapping is now for any
  browser. A radio with other counts, unknown before outside Windows, starts its calibration from
  the Pocket's as a guess, as it does on Windows today.
- The Pocket's pitch over Bluetooth in Chrome on Android is still the other way round from Chrome's
  on Windows, as the desktop app's was. The radio is the same, so one is likely wrong: try it again.

`layout` is a kind of record before and after, so the server converts only while there are `connection`
records, and all in one batch: a second run, or half of one, would turn new layouts into mappings.
Portable files from before are refused: there is one version of each format (AGENTS.md).

Two rules follow from the new shape. The looked-up data adds no mapping for browsers a layout has one
for already (`seedImport`). When two entries are merged, a layout joins the one of its kind, unless both
map the same browsers and disagree: then it stays apart (`mergeModels`).

## At runtime

`matchLayouts` reads layouts and mappings: a pad's key or id must be one of the layout's names,
then each of its mappings scores as today (browser or engine, version, OS, platform, counts), and
the best one is used with `resolvedChannels`. `controlsFromMapping` takes those channels and the
controller's inputs, as now. Only shipped mappings count in the game.

## The app: what changed

- **Header:** photo, name, status, Record, More. Under it the layout picker when the controller has
  more than one (USB, Bluetooth), "+ New layout", and the names the layout goes by (add one from a
  controller connected or seen, take one away). "Mapping for" goes.
- **Gone:** the "Connections and layouts" view (each part has a place above), "New layout for this
  browser" (now "+ Add mapping", filled in for this browser), "Copy all mappings" and "Join with…"
  (the column menu's Copy from, and Drop what repeats the default).

## Decided here: dated

- USB and Bluetooth are layouts of their own (Frank, 2026-12-24: fine where it makes sense), each
  with its default and browser mappings. Inputs and actions stay the controller's, not the layout's:
  both have the same switches, only the channels differ. A controller whose inputs really differ by connection is another
  controller entry.
