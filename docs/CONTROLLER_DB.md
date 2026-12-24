# Controller database

> **For agents.** The known-controller database. Types and checks: core `controllers/db.ts`; the
> tool: `apps/tools/game-controllers`. Record shapes: "Records"; adding or checking a controller: "The
> manager (`apps/tools/game-controllers`)" and "Seed"; into the game: "Shipping" (`pnpm
> controllers:export`); "At runtime". Open work: todo/controllers.md.
>
> **Being redesigned** (Frank, 2026-12-24): layouts and per-browser mappings apart, actions the
> controller's own. Design and the new types: [CONTROLLER_LAYOUTS.md](CONTROLLER_LAYOUTS.md).

What the game knows about real controllers: their inputs by the maker's names, how each
browser reads them, the default action for each input, and the known issues. It is built on
the server in dev, checked by the owner on real hardware, and shipped into the game as data.

The requirements, one checkbox each, are in [todo/controllers.md](todo/controllers.md).
How the game reads controllers at all is in [CONTROLLERS.md](CONTROLLERS.md).

## Records

All types and checks are in `packages/core/src/controllers/db.ts`. The database is five flat
lists, each record with a stable id:

| Record | Id | What it holds |
| --- | --- | --- |
| Model | `radiomaster-pocket` | name, maker, type (radio, gamepad, flightstick...), notes, image |
| Input | `radiomaster-pocket/sa` | the maker's label, kind (stick, switch, button, hat, trigger, slider, knob), stick and axis, positions, self-centring, momentary, where it is, its place on the drawing, default actions |
| Connection | `radiomaster-pocket/usb` | USB, Bluetooth or other (`via`: "Betaflight on a Tinyhawk 3", "WebXR") |
| Layout | `radiomaster-pocket/usb/classic-chromium-windows` | how one browser reads the model on one connection: what it must match, and which raw channel each input is on |
| Known issue | `firefox-switch-pro-bluetooth` | title, details, the models it affects (none: every controller), the Gamepad id keys it affects (`xinput`, for pads with no model), browser, version range, OS, platform, connection, open or fixed, link, and where the controller works better (`betterIn`: a browser family or engine, or `desktop`) |

Ids made by the seed are readable slugs. Ids made in the app are the slug of the name plus a
short random part, so two people adding the same controller in dev never collide when synced.

A stick is two inputs, one per axis (`left-x`, `left-y`), so each axis can have its own
channel, sign and action. The drawing gives both one mark.

### Every fact says where it came from

Models, inputs, connections, layouts, issues, each default action and each channel carry:

- `status`: `guessed`, `looked_up`, `tested` or `shipped`.
- `sources`: a web page (address and date), a project doc, the owner, or the app's own capture.
- `tested`: who, browser, OS, platform and date. Required when the status is `tested`.
- `editedBy`: `seed` or `owner`, and `updatedAt`.

`tested` and `shipped` come only from the owner through the dev screen. The seed, and
anything an agent writes, can only be `guessed` or `looked_up`: `validateDb(db, { seed: true })`
refuses the other two, and the server's seed import uses it.

### Actions

An input's actions are the game's own functions (`throttle`, `roll`, `arm`, `flightMode`,
`gear`...), never another program's action names. Stick actions are written for Mode 2; the
game remaps them to the pilot's mode (`remapMode`). An input may list several actions, in
order: the first one that is still free wins, and switches share an input only when
`canShareInput` allows it (SA arms a drone and lowers an airplane's gear).

The seed's defaults follow CONTROLLERS.md, "By type". What vendors and MSFS use is recorded as
a source next to it, not copied as the action.

## Where it lives

The database is on the server (`apps/server`, D1; local SQLite under `wrangler dev`), so the
ids are the same everywhere and a later sync to production needs no migration of ids.

- Reading everything and writing: only in dev, or with the admin token (`ADMIN_TOKEN`).
- Reading what shipped: public, for a later live update of the game's defaults.
- The seed import adds what is missing and updates only records the seed wrote that are
  still guessed or looked up. It never touches what the owner edited, tested or shipped.
- The server, not the client, stamps `editedBy: owner` and `updatedAt` on every edit.
- One SQL table holds every record as JSON (`controller_records`), checked whole by core
  (`putRecord`, `removeRecord` in `controllers/edit.ts`) before it is written; images have
  their own table. The routes are listed in apps/server/README.md.
- The telemetry view (`GET /v1/controllers/seen`) lists the controller keys players
  connected, with how many installs, the names browsers gave them, the setups saved (when last,
  and the names players gave) and the model each key already matches. Never which install.

## Seed

`packages/core/src/data/controllers/seed.json`, loaded with **Load the seed** on the dev
screen. It covers the owner's controllers: RadioMaster Pocket, Thrustmaster T.Flight HOTAS
One, Switch Pro Controller, Joy-Con L, R and the pair, Emax E8 (direct and through Betaflight
on a Tinyhawk 3), the Quest 3 Touch Plus remotes, and one entry for
every Xbox-style controller in Firefox on Windows, plus the known browser issues. Every
fact links where it was looked up (on 2026-12-14). What could not be confirmed is marked
`guessed` and says so in its notes.

## Names from SDL

`packages/core/src/data/controllers/sdl-names.json` holds 858 controller names by USB
`vendor:product`, taken from [SDL_GameControllerDB](https://github.com/mdqinc/SDL_GameControllerDB)
(zlib licence, kept in `SDL_GameControllerDB-LICENSE.txt` beside it) at a pinned commit.
`pnpm controllers:sdl-names` rebuilds it (`scripts/import-sdl-names.ts`; pass a newer commit to
update). Where ids are shared by unrelated cheap pads (like `0079:0006`) or SDL names them only
"USB Gamepad", the key gets no name. Only the controller manager reads it (`sdlName` in
`controllers/sdlNames.ts`): a model made from telemetry is named from it when the browser's
name says nothing, with SDL as a `web` source. The game does not carry the table.

Why only names (looked at on 2026-12-16):

- SDL's button and axis maps (`a:b0`, `leftx:a0`, `dpup:h0.1`) are written per OS for SDL's own
  drivers (XInput, DirectInput, evdev, IOKit), not for the browser's Gamepad API. Chrome and
  Firefox number axes and hats their own way, and Chrome reads hats as one axis. They would be
  guesses at best, and the pads SDL knows best are the ones browsers already report with the
  standard layout.
- It is a gamepad list. It has no EdgeTX, OpenTX, FrSky, RadioMaster or ExpressLRS radios and
  only a few flight sticks (T16000M, TWCS throttle), so it does not help the controllers this
  game is mostly for.
- The browser-side projects are smaller or not for browsers: gamepad-api-mappings (MIT) was last
  published in 2017 with a handful of entries; gamepad-helper (MIT, LizardByte; another package
  of that name dates from 2023) names a few Xbox, PlayStation and Switch ids, with pictures under
  CC BY 3.0; gamepad-node (ISC) is a Node library on native SDL that adds EmulationStation
  configs, not something a web page can use.

## The manager (`apps/tools/game-controllers`)

A dev app of its own, like the track builder: `pnpm --filter game-controllers dev` while the local
server runs (`pnpm dev`, or `pnpm --filter @f-light/server dev`), then open
`http://localhost:5181`. It is on the LAN too (`--host`), for a phone or the Quest. It reads and
writes the database through `/api`, which Vite passes to the local server, and shares the
game's strings (`apps/web/src/i18n`) and VR board by path (`@web`). Players never download it.

