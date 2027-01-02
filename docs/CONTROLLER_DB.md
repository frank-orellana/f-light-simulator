# Controller database

> **For agents.** The known-controller database. Types and checks: core `controllers/db.ts`; the
> tool: `apps/tools/game-controllers`. Record shapes: "Records"; adding or checking a controller: "The
> manager (`apps/tools/game-controllers`)" and "Seed"; into the game: "Shipping" (`pnpm
> controllers export`); "At runtime". What the owner still has to check: "To check" (`pnpm
> controllers checks`). What each input starts as: "Default actions". Open work: todo/controllers.md.
> Layouts and browser mappings, and why they are apart: [CONTROLLER_LAYOUTS.md](CONTROLLER_LAYOUTS.md).
> How the game reads controllers at all: [CONTROLLERS.md](CONTROLLERS.md).

What the game knows about real controllers: their inputs by the maker's names, how each
browser reads them, the default action for each input, and the known issues. It is built on
the server in dev, checked by the owner on real hardware, and shipped into the game as data.

## Records

All types and checks are in `packages/core/src/controllers/db.ts`. The database is five flat
lists, each record with a stable id:

| Record | Id | What it holds |
| --- | --- | --- |
| Model | `radiomaster-pocket` | name, maker, type (radio, gamepad, flightstick...), notes, image |
| Input | `radiomaster-pocket/sa` | the maker's label, kind (stick, switch, button, hat, trigger, slider, knob), stick and axis, positions, self-centring, momentary, where it is, its place on the drawing, default actions |
| Layout | `radiomaster-pocket/usb` | one way the controller reaches the game: USB, Bluetooth or other (`via`: "Betaflight on a Tinyhawk 3", "WebXR"), with the names (keys and Gamepad ids) the device goes by there, in any browser |
| Mapping | `radiomaster-pocket/usb/any` | which raw channel each input arrives on, and for which browsers, systems and counts (`when`). The one for any browser is the layout's default; the others list only what differs |
| Known issue | `firefox-switch-pro-bluetooth` | title, details, the models it affects (none: every controller), the Gamepad id keys it affects (`xinput`, for pads with no model), browser, version range, OS, platform, connection, open or fixed, link, and where the controller works better (`betterIn`: a browser family or engine, or `desktop`) |

Ids made by the seed are readable slugs. Ids made in the app are the slug of the name plus a
short random part, so two people adding the same controller in dev never collide when synced.

A stick is two inputs, one per axis (`left-x`, `left-y`), so each axis can have its own
channel, sign and action. The drawing gives both one mark.

### Every fact says where it came from

Models, inputs, layouts, mappings, issues, each default action and each channel carry:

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
  still guessed or looked up. It never touches what the owner edited, tested or shipped, and adds
  no second mapping for browsers a layout has one for.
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
fact links where it was looked up. What could not be confirmed is marked `guessed` and says
so in its notes.

## Default actions

What each input of a known controller starts as, and on what that rests (2026-12-31, the first audit). Sticks are in Mode 2. `+` and `−`: a button that moves
it that way only; ~~struck out~~: listed, but another input has it. **By type** is the table in CONTROLLERS.md, Suggestions. A
helicopter's collective, where no input has it, is the throttle stick. The list comes out of the data: `pnpm controllers defaults`
writes it again after a change, and `scripts/controllerDefaults.test.ts` fails on an old list and on a disagreement it does not know.

<!-- pnpm controllers defaults writes from here -->

### In the game

Of these 54 defaults, 0 are marked tested, 15 looked up and 39 a guess. Which channel each input arrives on is another matter: that was recorded on the real controllers.

#### RadioMaster Pocket

| Input | Starts as | Rests on |
| --- | --- | --- |
| Left stick (left/right) | yaw | looked up: By type |
| Left stick (up/down) | throttle, collective | looked up: By type |
| Right stick (left/right) | roll | looked up: By type |
| Right stick (up/down) | pitch | looked up: By type |
| SA | arm, gear | arm: looked up: [Oscar Liang: RadioMaster Pocket review](https://oscarliang.com/radiomaster-pocket); By type. gear: looked up: By type |
| SB | flightMode | looked up: [Oscar Liang: RadioMaster Pocket review](https://oscarliang.com/radiomaster-pocket); By type |
| SC | view | guess: Frank, 2026-12-24 |
| SD | turtle, flaps | guess: Frank, 2026-12-24 |
| SE | reset | looked up: By type |
| S1 | nothing |  |

#### Xbox One Game Controller, and every gamepad in the standard layout

| Input | Starts as | Rests on |
| --- | --- | --- |
| Axis 1 (left stick, left/right) | yaw | guess: named so in the browser |
| Axis 2 (left stick, up/down) | throttle | guess: named so in the browser |
| Axis 3 (right stick, left/right) | roll | guess: named so in the browser |
| Axis 4 (right stick, up/down) | pitch | guess: named so in the browser |
| Button B | rescue | guess: Frank, 2026-12-22: suggested defaults, agreed |
| Button Right Bumper | flaps + | guess: Frank, 2026-12-22: suggested defaults, agreed |
| Left Trigger | brake | guess: Frank, 2026-12-22: suggested defaults, agreed |
| Right Trigger | fastForward | guess: Frank, 2026-12-22: suggested defaults, agreed |
| View | view | guess: named so in the browser |
| Menu | menu | guess: named so in the browser |
| D-PAD UP | lookUp | guess: named so in the browser |
| Button A | flightMode | guess: Frank, 2026-12-22: suggested defaults, agreed |
| Button X | gear, arm, throttleHold | guess: Frank, 2026-12-22: suggested defaults, agreed |
| Button Y | parkingBrake | guess: Frank, 2026-12-24: suggested default |
| D-PAD Left | lookSide | guess: Frank, 2026-12-22 |
| D-PAD DOWN | lookUp | guess: Frank, 2026-12-22 |
| D-PAD Right | lookSide | guess: Frank, 2026-12-22 |
| Button Left Bumper | flaps −, turtle | guess: Frank, 2026-12-22: suggested defaults, agreed |
| Guide Button | nothing |  |
| Left Joystick Press | reset | guess: Frank, 2026-12-22: suggested defaults, agreed |
| Right Joystick Press | resetView | guess: Frank, 2026-12-22: suggested defaults, agreed |

#### Thrustmaster T.Flight HOTAS One

| Input | Starts as | Rests on |
| --- | --- | --- |
| Stick (left/right) | roll | looked up: [Fly Away Simulation: default HOTAS One bindings in MSFS 2024](https://flyawaysimulation.com/ask/answers/default-tflight-hotas-one-bindings-msfs-2024/); By type |
| Stick (forward/back) | pitch | looked up: [Fly Away Simulation: default HOTAS One bindings in MSFS 2024](https://flyawaysimulation.com/ask/answers/default-tflight-hotas-one-bindings-msfs-2024/); By type |
| Twist | yaw | looked up: [Thrustmaster: HOTAS One mapping for MSFS 2024](https://thrustmaster.com/wp-content/uploads/2024/11/TFHO_Mapping_PC_MSFS24.pdf); By type |
| Throttle | throttle, collective | throttle: looked up: [Fly Away Simulation: default HOTAS One bindings in MSFS 2024](https://flyawaysimulation.com/ask/answers/default-tflight-hotas-one-bindings-msfs-2024/); By type. collective: looked up: By type |
| Rocker | trim | guess: Frank, 2026-12-15: Thrustmaster's poster of the MSFS native mapping of the T.Flight HOTAS One, shared by the owner |
| POV hat | lookSide, lookUp | guess: Frank, 2026-12-15: Thrustmaster's poster of the MSFS native mapping of the T.Flight HOTAS One, shared by the owner |
| Button 1 (trigger) | brake | looked up: [Fly Away Simulation: default HOTAS One bindings in MSFS 2024](https://flyawaysimulation.com/ask/answers/default-tflight-hotas-one-bindings-msfs-2024/) |
| Button F2 (2) | flightMode | guess: By type |
| Button B1 (3) | arm | guess: By type |
| Button B2 (4) | resetView | guess: Frank, 2026-12-15: Thrustmaster poster: MSFS native mapping of the T.Flight HOTAS One |
| Button X (5) | nothing |  |
| Button A (6) | parkingBrake | guess: Frank, 2026-12-15: Thrustmaster poster: MSFS native mapping of the T.Flight HOTAS One |
| Button B (7) | gear | guess: Frank, 2026-12-15: Thrustmaster poster: MSFS native mapping of the T.Flight HOTAS One |
| Button Y (8) | spoilers | guess: Frank, 2026-12-15: Thrustmaster poster: MSFS native mapping of the T.Flight HOTAS One |
| VIEW | view | guess: Frank, 2026-12-15: Thrustmaster's poster of the MSFS native mapping of the T.Flight HOTAS One, shared by the owner |
| MENU | menu | guess: CONTROLLERS.md |
| Button B4 (10) | flaps | guess: Frank, 2026-12-15: Thrustmaster poster: MSFS native mapping of the T.Flight HOTAS One |
| Button B3 (9) | flaps | guess: Frank, 2026-12-15: Thrustmaster poster: MSFS native mapping of the T.Flight HOTAS One |
| Button Prev (13) | nothing |  |
| Button Next (14) | nothing |  |
| Button B5 (15) | nothing |  |

### Looked up, in the seed only

Nobody flies these yet, but for the Quest 3 remotes in developers' builds. A Switch Pro or a pair of Joy-Cons in the standard layout
flies as the Xbox pad above; a lone Joy-Con and the Emax E8 start with nothing and are set up by hand. The seed's own Xbox-style pad is left out: the one above took its place.

#### Nintendo Switch Pro Controller

| Input | Starts as | Rests on |
| --- | --- | --- |
| Left stick (left/right) | yaw | guess: CONTROLLERS.md |
| Left stick (up/down) | throttle, collective | guess: CONTROLLERS.md |
| Right stick (left/right) | roll | guess: CONTROLLERS.md |
| Right stick (up/down) | pitch | guess: CONTROLLERS.md |
| B | flightMode | guess: CONTROLLERS.md |
| A | rescue | guess: CONTROLLERS.md |
| Y | gear, arm, throttleHold | gear: guess: CONTROLLERS.md; [MSFS default Xbox controller layout](https://flyawaysimulation.com/news/4965/). arm, throttleHold: guess: CONTROLLERS.md |
| X | parkingBrake | guess: CONTROLLERS.md; [MSFS default Xbox controller layout](https://flyawaysimulation.com/news/4965/) |
| L | flaps −, turtle | flaps: guess: CONTROLLERS.md; [MSFS default Xbox controller layout](https://flyawaysimulation.com/news/4965/). turtle: guess: CONTROLLERS.md |
| R | flaps + | guess: CONTROLLERS.md; [MSFS default Xbox controller layout](https://flyawaysimulation.com/news/4965/) |
| ZL | brake | guess: CONTROLLERS.md; [Aerofly FS controls manual](https://www.aerofly.com/dokuwiki/doku.php/manual:controls) |
| ZR | fastForward | guess: CONTROLLERS.md |
| − (minus) | view | guess: CONTROLLERS.md |
| + (plus) | menu | guess: CONTROLLERS.md |
| Left stick (press) | reset | guess: CONTROLLERS.md |
| Right stick (press) | resetView | guess: CONTROLLERS.md; [Ace Combat 7 Switch default controls](https://strategywiki.org/wiki/Ace_Combat_7:_Skies_Unknown/Controls) |
| D-pad up | lookUp + | guess: CONTROLLERS.md; [Ace Combat 7 Switch default controls](https://strategywiki.org/wiki/Ace_Combat_7:_Skies_Unknown/Controls) |
| D-pad down | lookUp − | guess: CONTROLLERS.md; [Ace Combat 7 Switch default controls](https://strategywiki.org/wiki/Ace_Combat_7:_Skies_Unknown/Controls) |
| D-pad left | lookSide − | guess: CONTROLLERS.md; [Ace Combat 7 Switch default controls](https://strategywiki.org/wiki/Ace_Combat_7:_Skies_Unknown/Controls) |
| D-pad right | lookSide + | guess: CONTROLLERS.md; [Ace Combat 7 Switch default controls](https://strategywiki.org/wiki/Ace_Combat_7:_Skies_Unknown/Controls) |
| HOME | nothing |  |
| Capture | outsideView | guess: CONTROLLERS.md |

#### Nintendo Joy-Con (L)

| Input | Starts as | Rests on |
| --- | --- | --- |
| Stick (left/right) | roll | guess: CONTROLLERS.md; [Wikipedia: Joy-Con](https://en.wikipedia.org/wiki/Joy-Con) |
| Stick (up/down) | pitch | guess: CONTROLLERS.md; [Wikipedia: Joy-Con](https://en.wikipedia.org/wiki/Joy-Con) |
| Stick (press) | reset | guess: CONTROLLERS.md |
| L | flaps, turtle | flaps: guess: CONTROLLERS.md; [Aerofly FS controls manual](https://www.aerofly.com/dokuwiki/doku.php/manual:controls). turtle: guess: CONTROLLERS.md |
| ZL | brake | guess: CONTROLLERS.md; [MSFS default Xbox controller layout](https://flyawaysimulation.com/news/4965/) |
| − (minus) | menu | guess: CONTROLLERS.md |
| Capture | view | guess: CONTROLLERS.md |
| SL | yaw − | guess: CONTROLLERS.md; [Ace Combat 7 Switch default controls](https://strategywiki.org/wiki/Ace_Combat_7:_Skies_Unknown/Controls) |
| SR | yaw + | guess: CONTROLLERS.md; [Ace Combat 7 Switch default controls](https://strategywiki.org/wiki/Ace_Combat_7:_Skies_Unknown/Controls) |
| Up button | gear, arm, throttleHold | guess: CONTROLLERS.md |
| Down button | flightMode | guess: CONTROLLERS.md |
| Left button | throttle − | guess: CONTROLLERS.md; [MSFS default Xbox controller layout](https://flyawaysimulation.com/news/4965/) |
| Right button | throttle + | guess: CONTROLLERS.md; [MSFS default Xbox controller layout](https://flyawaysimulation.com/news/4965/) |

#### Nintendo Joy-Con (R)

| Input | Starts as | Rests on |
| --- | --- | --- |
| Stick (left/right) | roll | guess: CONTROLLERS.md; [Wikipedia: Joy-Con](https://en.wikipedia.org/wiki/Joy-Con) |
| Stick (up/down) | pitch | guess: CONTROLLERS.md; [Wikipedia: Joy-Con](https://en.wikipedia.org/wiki/Joy-Con) |
| Stick (press) | reset | guess: CONTROLLERS.md |
| A | throttle − | guess: CONTROLLERS.md; [MSFS default Xbox controller layout](https://flyawaysimulation.com/news/4965/) |
| B | gear, arm, throttleHold | guess: CONTROLLERS.md |
| X | flightMode | guess: CONTROLLERS.md |
| Y | throttle + | guess: CONTROLLERS.md; [MSFS default Xbox controller layout](https://flyawaysimulation.com/news/4965/) |
| R | flaps, turtle | flaps: guess: CONTROLLERS.md; [Aerofly FS controls manual](https://www.aerofly.com/dokuwiki/doku.php/manual:controls). turtle: guess: CONTROLLERS.md |
| ZR | brake | guess: CONTROLLERS.md; [MSFS default Xbox controller layout](https://flyawaysimulation.com/news/4965/) |
| + (plus) | menu | guess: CONTROLLERS.md |
| HOME | view | guess: CONTROLLERS.md |
| SL | yaw − | guess: CONTROLLERS.md; [Ace Combat 7 Switch default controls](https://strategywiki.org/wiki/Ace_Combat_7:_Skies_Unknown/Controls) |
| SR | yaw + | guess: CONTROLLERS.md; [Ace Combat 7 Switch default controls](https://strategywiki.org/wiki/Ace_Combat_7:_Skies_Unknown/Controls) |

#### Nintendo Joy-Con (L and R together)

| Input | Starts as | Rests on |
| --- | --- | --- |
| Left stick (left/right) | yaw | guess: CONTROLLERS.md |
| Left stick (up/down) | throttle, collective | guess: CONTROLLERS.md |
| Right stick (left/right) | roll | guess: CONTROLLERS.md |
| Right stick (up/down) | pitch | guess: CONTROLLERS.md |
| B | flightMode | guess: CONTROLLERS.md |
| A | rescue | guess: CONTROLLERS.md |
| Y | gear, arm, throttleHold | gear: guess: CONTROLLERS.md; [MSFS default Xbox controller layout](https://flyawaysimulation.com/news/4965/). arm, throttleHold: guess: CONTROLLERS.md |
| X | parkingBrake | guess: CONTROLLERS.md; [MSFS default Xbox controller layout](https://flyawaysimulation.com/news/4965/) |
| L | flaps −, turtle | flaps: guess: CONTROLLERS.md; [MSFS default Xbox controller layout](https://flyawaysimulation.com/news/4965/). turtle: guess: CONTROLLERS.md |
| R | flaps + | guess: CONTROLLERS.md; [MSFS default Xbox controller layout](https://flyawaysimulation.com/news/4965/) |
| ZL | brake | guess: CONTROLLERS.md; [Aerofly FS controls manual](https://www.aerofly.com/dokuwiki/doku.php/manual:controls) |
| ZR | fastForward | guess: CONTROLLERS.md |
| − (minus) | view | guess: CONTROLLERS.md |
| + (plus) | menu | guess: CONTROLLERS.md |
| Left stick (press) | reset | guess: CONTROLLERS.md |
| Right stick (press) | resetView | guess: CONTROLLERS.md; [Ace Combat 7 Switch default controls](https://strategywiki.org/wiki/Ace_Combat_7:_Skies_Unknown/Controls) |
| D-pad up | lookUp + | guess: CONTROLLERS.md; [Ace Combat 7 Switch default controls](https://strategywiki.org/wiki/Ace_Combat_7:_Skies_Unknown/Controls) |
| D-pad down | lookUp − | guess: CONTROLLERS.md; [Ace Combat 7 Switch default controls](https://strategywiki.org/wiki/Ace_Combat_7:_Skies_Unknown/Controls) |
| D-pad left | lookSide − | guess: CONTROLLERS.md; [Ace Combat 7 Switch default controls](https://strategywiki.org/wiki/Ace_Combat_7:_Skies_Unknown/Controls) |
| D-pad right | lookSide + | guess: CONTROLLERS.md; [Ace Combat 7 Switch default controls](https://strategywiki.org/wiki/Ace_Combat_7:_Skies_Unknown/Controls) |
| HOME | nothing |  |
| Capture | outsideView | guess: CONTROLLERS.md |

#### Emax E8

| Input | Starts as | Rests on |
| --- | --- | --- |
| Left stick (left/right) | yaw | looked up: By type |
| Left stick (up/down) | throttle | looked up: By type |
| Right stick (left/right) | roll | looked up: By type |
| Right stick (up/down) | pitch | looked up: By type |
| AUX1 | arm | looked up: [Emax E8 manual (copy)](https://manuals.plus/emax/e8-transmitter-manual) |
| AUX2 | flightMode | looked up: [Emax E8 manual (copy)](https://manuals.plus/emax/e8-transmitter-manual) |
| AUX3 | nothing |  |
| AUX4 | turtle | looked up: [Emax E8 manual (copy)](https://manuals.plus/emax/e8-transmitter-manual) |

#### Meta Quest 3 Touch Plus (left)

| Input | Starts as | Rests on |
| --- | --- | --- |
| Thumbstick (left/right) | yaw | guess: By type |
| Thumbstick (up/down) | throttle | guess: By type |
| Trigger | nothing |  |
| Grip | nothing |  |
| Thumbstick (press) | nothing |  |
| X | flightMode | guess: By type |
| Y | arm | guess: By type |
| Thumbrest | nothing |  |
| Menu | menu | guess: named so in the browser |

#### Meta Quest 3 Touch Plus (right)

| Input | Starts as | Rests on |
| --- | --- | --- |
| Thumbstick (left/right) | roll | guess: By type |
| Thumbstick (up/down) | pitch | guess: By type |
| Trigger | nothing |  |
| Grip | nothing |  |
| Thumbstick (press) | nothing |  |
| A | view | guess: By type |
| B | turtle | guess: By type |
| Thumbrest | nothing |  |

### Where they disagree

- **RadioMaster Pocket, SC:** the game has view; the seed has flaps.
- **RadioMaster Pocket, SD:** the game has turtle, flaps; the seed has turtle, throttleHold.
- **Xbox-style controller, in the seed:** 16 of its 20 inputs start as something else than on every gamepad in the standard layout: A nothing, not flightMode; B view, not rescue; X gear, not gear, arm, throttleHold; Y nothing, not parkingBrake; LB throttleHold, turtle, not flaps −, turtle; RB flightMode, not flaps +; LT nothing, not brake; RT nothing, not fastForward; View reset, not view; Menu arm, not menu; Left stick (press) nothing, not reset; Right stick (press) nothing, not resetView; D-pad up nothing, not lookUp; D-pad down nothing, not lookUp; D-pad left nothing, not lookSide; D-pad right nothing, not lookSide.
- **Flaps on a radio:** the table says 3-position switch or knob; the RadioMaster Pocket has it on SD.
- **Throttle hold on a radio:** the table says 2-position switch; the RadioMaster Pocket has it nowhere.
- **Change view on a radio:** the table says momentary button; the RadioMaster Pocket has it on SC.
- **Flight mode on a gamepad:** the table says shoulder button, Press steps; the Xbox One Game Controller has it on Button A.
- **Arm on a gamepad:** the table says Start / Menu; the Xbox One Game Controller has it on Button X.
- **Flaps on a gamepad:** the table says d-pad up/down; the Xbox One Game Controller has it on Button Right Bumper and Button Left Bumper.
- **Throttle hold on a gamepad:** the table says shoulder button; the Xbox One Game Controller has it on Button X.
- **Reset on a gamepad:** the table says Back / View; the Xbox One Game Controller has it on Left Joystick Press.
- **Change view on a gamepad:** the table says top face button; the Xbox One Game Controller has it on View.
- **Throttle hold on a flight stick:** the table says base button; the Thrustmaster T.Flight HOTAS One has it nowhere.
- **Reset on a flight stick:** the table says base button; the Thrustmaster T.Flight HOTAS One has it nowhere.
- **Change view on a flight stick:** the table says hat; the Thrustmaster T.Flight HOTAS One has it on VIEW.

<!-- to here -->

## Names from SDL

`packages/core/src/data/controllers/sdl-names.json` holds 858 controller names by USB
`vendor:product`, taken from [SDL_GameControllerDB](https://github.com/mdqinc/SDL_GameControllerDB)
(zlib licence, kept in `SDL_GameControllerDB-LICENSE.txt` beside it) at a pinned commit.
`pnpm controllers sdl-names` rebuilds it (`scripts/import-sdl-names.ts`; pass a newer commit to
update). Where ids are shared by unrelated cheap pads (like `0079:0006`) or SDL names them only
"USB Gamepad", the key gets no name. Only the controller manager reads it (`sdlName` in
`controllers/sdlNames.ts`): a model made from telemetry is named from it when the browser's
name says nothing, with SDL as a `web` source. The game does not carry the table.

Why only names: SDL's button and axis maps are written per OS for SDL's own drivers, not for
the browser's Gamepad API (Chrome and Firefox number axes and hats their own way), and the pads
SDL knows best already come with the standard layout. It lists no RC radios and few flight
sticks. The browser-side projects (gamepad-api-mappings, gamepad-helper, gamepad-node) are
tiny, stale or not usable in a web page.

## Facts from free lists

`facts.json` and `usb-makers.json` (`packages/core/src/data/controllers/`) hold what others found out
about controllers nobody has tested with the game, by USB `vendor:product`. `pnpm controllers facts`
writes them from pinned commits (`scripts/import-controller-facts.ts`), `padFacts(key)` in
`controllers/facts.ts` looks a key up, and the terms of each list are in `facts-LICENSES.txt` beside them.
**No screen uses them yet**, and the game does not carry them.

| What | From | How many |
| --- | --- | --- |
| Type (Xbox 360, PS4, Switch Pro...) and with it the labels on the face buttons | SDL's `controller_list.h` (zlib) | 612 ids |
| Pads Chrome and Edge give the standard layout themselves, by system | Chromium's `gamepad_standard_mappings_*` (BSD) | 79 |
| The same for Firefox: only the ids, as its file is MPL | Firefox's `GamepadRemapping.cpp` | 35 |
| Whether it talks XInput, so Windows gives it the standard layout | Chromium's `gamepad_id_list.cc` (BSD) | 550, of them 218 XInput |
| Maker, for a device with no name | `usb.ids`, the USB ID list (BSD or GPL, at our choice) | 3,428 |

The labels are an inference from the type: a maker may print others. An id listed with two types gets
none. Left out: products' names in `usb.ids` (they mostly repeat SDL's), how each browser moves the
buttons (the game reads the layout live), and ids that stand for pads without one.

## The manager (`apps/tools/game-controllers`)

A dev app of its own, like the track builder: `pnpm --filter game-controllers dev` while the local
server runs (`pnpm dev`, or `pnpm --filter @f-light/server dev`), then open
`http://localhost:5181`. It is on the LAN too (`--host`), for a phone or the Quest. It reads and
writes the database through `/api`, which Vite passes to the local server, and shares the
game's strings (`apps/web/src/i18n`) and VR board by path (`@web`). Players never download it.

