# Controller layouts and browser mappings (design)

> **For agents.** The redesign of the controller database and its app that Frank asked for on
> 2026-12-24. Core module: `packages/core/src/controllers/layouts.ts` (types and rules, tested in
> `test/controllerLayouts.test.ts`); the one-time move of the data: `controllers/migrate.ts`. Until
> the switch below is done, CONTROLLER_DB.md still describes what runs.

## What Frank asked for

The controller app mixes two things. A controller's **layout** (its inputs, what kind each is and
what it does in the game) is the same whichever browser opens it. Its **mappings** (which raw
channel each input arrives on) differ per browser, and usually one mapping for any browser is
enough, with a browser's own mapping only where that browser reads it differently. The **actions**
belong to the controller, not to a mapping: changing them, or the layout itself, applies to every
mapping, and the app has to say so. Today the input dialog edits the channel, the control and its
actions at once, and the "Connections and layouts" view shows the same thing a second way.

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

In code: `ControllerLayout` replaces `Connection`, `BrowserMapping` replaces `KnownLayout`,
`KnownInput` stays as it is (its `actions` were already the controller's own).

## Records

```ts
interface ControllerLayout extends Fact { id; modelId; kind; via?; notes?; names: string[] }
interface BrowserMapping   extends Fact { id; layoutId; when: MappingFor; channels: ChannelFact[]; absent?: string[]; notes? }
interface MappingFor { browser?; minVersion?; maxVersion?; os?; platform?; standard?; axes?; buttons? }
interface LayoutDb { models; inputs; layouts; mappings; issues }
```

- **Names live on the layout.** A controller key or Gamepad id says which device it is, not which
  browser: `match.key` and `match.ids` of every old layout of a connection become the layout's
  `names`. Which mapping fits is then only the browser, system, platform and counts in `when`.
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

## Moving the data

`migrateDb` turns today's database into the new one. Controllers, inputs with their actions, and
issues are unchanged; each connection becomes a layout with every name its layouts matched. The
mappings are not copied as they are (Frank, 2026-12-24: most of that data is broken; what he tried
in Chrome with the Xbox, the RadioMaster and the HOTAS is what to keep):

- The mapping tried on the real controller in Chrome becomes the layout's any-browser one, with its
  counts and no browser, system or platform.
- With the same counts, another browser keeps only what differs, and goes when nothing does.
  Chromium on the same system (the desktop app) follows Chrome's. A default nobody tried goes.
- With other counts a mapping stays whole: Android numbers the channels its own way.
- Where nothing was tried (the seed), mappings stay for the browsers they name.

So the Pocket over USB, the HOTAS and the Xbox pad each have one mapping, and the Pocket over
Bluetooth, a layout of its own, has the default and two for Android. The tests try every name,
count and system in shipped.json: what was known still is, and what fitted exactly flies the same,
but for two: the desktop app's pitch over Bluetooth, which was the other way round from Chrome's
and now follows it, and a guess for ExpressLRS radios with 8 axes, never tried.

To know when trying controllers:

- 1209:4f54 is every EdgeTX radio's key, not the Pocket's alone, and its mapping is now for any
  browser. A radio with other counts, unknown before outside Windows, starts its calibration from
  the Pocket's as a guess, as it does on Windows today.
- The Pocket's pitch over Bluetooth in Chrome on Android is still the other way round from Chrome's
  on Windows, as the desktop app's was. The radio is the same, so one is likely wrong: try it again.

One version of each file format (AGENTS.md): the switch rewrites seed.json, shipped.json and the
server's records at once, moves every caller to the new types, and then deletes `Connection`,
`KnownLayout` and `migrate.ts`. The server converts its stored records once, on the first start
after the switch (records of kind `connection` and `layout` become `layout` and `mapping`); there
is no reader for the old kinds after that. `layout` is a kind before and after, so it converts only
while there are `connection` records, and all in one batch: a second run, or half of one, would turn
new layouts into mappings. Keep a copy of the owner's database first.

## At runtime

`matchLayouts` reads layouts and mappings: a pad's key or id must be one of the layout's names,
then each of its mappings scores as today (browser or engine, version, OS, platform, counts), and
the best one is used with `resolvedChannels`. `mappingFromLayout` takes those channels and the
controller's inputs, as now. Only shipped mappings count in the game.

## The app

One page per controller, with one table per layout.

- **Header:** photo, name, status, Record, More. Under it the layout picker when the controller has
  more than one (USB, Bluetooth), "+ New layout", and the names the layout goes by (add one from a
  controller connected or seen, take one away). "Mapping for" goes.
- **The table:** Input, Kind, Actions, then one column per mapping, any browser first, and
  "+ Add mapping". A column header says what it is for ("Chromium, Windows, Electron"), its
  status, Live when this browser reads it, and a menu: edit what it is for, Record into it, Copy
  from another mapping, Make it the one for any browser, Drop what repeats the default, remove.
  The column for this browser is highlighted. A cell shows the channel ("axis 5", "button 3",
  "hat up", inverted marked), "default" in grey when it comes from any browser, "not in this
  browser" (`absent`), or "not mapped".
- **Editing the layout** (an input's name, kind, positions, place, actions; adding, ordering or
  removing inputs; the drawing): from the first three columns. The dialog has no channel part, and
  says "Changes apply to every mapping of this controller (N mappings in M layouts)."
- **Mapping an input:** a click on a cell. The dialog has only the channel (listen and move it, or
  pick it; inverted; a hat's way; Confirm), with the input's kind and actions shown read-only so
  you know what you are mapping. In a browser column it also offers "Use the default"
  and "Not in this browser".
- **Live channels and the drawing** stay beside the table and light the column for this browser.
- **Record** fills the column for this browser and system, making it when there is none; when the
  any-browser column is empty it asks whether to record into that instead.
- **Gone:** the "Connections and layouts" view (each part has a place above), "New layout for this
  browser" (now "+ Add mapping", filled in for this browser), "Copy all mappings" and "Join with…"
  (the column menu's Copy from, and Drop what repeats the default).
- **Ship** stays per controller: every layout and mapping of it goes into the game's file.

## Who does what

1. Cloud (this PR): the design, the types and rules in `layouts.ts`, and the move in
   `migrate.ts`, with tests. Nothing runs them yet, so nothing changes in the game or the app.
2. The controllers lane on Frank's PC: the switch (files rewritten, server records, `db.ts`,
   `match.ts`, `edit.ts`, `merge.ts`, `record.ts`, `defaults.ts`, `files.ts`, `gamepadParts.ts`, the
   game's callers (`xrRemotes.ts` and `xrBoard.ts` find the Quest's by `match.key`), the server's
   routes and export script, and the tools' `portable.ts` and virtual controller), then the
   app as above, tried on the real controllers. Performance comes from the code and its structure
   first; nothing should look worse. Close any browser tabs you open after each run.

## Decided here, for Frank to overrule

- USB and Bluetooth are layouts of their own (Frank, 2026-12-24: fine where it makes sense), each
  with its default and browser mappings. Inputs and actions stay the controller's, not the layout's:
  both have the same switches, only the channels differ. A controller whose inputs really differ by connection is another
  controller entry.
- The Quest remotes' mapping (no browser, WebXR) counts as their any-browser mapping.