- **Layout of the app:** a top bar with tabs (Controllers, Known issues, VR remotes; the
  telemetry list is reached from Controllers), the system this page runs in, and Reload. Pages
  deeper than a tab show a breadcrumb. Forms open in dialogs over the page; saves and errors
  show as a short message in the corner. Statuses are coloured pills everywhere (guessed,
  looked up, tested, shipped; exact, close, guess; `StatusPill.vue`). Every button, list and pill
  has a tooltip that says what it means; `test/tooltips.test.ts` fails for one without.
- **Controllers tab:** first the controllers connected now, as cards with one activity bar per
  channel and the best match. Its buttons are Record and Open, or Add this controller for one not in
  the database, which then goes straight to Record. Below, the library as searchable cards and a
  card to add one by hand; loading looked-up data and files are in More.
- **New controller:** one dialog with name, type and connection as segmented choices: from a
  connected one (then straight to its page), from telemetry (one guessed input per channel
  players set up), or by hand.
- **Controller page:** a header with the photo or type icon, a directly editable status selector
  (Guessed or Looked up), and Edit details (details, photo and removing the controller in a
  dialog). Under it a bar that stays on top while scrolling:
  **Mapping for** picks the layout shown (the one the connected controller matches best by
  default), with how many inputs it maps, Live when the controller is connected, New layout for
  this browser when the match is not exact, and how many inputs are still to confirm. Beside the
  name, **Record**, and a More menu for the rest (details, an input not listed, looked-up data,
  merging, files). Three views below:
  - *Inputs:* the drawing and the live channels on the left, the inputs table on the right.
    When the model has multiple layouts, **Copy all mappings** copies the channel assignments
    from another layout of the same controller into the one shown. It confirms before replacing
    existing assignments and marks the copied facts guessed.
    Each channel chip shows its value, a meter and the input the layout maps it to; it lights
    while it moves (amber when it is not mapped). Clicking a chip asks which input is on that
    channel (pick one, or name a new one) and saves it in the layout shown. Only mapped
    channels light their input on the drawing. With the controller connected the drawing moves
    with it (sticks lean, levers slide, hats point), and **As the game reads it** flies the
    layout's default actions with the game's own code (`mappingFromLayout`, `readControls`) on
    the game's two sticks, in Mode 2, with the switches and levers as chips: what a player gets
    once the layout is shipped.
  - *Connections and layouts:* each connection with its layouts as cards (match, status, Map
    this one, Capture with, Ship, edit match, remove, channels). Only the layout that fits the
    browser this page runs in is **Connected** (`isForHere`); the others say **Not for this
    browser**, or **Fits here too**. Browsers number a controller's channels their own way, so
    moving it marks only the connected layout's channels as tested. Layouts of one connection and
    system that disagree on which way an input goes are pointed out.
  - *Issues* that name this controller.