- **Layout of the app:** a top bar with tabs (Controllers, To check, Known issues, VR remotes; the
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
  (Guessed or Looked up), **Record**, **Ship** and a More menu (details, photo, an input not listed,
  looked-up data, merging, files, removing). Under it a tab per layout (USB, Bluetooth), with a
  dot on the one connected now, the Issues tab and **New layout**. In a layout:
  - *Its names:* what the device calls itself, with the browsers each was seen in. Add one from the
    controllers connected or seen, or take one away.
  - *The table* (`LayoutTable.vue`): one column per mapping; see CONTROLLER_LAYOUTS.md, "The app".
  - *The drawing and the live channels* on the left. Each channel shows its value, a meter and the
    input mapped to it, and lights while it moves (amber when it is not mapped). With the
    controller connected the drawing moves with it (sticks lean, levers slide, hats point), and
    **As the game reads it** flies the default actions with the game's own code
    (`controlsFromMapping`, `readControls`) on the game's two sticks, in Mode 2, with the switches
    and levers as chips: what a player gets once it is shipped. Only a mapping for the browser
    this page runs in (`isForHere`) is tested by moving the controller.
  - *Issues* that name this controller.
- **Record:** the way to set up or check a controller. It starts from a known pose (sticks let go,
  power and levers down, switches up, knobs in the middle), asks for each input one move at a time
  ("Push it forward, away from you"), and takes a move once it is held still (0.4 s). So it finds the
  channel and also which way it goes, which seeing that something moved cannot tell. Skip leaves
  an input as it was; the list below jumps to any. The review says what changes (moved, the other
  way round, new) and nothing is saved before it; saved facts are tested here, with what each move
  read (`ChannelFact.reads`). **Record it for** chooses the mapping (CONTROLLER_LAYOUTS.md, "The
  app"). A controller with no inputs yet
  starts from the usual sticks of its type (`starterInputs`). Code: `record.ts` in core (`Recorder`,
  `applyRecording`), `RecordPanel.vue`.
  Which way a stick moves comes from its `axis`, else from its actions (`stickAxis`); when neither tells, Record
  asks and never guesses, and the pilot can always say it goes the other way. What was said or read is saved as the
  input's `axis`. An input whose label is only its channel ("Axis 4") goes by its `where`. Tested from start to end
  over the owner's own Xbox entry: `apps/web/e2e/record.ts` (in `pnpm check --full`).
- **Inputs and kinds:** a cell says where an input arrives (SA on axis 6), which is what the database is for;
  hovering a row lights it on the drawing and its raw channels. The kind describes the physical control: two-way
  axis (both ways from centre, such as a joystick axis, rocker or rudder pedals), switch
  (stays where flipped, 2 or 3 positions), button (on while pressed), hat, trigger (one way
  from rest), slider and knob
  (stay where left). **When let go** says whether it springs back (momentary) or stays where
  left (latching); for a two-way axis it is whether it centres. Stick side/axis are optional
  and only group paired joystick axes. On an EdgeTX radio the browser sees the radio's
  channels, not its switches, so SA arrives on whichever channel the mixer puts it.
- **Map an input** (`ChannelDialog.vue`): a click on a cell. With the controller connected and no
  channel yet, the dialog listens by itself: move the input, and the channel that moves furthest is
  saved at once as tested here. Or pick the axis or button by hand (saved as guessed), with
  inverted and, for a hat, which way; Confirm then marks it tested when the input moves on that
  channel. Saving the same mapping again does nothing, so it never loses its status. Another input on
  that channel is unmapped, and the input keeps one channel per way (`mapInto` in `edit.ts`). A browser's
  own column also offers **Use the default** and **Not in this browser**.
- **Edit an input** (`InputDialog.vue`): a click on its name. Name, short name on the drawing, kind,
  positions, when let go, stick side and axis, place, actions and order: the control itself, shared by
  every layout and mapping of the controller, as the dialog says. Save keeps editing; Save and exit
  closes. Closing with unsaved details asks before discarding them. The dialogs sit over the page
  (Esc, B or × closes), so the page does not move.
- **Device ids:** the same product calls itself different things per browser, system and
  connection. All are the layout's `names`, so they are exported and merged with it. Adding a connected
  or seen device asks whether it is a controller already known: then its name goes to a layout there
  instead of a second entry.
- **Seen by players:** one card per controller: every id that matches the same entry shares it,
  with search, filters, sorting and Details (ids, names given, each saved setup's mapping).
- **Shared ids:** Firefox on Windows calls every XInput (Xbox-like) pad `xinput`, with no maker
  or model (`isSharedKey` in `controllerInfo.ts`). It names no product: in the seed
  it belongs to `xinput-gamepad`, "Xbox-style controller", whose one mapping fits them all, and it
  has its own card in Seen by players. That entry can be merged into another (Frank: into the
  Xbox One one; the dialog says what it means): every such pad then goes by that entry's name and
  mapping, unless the player named it. Ship that controller again before the next export, or these
  pads lose their built-in setup. Two of them on one computer share one saved setup. Its mapping
  ships, so such a pad flies at once with the Xbox controls and the player can remap them.
- **Any browser:** a mapping whose `when` has no browser, OS or version. It may name counts, or WebXR.
  One added from Seen by players is for the browser and system its setup was saved in; Make it the
  one for any browser turns it into the default (`asAnyBrowser`), and the others go on reading as they did.
- **Copying:** Copy from… over the inputs takes another controller's inputs; Copy from another
  mapping, in a column's menu, takes channels from another mapping of this controller. It asks before
  replacing any, and what it copies is guessed.
- **Live channels:** a click on a channel with an input opens that input (its mapping, actions
  and the control); on a free one, it asks which input it is.
- **Merging:** Merge into… on a controller's page makes two entries for one product into one
  (`merge.ts`). Entries whose layouts share a name are offered first, and for
  an Xbox-style pad the others. Inputs are matched by id, by the part of a standard gamepad they
  are (`gamepadParts.ts`: "A", "Button A" and button 1 are one), label and button number, to
  check in the dialog; doubles of one part become one input, and one with no match is added.
  A layout joins the one of its kind there, with its names and mappings, unless the two have a mapping
  for the same browsers that disagree: then it stays a layout of its own, so nothing is lost. Issues
  and the photo move, then the duplicate is removed. For the same input or controller the better status wins. Load the
  looked-up data does not bring a merged entry back. Copying another controller's inputs matches
  them the same way and adds only what is missing. When a mapping lacks channels another has, the
  dialog asks whether to copy them: only the gaps are filled, as guessed, between mappings with
  the same counts of axes and buttons.
- **Ways:** a button moves look, trim, roll, pitch, yaw, the collective and the flaps one way only,
  so its action says which (`InputAction.way`; "Look left", "Look right"), with ⇄ to turn it round.
  Left out, the button's place says it (`actionWay`: d-pad left is left). `controlsFromMapping` joins
  the two buttons into one control.
- **Drawing:** VR remotes, Xbox-style pads, the T.Flight HOTAS One, Nintendo Joy-Cons (L, R and
  pair), the Nintendo Switch Pro Controller, the RadioMaster Pocket and the Emax E8 have a drawing of their own, from Frank's references
  (`remoteSvg.ts` in the app; core `gamepadSvg.ts`, `hotasSvg.ts`, `joyconSvg.ts`, `switchProSvg.ts`,
  `pocketSvg.ts` and `emaxE8Svg.ts`, also in the game's controller setup and ? card), with each part's actions
  beside it.
- **Back:** each screen is a browser history entry, so the Back button, the browser's back
  button, Esc and B on a gamepad all go back.
- **Add an input not listed (capture):** in More, and at the end of a recording. Move one
  input through all its positions and let go. The page shows every raw
  channel, finds the one that moved and guesses its kind (`packages/core/src/controllers/
  capture.ts`). You pick the input (one already there, or a new one with the maker's name), its
  default action and whether it is inverted. Saving marks the input, the action, the channel
  and the mapping tested, with your name, this browser, OS, platform and the date. The
  controller being captured does not move the page's focus meanwhile; use another controller,
  the mouse or touch for the buttons.
- **Controller alone:** on a standard-mapping gamepad the d-pad or left stick moves the
  focus, left and right also change a focused list, A presses and B goes back. Only a
  controller detected as a gamepad does this (a radio over Bluetooth can read as standard), and
  not the one the open controller page reads live, since it is the one being set up.

## To check

The **To check** tab lists what the owner still has to check on the browser and system the page is
open in, then what is done there, then the other systems. Nobody keeps the list: core
`controllers/checks.ts` works it out as (controllers the owner has) x (their layouts) x (systems), less
what is checked and still holds. Agents read it with `pnpm controllers checks` (`--system
firefox-windows` input by input, `--json`); don't copy it into docs.

- **Systems** (`CHECK_SYSTEMS`): Chromium, Firefox and the desktop app on Windows; Chromium, Firefox
  and the Android app on Android; the Quest, for the VR remotes alone. Edge and Chrome are one; each
  check keeps the browser and version it was done in.
- **Records of their own:** `check`, `answer` and `owned` are in the same SQL table but not in
  `ControllerDb`, so the seed and the game's file can't hold them. Only the owner writes them
  (`validateCheckRecord` refuses `seed: true`). The whole database's portable file carries them.
- **A check** is one layout on one system. Each input has its result (`right`, `wrong`, `unreported`,
  `skipped` with a reason), who, when and in which browser, what each move read, and `mapped`: the
  channel, sign and hat way the mapping gave there. Once the mapping resolves to something else, that input is
  back on the list ("the mapping changed"). Checking again replaces only the inputs checked again.
- **Tests in the mapping count too:** a channel tested in Edge on Windows is checked for Chromium on
  Windows, without a check record.
- **Why an input is open:** `never`, `unmapped` (no channel there either), `changed` or `wrong`.
- **Check** opens Record for the inputs still open. What agrees with the mapping saves only the check, so
  no browser column that repeats the default. What differs is shown, and either corrected (only those
  inputs go into the mapping; the check's `was` keeps what it said) or only noted as wrong
  (`checkRecording.ts`).
- **Which way round a switch or a hat is** can be told only against what the same moves read before, in
  the mapping or in another system's check. With neither, the channel alone is confirmed, the page says so, and
  the reads are kept for the next system.
- **I have this one**, on a controller's page, decides whether it is asked for. Until it is set: whether any fact of
  it was tested. The others are at the end of the page, with the same button.
- **Can't check this:** a layout that can't be connected on a system, or one input, leaves the list with a
  reason. Undo puts it back.
- **Questions** only a person can answer are in `packages/core/src/data/controllers/questions.json`, in both languages:
  a statement to answer Right, Wrong or with a note, about a model and maybe an input, a layout and a
  system. Agents add them there and take them out once the answer is dealt with. A reworded question gets a new id,
  as an answer is to the one it was asked.
- **Merging** two controllers does not move checks: what they said is asked again.
- **In the desktop app:** `pnpm desktop --controllers` opens the page there (Electron, not packaged; no game build), from the
  dev server on this computer's port 5181, and the checks are saved for the desktop app.
- The page does not open in the Android app, so that system can only be marked, not recorded.

## Quest 3 remotes (WebXR)

In immersive VR the hand remotes are not in `navigator.getGamepads()`: each WebXR input source
carries its own gamepad (the `xr-standard` mapping). `apps/web/src/input/xrRemotes.ts` reads
them as one input source with the others; each hand is its own controller, keyed
`xr:<profile>:<hand>` (`xr:meta-quest-touch-plus:left`), the name its layout goes by. A remote flies with
the player's saved setup for that key, else a shipped mapping, else (developers' builds only) the
looked-up one from the seed. The Quest's flat browser does not list the remotes as gamepads,
so they can only be read inside VR. `input/xrRead.ts` reads them the same way for the game and
the manager.

The real remotes send more than the registry lists (Quest browser 158): 13 buttons on the left
and 12 on the right, not 8 and 7. Buttons 7 to 9 are analog finger sensors that rise as the hand
closes round the remote, so nothing that must not fire by itself goes on them; the left Menu is
button 12. The seed has these; the thumb rest is still a guess. The left Menu pauses (the menu
action, as in Quest apps). A manager database seeded before 2026-12-21 still gives it reset
(each press restarted a lesson step) until its **Looked-up data** is loaded.

**The remotes' drawing.** A hand remote's page draws it as the lessons do, from above and from
its inner side, each part labelled with its input's actions (`apps/tools/game-controllers/src/remoteSvg.ts`,
shapes from `apps/web/src/render/xrRemotesDrawing.ts`). In the VR check a sheet of both remotes
shows what each part does in the game's VR, from this database's mappings (Mode 2, power on the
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

**VR in the game** (`pnpm dev`, or `pnpm preview --dev`): open the game in the Quest browser, start a
flight and press **Enter VR**. It enters immersive VR at the Ground view's eyes and flies with
the remotes in Mode 2 by default (left stick throttle and yaw, right stick pitch and roll),
with the same board. The flight readouts sit on a board below the view, and the left
remote's Menu button pauses with a menu: either stick up and down picks, the trigger chooses.

**A secure page for WebXR.** The Quest browser only offers VR on https or localhost, and the
Vite dev server on the LAN is plain http. Three ways, simplest first:

1. **USB and `adb reverse`** (no certificate): turn on developer mode for the Quest (Meta Horizon
   app), connect it to the PC by USB, allow USB debugging in the headset, then on the PC run
   `adb reverse tcp:5181 tcp:5181` for the manager (`tcp:5173` for the game; adb is in
   Android's platform tools). Open `http://localhost:5181` (or `http://localhost:5173`)
   in the Quest browser: localhost counts as secure, and `/api` goes through Vite's proxy to
   the local server as usual.
2. **Treat the LAN address as secure:** in the Quest browser open `chrome://flags`, find
   "Insecure origins treated as secure", add `http://<PC's LAN address>:5181` (and `:5173`)
   and restart the browser. Not every Quest browser version shows the flag.
3. **https on the LAN:** a self-signed certificate for Vite (for example the
   `@vitejs/plugin-basic-ssl` plugin), accepted once in the headset. Not set up: it adds a
   dependency, so it waits for the owner's choice.

## Shipping

When a controller's channels and actions are right, the owner ships it on the dev screen.
Ship marks every layout and mapping of it, and writes that controller, and no other, into `packages/core/src/data/controllers/shipped.json`
(the manager's dev server, `gameFile.ts`), which the game imports
(`packages/core/src/controllers/shipped.ts`). The game works offline with only that file. After a
later change the button is "Ship these changes", until the file has them (`gameIsCurrent`). A
controller already in the file under the same name is replaced. Then `pnpm controllers defaults` (Default actions). Commit both; players get it with
the next release. `pnpm controllers export` writes every shipped controller at once.

## At runtime

`packages/core/src/controllers/match.ts`:

1. The model key (`vendor:product`, or the cleaned name) or the raw id must be one of a layout's
   `names`.
2. Then each of its mappings is scored (`scoreMapping`) by the browser (or its engine), version range,
   OS, platform and counts. One for any browser is exact with the same counts.
   Another browser with the same counts is a close match; same browser with other counts is a
   guess; another browser *and* other counts is not a match.
3. `controlsFromMapping` builds the setup from the channels the mapping reads (its own, and the
   default's for the inputs it does not place: `resolvedChannels`) and the inputs' actions.
   When two inputs offer the same action, the first in the model's input order wins, never the
   order the channels were mapped in. A hat mapped without its way (x or y) is left out: its one
   channel rests at 9/7 and carries both ways. Only a radio or gamepad follows the pilot's stick
   mode; a flight stick, yoke or wheel keeps its axes (its stick is pitch and roll in any mode).

In the game (`packages/core/src/controllers/defaults.ts`, `apps/web/src/input/knownControllers.ts`
and `useGamepad`), only **shipped** mappings count:

- A controller with no saved setup and an exact or close match flies at once with the known
  setup (its type's dead zones added). It is not saved: a strip along the bottom
  (`ui/BottomStrip.vue`) names the model and offers to check the controls (the setup opens on them,
  Save keeps them) or to keep them as they are (Looks right). The guided calibration stays one button away. Exact and close
  are worded apart ("made for another browser or system").
- A centred stick's recorded rest is not used as the centre (`guessBinding`): one worn unit's would
  turn everyone else's. A player centres their own with Centre the sticks in the setup (`centredHere`).
- A guess (same model, other counts) does not fly: the strip says it looks like that model
  but reads differently here, and the setup opens starting from its usual controls.
- The strip goes by itself, as with Later: for this visit, and nothing is saved. After 4 s where the controller flies
  at once, after 12 s where it needs the player (a guess, or not known at all): `READY_SECONDS` and `SETUP_SECONDS` in
  `app/useControllers.ts`. A bar along its edge empties meanwhile. The time counts only while the strip can be seen, and
  stands still while the mouse or the focus is on it (`ui/stripTime.ts`). It waits while a flight loads and over a result.
- A saved setup always wins. Saving or keeping writes it to the player's profile as usual.
- A known controller the player already set up (or one only guessed) offers **Load its usual
  controls** in the setup: on the Controls tab, beside the guided calibration when nothing is bound,
  and on the Setup tab. It shows only when the draft does something else than the usual controls
  (`doesWhatTheDefaultDoes`, core `controllers/defaults.ts`: the same controls, inputs, directions and
  ways of working; calibration, the sticks' centre and the stick mode do not count). Otherwise the
  note says "you are using the default settings". It replaces the draft only; Save keeps it.
- The setup, the Raw tab and every input label show the maker's names when the controller is
  known ("SA (Axis 5)"), and the setup lists the open known issues for it here.
- When an open issue for a connected controller here names somewhere it works better
  (`betterIn`), the game says so once per controller and visit, after the setup prompt
  ("It works better in Chrome or Edge"), and the setup repeats it under the issues
  (`apps/web/src/ui/browserAdvice.ts`). Only shipped issues reach the game.
- Under `pnpm dev`, the local server's shipped models replace the same ones in the built-in
  file, so a controller shipped on the manager is tried in the game at once, before the export. A
  model this server never shipped keeps its built-in setup (`withModelsOf`), unless what is shipped
  here already covers all of its mappings (it was merged into another).

The system is read from the user agent by `systemFromUserAgent` (browser, engine, major
version, OS, platform). Only those coarse values are stored with a mapping; the user agent never is.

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
this controller (telemetry) suggest a channel for an input with no channel yet in the mapping
shown, under Not mapped in the table and in the input's dialog, with Use (saved as guessed).
What is mapped here wins: a suggestion never moves a mapped input or takes a mapped channel.
Actions no input has are offered under the table as new inputs, and Fill in from saved setups
maps every suggestion at once. Setups saved on the mapping's browser engine and OS are used
alone when there are any (other browsers can number channels differently). Only setups a
player saved in the game count: a controller connected but never set up and saved there gives
no suggestions.

**Game controller files:** Export for the game writes the mapping shown as a controller file the
game imports in its settings (`profileFromMapping` in `files.ts`). Import a game file reads one
back and maps its actions into the mapping shown as guessed (`channelsFromProfile`); a control
split over two inputs in the file keeps its positive way only. The owner can also upload a photo as the model's image; nothing from vendor
sites is fetched or committed.

**Portable database files:** Export controller data writes one controller's records (model,
inputs, layouts, mappings, sources, issues, photo embedded) to a versioned JSON file; Export
database writes every controller's. Import takes either: records whose ids exist are skipped,
new ones pass the database validator first. They keep what game controller files do not, and
are a separate format from those.

## Decisions

Besides those stated above (a stick is two inputs, actions are game functions in Mode 2, defaults
follow CONTROLLERS.md, `editedBy` decides what a seed import may overwrite):

- Flat lists with stable ids, not one nested document per controller: the server stores and
  edits one record at a time, and a sync can merge record by record.
- A `doc` source kind for facts from this project's own docs.
- One records table with JSON bodies rather than a table per record kind: the shape is
  checked by shared code in core, and new fields need no migration.
- Images as base64 in D1 (at most 512 KB, resized in the browser) rather than R2: no new
  binding, and a handful of controllers.