- **Record:** the way to set up or check a controller. It starts from a known pose (sticks let go,
  power and levers down, switches up, knobs in the middle), asks for each input one move at a time
  ("Push it forward, away from you"), and takes a move once it is held still (0.4 s). So it finds the
  channel and also which way it goes, which seeing that something moved cannot tell. Skip leaves
  an input as it was; the list below jumps to any. The review says what changes (moved, the other
  way round, new) and nothing is saved before it; saved facts are tested here, with what each move
  read (`ChannelFact.reads`). It records into the layout for this browser and system, making it
  first when there is none, so another browser's stays as it is. A controller with no inputs yet
  starts from the usual sticks of its type (`starterInputs`). Code: `record.ts` in core (`Recorder`,
  `applyRecording`), `RecordPanel.vue`.
- **Inputs and kinds:** the inputs table has a Channel column: where each input arrives in the
  layout shown (SA on axis 6), which is what the database is for. The kind describes the
  physical control (the Channel column shows the mapping's own status in the layout shown, the
  Input status column the control's; the channel's tooltip lists what the controller's other
  layouts map it to; hovering a row lights it on the drawing and its raw channels): two-way
  axis (both ways from centre, such as a joystick axis, rocker or rudder pedals), switch
  (stays where flipped, 2 or 3 positions), button (on while pressed), hat, trigger (one way
  from rest), slider and knob
  (stay where left). **When let go** says whether it springs back (momentary) or stays where
  left (latching); for a two-way axis it is whether it centres. Stick side/axis are optional
  and only group paired joystick axes. On an EdgeTX radio the browser sees the radio's
  channels, not its switches, so SA arrives on whichever channel the mixer puts it.
- **Map an input:** Map (or Edit) on an input opens a dialog in two parts, stored apart:
  - *Channel in this layout:* with the controller connected and no channel yet, the dialog
    listens by itself: move the input, and the channel that moves furthest is saved at once
    as tested here. Or pick the axis or button by hand (saved as guessed), with inverted and,
    for a hat, which way; Confirm on the controller then marks it tested when the input moves
    on that channel. Saving the same mapping again does nothing, so it never loses its status. It is a channel fact in the layout shown only
    (`mapChannel` in `edit.ts`): another input on that channel is unmapped, and the input
    keeps one channel per way. With no layout for this browser, the dialog offers New layout
    for this browser first. The dialog shows what each of its channels reads now.
  - *The control itself:* name, short name on the drawing, kind, positions, when let go,
    stick side and axis, place.
    These are the input record, on the model, so every layout of that controller shares them.
    Save keeps editing; Save and exit saves the details and closes. Closing with unsaved details
    asks before discarding them. Channel and action changes save immediately.
  The dialog sits over the page (Esc, B or × requests closing), so the page does not move.
- **Device ids:** the same product calls itself different things per browser, system and
  connection. Each layout keeps the key and ids it matches (`match.key`, `match.ids`), so they
  are exported and merged with it; there is no separate list per controller. Adding a connected
  or seen device asks whether it is a controller already known: then it gets a layout there,
  with its ids, instead of a second entry. Connections and layouts lists these names per layout
  ("For any browser and system, when the controller reports one of these names"), with the browsers
  each was seen in; add one from the controllers connected or seen, or take one away.
- **Seen by players:** one card per controller: every id that matches the same entry shares it,
  with search, filters, sorting and Details (ids, names given, each saved setup's mapping).
- **Shared ids:** Firefox on Windows calls every XInput (Xbox-like) pad `xinput`, with no maker
  or model (`isSharedKey` in `controllerInfo.ts`). It names no product: in the seed
  it belongs to `xinput-gamepad`, "Xbox-style controller", whose one layout fits them all, and it
  has its own card in Seen by players. That entry can be merged into another (Frank, 2026-12-22:
  into the Xbox One one, the dialog says what it means): every such pad then goes by that
  entry's name and layout, unless the player named it. Mark the moved layout shipped before the
  next export, or these pads lose their built-in setup. Two of them on one computer share one saved setup. Its layout
  ships, so such a pad flies at once with the Xbox controls and the player can remap them.
- **Any browser:** a layout whose match has no `browser` and `os`. One added from Seen by players
  gets them from the setup it starts from; Only for … sets them on an older one, from its saved
  setups or the controller connected here. Any browser is about the system only: the layout still
  needs each name the controller goes by (`xinput` in Firefox, `Xbox One Game Controller...` in Chrome).
- **Joining layouts:** Join with… makes two layouts of one connection with the same counts into one
  (`joinLayouts`), for the names and browsers of both. It says first which inputs the two map
  differently; the kept one's mappings stay. Ship asks the same for each other layout not shipped, as
  the names it is for would keep the old built-in controls, or none.
- **Copying:** Copy from… over the inputs has both kinds: another controller's inputs, and the
  mappings of another layout of this one.
- **Live channels:** a click on a channel with an input opens that input (its mapping, actions
  and the control); on a free one, it asks which input it is.
- **Merging:** Merge into… on a controller's page makes two entries for one product into one
  (`merge.ts`). Entries whose layouts share a key or an id are offered first, and for
  an Xbox-style pad the others. Inputs are matched by id, by the part of a standard gamepad they
  are (`gamepadParts.ts`: "A", "Button A" and button 1 are one), label and button number, to
  check in the dialog; doubles of one part become one input, and one with no match is added.
  Connections, layouts (with the keys and ids they match), issues and the photo move, then
  the duplicate is removed. For the same fact the better status wins. Load the
  looked-up data does not bring a merged entry back. Copying another controller's inputs matches
  them the same way and adds only what is missing. When a layout lacks
  mappings another has, the dialog asks whether to copy them: only the gaps are filled, as
  guessed, between layouts with the same counts of axes and buttons.
- **Ways:** a button moves look, trim, roll, pitch, yaw, the collective and the flaps one way only,
  so its action says which (`InputAction.way`; "Look left", "Look right"), with ⇄ to turn it round.
  Left out, the button's place says it (`actionWay`: d-pad left is left). `mappingFromLayout` joins
  the two buttons into one control.
- **Drawing:** VR remotes and Xbox-style pads have a drawing of their own, from Frank's
  references (`remoteSvg.ts` in the app; core `gamepadSvg.ts`, also in the game's controller setup), with each part's actions beside it.
- **Back:** each screen is a browser history entry, so the Back button, the browser's back
  button, Esc and B on a gamepad all go back. Every button has a tooltip.
- **Add an input not listed (capture):** in More, and at the end of a recording. Move one
  input through all its positions and let go. The page shows every raw
  channel, finds the one that moved and guesses its kind (`packages/core/src/controllers/
  capture.ts`). You pick the input (one already there, or a new one with the maker's name), its
  default action and whether it is inverted. Saving marks the input, the action, the channel
  and the layout tested, with your name, this browser, OS, platform and the date. The
  controller being captured does not move the page's focus meanwhile; use another controller,
  the mouse or touch for the buttons.
- **Controller alone:** on a standard-mapping gamepad the d-pad or left stick moves the
  focus, left and right also change a focused list, A presses and B goes back. Only a
  controller detected as a gamepad does this (a radio over Bluetooth can read as standard), and
  not the one the open controller page reads live, since it is the one being set up.

## Quest 3 remotes (WebXR)

In immersive VR the hand remotes are not in `navigator.getGamepads()`: each WebXR input source
carries its own gamepad (the `xr-standard` mapping). `apps/web/src/input/xrRemotes.ts` reads
them as one input source with the others; each hand is its own controller, keyed
`xr:<profile>:<hand>` (`xr:meta-quest-touch-plus:left`) like its layouts. A remote flies with
the player's saved setup for that key, else a shipped layout, else (the VR test only) the
looked-up one from the seed. The Quest's flat browser does not list the remotes as gamepads,
so they can only be read inside VR. `input/xrRead.ts` reads them the same way for the game and
the manager.

The real remotes send more than the registry lists (seen 2026-12-18, Quest browser 158): 13
buttons on the left and 12 on the right, not 8 and 7. Buttons 7 to 9 are analog finger sensors
that rise as the hand closes round the remote, so nothing that must not fire by itself goes on
them; the left Menu is button 12. The seed has these; the thumb rest is still a guess. The
left Menu pauses (the menu action, as in Quest apps); until 2026-12-21 the seed gave it reset,
so each press restarted a lesson step. The manager's database keeps the old action until
its **Looked-up data** is loaded.

**The remotes' drawing.** A hand remote's page draws it as the lessons do, from above and from
its inner side, each part labelled with its input's actions (`apps/tools/game-controllers/src/remoteSvg.ts`,
shapes from `apps/web/src/render/xrRemotesDrawing.ts`). In the VR check a sheet of both remotes
shows what each part does in the game's VR, from this database's layouts (Mode 2, power on the
left trigger as in the game) and the game's own uses (the triggers choose in menus, a grip held
moves a board), lit while pressed (`remotesSheet.ts`). A controller's **Looked-up data** button
loads the seed for that controller only, with the same rule as the whole load.

**The VR check** (the manager): open the manager in the Quest browser and press **Check in VR**
under **Quest remotes in VR**. It enters immersive VR over a plain floor (`apps/tools/game-controllers/src/
vrCheck.ts`). A board under the view (`apps/web/src/render/xrBoard.ts`) lists each remote's
raw channels with the name the database expects there, lit while moved; above it, the
"what each part does" sheet lights each part while it is pressed. Move every stick,
trigger and button, then leave VR with the Quest's menu button: the card shows what moved,
with **Save what moved as tested** (WebXR, Quest browser, Horizon OS).

**The VR test** (the game, dev only): open the game with `?xr=1` in the Quest browser, start a
flight and press **VR test**. It enters immersive VR at the Ground view's eyes and flies with
the remotes in Mode 2 by default (left stick throttle and yaw, right stick pitch and roll),
with the same board. The flight readouts sit on a board below the view, and the left
remote's Menu button pauses with a menu: either stick up and down picks, the trigger chooses.

**A secure page for WebXR.** The Quest browser only offers VR on https or localhost, and the
Vite dev server on the LAN is plain http. Three ways, simplest first:

1. **USB and `adb reverse`** (no certificate): turn on developer mode for the Quest (Meta Horizon
   app), connect it to the PC by USB, allow USB debugging in the headset, then on the PC run
   `adb reverse tcp:5181 tcp:5181` for the manager (`tcp:5173` for the game; adb is in
   Android's platform tools). Open `http://localhost:5181` (or `http://localhost:5173/?xr=1`)
   in the Quest browser: localhost counts as secure, and `/api` goes through Vite's proxy to
   the local server as usual.
2. **Treat the LAN address as secure:** in the Quest browser open `chrome://flags`, find
   "Insecure origins treated as secure", add `http://<PC's LAN address>:5181` (and `:5173`)
   and restart the browser. Not every Quest browser version shows the flag.
3. **https on the LAN:** a self-signed certificate for Vite (for example the
   `@vitejs/plugin-basic-ssl` plugin), accepted once in the headset. Not set up: it adds a
   dependency, so it waits for the owner's choice.

## Shipping

When every channel and action of a layout is right, the owner ships it on the dev screen.
Ship writes that controller, and no other, into `packages/core/src/data/controllers/shipped.json`
(the manager's dev server, `gameFile.ts`), which the game imports
(`packages/core/src/controllers/shipped.ts`). The game works offline with only that file. After a
later change the button is "Ship these changes", until the file has them (`gameIsCurrent`). A
controller already in the file under the same name is replaced. Commit the file; players get it with
the next release. `pnpm controllers:export` writes every shipped controller at once.

## At runtime

`packages/core/src/controllers/match.ts`:

1. The model key (`vendor:product`, or the cleaned name) or the raw id must be one of the layout's
   names (`layoutNames`: its key and ids).
2. Then the browser (or its engine), version range, OS, platform and the counts score it.
   A layout that names no browser is for any of them: exact with the same counts.
   Another browser with the same counts is a close match; same browser with other counts is a
   guess; another browser *and* other counts is not a match.
3. `mappingFromLayout` builds the mapping from the layout's channels and the inputs' actions.
   When two inputs offer the same action, the first in the model's input order wins, never the
   order the channels were mapped in. A hat mapped without its way (x or y) is left out: its one
   channel rests at 9/7 and carries both ways. Only a radio or gamepad follows the pilot's stick
   mode; a flight stick, yoke or wheel keeps its axes (its stick is pitch and roll in any mode).

In the game (`packages/core/src/controllers/defaults.ts`, `apps/web/src/input/knownControllers.ts`
and `useGamepad`), only **shipped** layouts count:

- A controller with no saved setup and an exact or close match flies at once with the known
  setup (its type's dead zones added). It is not saved: the prompt names the model and asks
  the player to check the controls (the setup opens on them, Save keeps them) or to keep them
  as they are (Looks right). The guided calibration stays one button away. Exact and close
  are worded apart ("made for another browser or system").
- A centred stick's recorded rest is not used as the centre (`guessBinding`): one worn unit's would
  turn everyone else's. A player centres their own with Centre the sticks in the setup (`centredHere`).
- A guess (same model, other counts) does not fly: the prompt says it looks like that model
  but reads differently here, and the setup opens starting from its usual controls.
- A saved setup always wins. Saving or keeping writes it to the player's profile as usual.
- A known controller the player already set up (or one only guessed) offers **Load its usual
  controls** in the setup: on the Controls tab (which says so when the draft is already the
  same), beside the guided calibration when nothing is bound, and on the Setup tab. It replaces the draft only;
  Save keeps it.
- The setup, the Raw tab and every input label show the maker's names when the controller is
  known ("SA (Axis 5)"), and the setup lists the open known issues for it here.
- When an open issue for a connected controller here names somewhere it works better
  (`betterIn`), the game says so once per controller and visit, after the setup prompt
  ("It works better in Chrome or Edge"), and the setup repeats it under the issues
  (`apps/web/src/ui/browserAdvice.ts`). Only shipped issues reach the game.
- Under `pnpm dev`, the local server's shipped models replace the same ones in the built-in
  file, so a layout shipped on the manager is tried in the game at once, before the export. A
  model this server never shipped keeps its built-in setup (`withModelsOf`), unless a shipped layout
  here already covers all of its layouts (it was merged into another).

The system is read from the user agent by `systemFromUserAgent` (browser, engine, major
version, OS, platform). Only those coarse values are stored with a layout; the user agent never is.

## The drawing

`controllerSvg` in `packages/core/src/controllers/drawing.ts` draws a controller from its
inputs: a simple body per type, one mark per input at its `at` place (a 200 by 120 box), and
inputs with no place in a row underneath. Each label is the input's `short` name, else one
made from its label; a switch has one notch per position. With `live` readings the drawing
moves like the controller: a stick's knob leans the way it is pushed, a lone two-way axis (a
twist, a rocker, pedals) slides along a track, a slider's knob, a trigger's fill and a knob's
pointer follow their travel, and a hat shows the way it is pressed. The flight stick body is a
stick on its base at the right and a throttle lever on its own base at the left (a HOTAS). The
dev screen highlights the input
that moved and the selected one, and Edit drawing opens an editor: drag inputs to their
places, nudge with the arrow keys, drop under the line to take one off, set short names.

**Suggestions from saved setups:** setups players saved in the game's controller setup with
this controller (telemetry) suggest a channel for an input with no channel yet in the layout
shown, under Not mapped in the table and in the input's dialog, with Use (saved as guessed).
What is mapped here wins: a suggestion never moves a mapped input or takes a mapped channel.
Actions no input has are offered under the table as new inputs, and Fill in from saved setups
maps every suggestion at once. Setups saved on the layout's browser engine and OS are used
alone when there are any (other browsers can number channels differently). Only setups a
player saved in the game count: a controller connected but never set up and saved there gives
no suggestions. The input dialog also edits
the input's default actions, like the table.

**Game controller files:** Export for the game writes the layout shown as a controller file the
game imports in its settings (`profileFromLayout` in `files.ts`). Import a game file reads one
back and maps its actions into the layout shown as guessed (`channelsFromProfile`); a control
split over two inputs in the file keeps its positive way only. The owner can also upload a photo as the model's image; nothing from vendor
sites is fetched or committed.

**Portable database files:** Export controller data writes one controller's model, inputs,
connections, layouts, mappings, sources, issues and photo to a versioned JSON file. Export
database writes all of those records for every controller. Import accepts either portable file;
records whose IDs already exist are skipped, and new records are checked by the same database
validator before they are saved. Photos are embedded in the JSON file. These portable files
preserve database details that game setup files do not, and are separate from the game's import
and export format.

## Decisions

- Flat lists with stable ids, not one nested document per controller: the server stores and
  edits one record at a time, and a sync can merge record by record.
- A stick is two inputs, one per axis.
- Actions are game functions in Mode 2.
- Defaults follow CONTROLLERS.md; looked-up vendor and MSFS defaults are sources.
- `editedBy` decides what a seed import may overwrite.
- A `doc` source kind for facts from this project's own docs.
- One records table with JSON bodies rather than a table per record kind: the shape is
  checked by shared code in core, and new fields need no migration.
- Images as base64 in D1 (at most 512 KB, resized in the browser) rather than R2: no new
  binding, and a handful of controllers.
