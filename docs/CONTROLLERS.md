# Controller support

Controllers are a main feature of f-light, not an extra. A player plugs in what they own (an
RC radio, a gamepad, a flight stick, a yoke, a wheel) and flies within seconds, with every
switch and button doing what they expect. When we cannot guess, setting it up by hand must
still be quick, clear and hard to get wrong.

This document covers how controllers reach the game, what kinds of input they have, how inputs
map to the game's functions, how we guess a setup, and how the player confirms or changes it.
It also lists what is built, what is missing, and what the design must cover.

Code: `packages/core/src/input.ts` (mapping and reading), `controllerInfo.ts` (recognising a
controller), `profile.ts` (saved setups); `apps/web/src/input/` (sources), `ui/ControllerDialog.vue`,
`ui/AuxControls.vue`, `ui/useCalibration.ts`. Design: `docs/design/source/Controller.dc.html`.

## Goals
1. **Plug in and fly.** A known controller needs no setup: at most a quick check that moves
   each stick once.
2. **Any controller works.** An unknown one is set up by moving each control when asked. No
   numbers to type, no channel lists to read.
3. **Every control can be used.** Sticks, levers, sliders, knobs, pedals, switches with two or
   three positions, buttons, triggers, hats and d-pads can each drive a function that fits.
4. **The player is always in charge.** A guess is shown as a guess. Everything can be checked
   live, reassigned, inverted, cleared, copied from another controller, and undone (Cancel).
5. **Setups improve over time.** What players save (anonymously) becomes the guess for the
   next player with the same controller.

## Terms
- **Controller:** one device as the browser sees it (`Gamepad`). A yoke with separate pedals
  is two controllers.
- **Model key:** `controllerKey(id)`, `vid:pid` when the id has USB ids, else the cleaned name.
  Setups are saved and looked up by it, never by the raw id. The same radio over USB and over
  Bluetooth usually has two keys.
- **Raw channel:** one number from the controller. Index `0..axes-1` are the axes, then the
  buttons (`readRaw`). A channel is just a number: what it is (stick, switch, button) is
  learned from how it moves.
- **Function:** something the game does: roll, pitch, yaw, throttle, or a named aux function
  (flaps, flight mode, reset…). Aircraft and the game read functions by name, never channels.
- **Binding:** how one function reads one or two raw channels (`Binding` in `input.ts`).
- **Mapping:** all bindings of one controller (`Mapping`).
- **Setup:** a controller's saved `ControllerProfile`: type, name, mapping, stick mode.

## Controller types
`ControllerType` today: `radio`, `gamepad`, `flightstick`, `yoke`. The design also has
**wheel** (wheel and pedals); it must be added to the type list. The type picks the setup
wording, the usual choices offered in help, and the guess template. It does not pick the live
picture: that is always the two virtual sticks (see Live view).

| Type | Usual inputs | Notes |
|---|---|---|
| RC radio | 2 sticks (4 axes, full range, throttle without spring), 2- and 3-position switches, knobs, sliders, sometimes momentary switches | Switches and knobs are usually axes; some radios send switches as buttons. Stick mode (1–4) says which stick does what. USB (EdgeTX/OpenTX), Bluetooth (ExpressLRS backpack, ESP32), or relayed through a drone's flight controller (Betaflight, INAV…). |
| Gamepad | 2 self-centring sticks, 2 analog triggers, d-pad, face and shoulder buttons | With `mapping === 'standard'` the browser fixes the layout (W3C standard gamepad: d-pad is buttons 12–15, triggers are buttons 6–7 with values 0..1). Sticks need a dead zone. Throttle on a self-centring stick needs care (see below). |
| Flight stick | X/Y stick, twist (yaw), throttle slider or lever, hat(s), base buttons | Hats usually come as one axis (see Hat switches). HOTAS sets can be one or two controllers. |
| Yoke | Yoke turn (roll) and push/pull (pitch), throttle quadrant levers, switches, hat | Pedals and quadrants are often separate controllers. |
| Wheel | Wheel (roll or yaw), 2 or 3 pedals (each one way), paddle shifters, d-pad, buttons | Pedals are separate axes resting at one end. Not a natural fit for flying: offer it, guess sensibly, say what works best. |
| Keyboard, touch, phone (later), mouse (later) | Keys (on/off), touch sticks | Built in sources, not set up per model. Keys ramp (`DigitalSticks`). |

### Several controllers at once
All set-up controllers fly together (`combineInputs`: sticks add, throttle and levers take the
highest, switches take the last). So a yoke plus pedals plus a throttle quadrant works if each
is set up for its own functions.

Gap: a `Mapping` must bind all four sticks, so pedals alone or a quadrant alone cannot be set
up. Bindings for the four sticks must become optional, with the calibration offering "this
controller has no rudder" (skip) per function.

## Raw input kinds
The game learns the kind of an input from its rest value and how it moves, never from a
hard-coded layout.

| Input kind | How it shows up | Rest | Read as |
|---|---|---|---|
| Centred axis (spring stick, yoke, wheel, twist, rudder bar) | an axis, -1..1 | middle | `readCentred` around the captured rest; separate spans each side, so an off-centre rest still reaches both ends |
| One-end axis (throttle lever, slider, knob, single pedal, analog trigger, radio throttle stick) | an axis, or a button with values 0..1 (standard triggers) | one end (knob: anywhere) | `readThrottle`: 0 at the low end, 1 at the high end, `sign` flips it |
| Multi-position switch on an axis (radio 2- or 3-position switch) | an axis that jumps between 2 or 3 levels | a level | `readSwitch`: the travel split evenly into positions |
| Button (face, shoulder, base, momentary switch) | a button, 0 or 1 | 0 | on/off; as a switch: held, or stepping on each press (`step`) |
| Split pair (two pedals, two triggers, two buttons, two paddles) | two channels, each one way | each at one end | one centred function: positive input minus negative input (`opposite`) |
| Hat switch (flight sticks, wheels, some pads without standard mapping) | one axis, 8 directions in steps of 2/7 from -1, and about 9/7 when let go | outside -1..1 | `hatDirection`: x and y each -1, 0, 1; each of its two axes can be bound to a different function (`hat: 'x' | 'y'`) |
| D-pad on a standard gamepad | four buttons 12–15 | 0 | like any buttons: a split pair per axis |

Digital inputs (keys, hats, button pairs) jump from 0 to full. For roll, pitch and yaw they
must start at part of the throw and ramp (`DIGITAL_START`, `DIGITAL_FULL`, `DIGITAL_RAMP`), or
a tap flicks the aircraft over. Built: keys and hats. Gap: split pairs of buttons (standard
d-pad, wheel paddles) do not ramp yet.

### Conditioning
Between the raw value and the function:
- **Range:** min, max and rest come from the calibration sweep (`Binding`). Re-sweeping is
  the quick check for a guessed setup.
- **Direction:** `sign`, set by the direction moved during calibration; Invert flips it (a
  split pair swaps its two inputs).
- **Dead zone** (planned, TODO): per function. Radios need none; gamepad sticks and worn
  potentiometers need some. A guess per type, adjustable.
- **Rates and expo:** per aircraft (`setup.ts`), not per controller.

## Functions
The four sticks plus `AUX_CONTROLS` in `input.ts`. Each aux function has a kind:

| Kind | Value | Functions today | Meaning |
|---|---|---|---|
| centred | -1..1 | roll, pitch, yaw | returns to centre when let go |
| lever | 0..1, stays where put | throttle, collective, flaps | a position along a range |
| switch | position `0..n-1` | gear (2), flightMode (3), arm (2), throttleHold (2), governor (2) | a choice that holds |
| press | an action on each move to on | reset, view, fastForward | something that happens once |

Add a function there, by name, with its kind. Never add a channel number.

## Which input can drive which function
Rows are what the game needs, columns what the controller has. ✓ built, ○ planned, – makes no
sense.

| Function kind | Centred axis | One-end axis | Switch on an axis | Button | Split pair | Hat axis |
|---|---|---|---|---|---|---|
| centred (roll, pitch, yaw) | ✓ | ✓ two needed, as a pair | – | – | ✓ (buttons should ramp ○) | ✓ ramps |
| throttle | ✓ (stick without spring) | ✓ | – | ○ two buttons nudge it up and down | ○ nudge | ✓ full while held; ○ nudge |
| lever (flaps, collective) | ✓ | ✓ | ✓ (2 or 3 stops) | ○ each press steps to the next stop | ○ up and down a stop | ○ up and down a stop |
| switch (gear, arm, flight mode…) | ✓ split into positions | ✓ | ✓ | ✓ held (on while pressed) or stepping | ○ one steps up, one down | ○ one direction per position |
| press (reset, view, fast forward) | ✓ on crossing the middle | ✓ | ✓ | ✓ | – | ○ one direction |

Planned additions to `Binding` this needs, each optional, so old setups still read the same:
- **Nudge:** a lever or throttle moved by two buttons (or a hat axis): held, it moves at a set
  speed; let go, it stays.
- **Stops for levers:** flaps on a 3-position switch or stepping button read as 0, ½, 1
  (already true for a switch on an axis); a lever on a button steps through stops.
- **One button per position:** some radios send a 3-position switch as two or three buttons
  (top, middle by none, bottom). Bind a switch to a list of channels, one per position.
- **Up/down stepping:** a split pair or hat axis that steps a switch up and down instead of
  round.

### Example: flight mode
`flightMode` is a 3-position switch. What each position means is the aircraft's (assist level
for drones and airplanes: `assistFromSwitch`). It can be driven by:
- a radio's 3-position switch (the usual choice): position = assist level;
- a radio's 2-position switch: its two positions map to two levels (which two: ○ a setting;
  today the first and last, as its travel is split into three);
- a button with "Press steps": each press goes to the next level and round; "Easy too" adds
  Easy before Trainer in the rotation (`Binding.easy`);
- ○ two buttons or a hat axis: one steps up, one steps down, stopping at the ends;
- ○ one button per position;
- unbound: the assist level chosen in the menu stays.

The same applies to any switch function: the game offers what fits the controller's inputs and
says what is usual for its type ("Usual choice on your gamepad: a shoulder button, with Press
steps on").

## Recognising a controller
`describeController` reads the `Gamepad.id` (`parseGamepadId` handles Chrome, Firefox and
Safari formats) and guesses name, vendor and type from, in order: flight-controller relay
names, keywords in the name, exact `vid:pid` (`PRODUCTS`), vendor (`VENDORS`), and the standard
mapping. A wrong type guess must cost one tap to fix.

What we know about a connected controller: id, model key, standard mapping or not, axis and
button counts, browser and OS. The same model can report differently over cable and
Bluetooth, and in different browsers and OSes (axis order, hat as axis or buttons). So a
guessed setup is looked up by model key **and** browser and OS family, falling back to model
key alone only if the axis and button counts match.

## Best guesses
Being able to say "we know this controller" is what makes setup frictionless. Guesses come
from, best first:
1. **The player's own saved setup** for this model key (built).
2. **Built-in profiles** for popular controllers (planned, TODO): setups we made and tested
   ourselves, shipped as data.
3. **Community defaults** (planned): from `controller_saved` telemetry, once enough installs
   agree for the same key, browser and OS. The server serves them; built-in profiles are the
   seed and the fallback offline.
4. **Type template** (planned): for a standard-mapping gamepad, the W3C layout gives a full
   guess (sticks by stick mode, triggers, d-pad, buttons for reset and view). For other types,
   a template only fills what the counts make likely, and the rest goes to calibration.
5. **Nothing:** guided calibration from scratch.

A guess is data, not code: a `Mapping` plus the type, keyed like a saved setup. That keeps the
rule "never hard-code a gamepad layout": the standard layout and every built-in profile are
entries a player can change, never branches in the input code.

Every guess is confirmed, not trusted:
- Ranges: a quick sweep ("move all sticks to their corners") replaces min, max and rest,
  because units of the same model differ and wear.
- Direction: the live view and the small aircraft per control show if something goes the
  wrong way; Invert is one tap.
- The player sees where the setup came from ("Built-in setup for RadioMaster Pocket (USB)",
  "Setup shared by 240 players", "Guessed from the gamepad layout") and can start from scratch.

### First controllers to cover
Chosen by what our players use (`controller_seen` telemetry) and what RC and sim pilots own.
Each needs a test on each connection it supports, in Chrome on Windows and Android at least.
- Radios (EdgeTX/OpenTX USB joystick, ExpressLRS Bluetooth): RadioMaster Pocket, Boxer,
  Zorro, TX16S; Jumper T-Pro, T20; FrSky Taranis X9D / X-Lite; BetaFPV LiteRadio; DJI FPV
  Remote Controller 2 / 3; a drone relaying its radio through Betaflight.
- Gamepads: Xbox (Series and One), DualSense, DualShock 4, Switch Pro, 8BitDo, Steam Deck.
  Most come as standard mapping and need only the template.
- Flight sticks: Logitech Extreme 3D Pro, Thrustmaster T.16000M, T.Flight HOTAS 4/One.
- Yokes and pedals: Logitech/Saitek Flight Yoke System, Rudder Pedals, Throttle Quadrant;
  Honeycomb Alpha and Bravo.
- Wheels: Logitech G29/G920/G923, Thrustmaster T300.

Built-in profiles are made by setting up a real controller in the game and copying it (Settings
> Controls > Copy), then adding it to the data with its key, browser and OS.

## Live view: always two virtual sticks
Whatever the controller (radio, gamepad, flight stick, yoke, wheel, pedals, or several of them
together), the setup screens show the same live picture: two virtual sticks, laid out in the
pilot's stick mode, the same sticks as the touch controls on screen. What is being set up is
the four functions (throttle, yaw, pitch, roll), and the two sticks show all four at once.
The physical controller is only a way to move them.

Why:
- It shows the result, not the hardware: a yoke turn, a wheel, a twist grip or a pedal pair is
  correct when the right virtual stick moves the right way. Swapped or inverted functions are
  obvious at a glance.
- One picture for every controller: no drawing per wheel, HOTAS or pedal set, and a setup spread
  over several controllers (yoke plus pedals plus quadrant) still shows as one picture.
- The same picture as the touch sticks and the radio in the game, so players learn it once.

How:
- The sticks show what the aircraft receives: after range, direction, dead zone and the
  on/off ramp (hats, buttons), before the aircraft's rates and expo. A hat or button pair moves
  the stick the way it will fly, ramp included.
- Each stick axis is labelled with its function in flying words (Power, Yaw, Pitch, Roll), not
  "left stick, up and down": a yoke or wheel player does not think in sticks.
- A function not set up shows as such on its axis (greyed, "not set"); during guided calibration
  the axis being asked for is highlighted.
- The throttle axis rests at the bottom (no spring), like a radio's.
- Aux functions (flight mode, flaps, arm…) show next to the sticks as small switches and levers
  with their current position, as a radio's switches would be.
- Stick mode sets the layout for every controller type. Radio and gamepad players are asked
  for it; others get Mode 2 and can change it in Setup.
- Type-specific words stay in each control's help ("Usual choice on your wheel: the gas
  pedal"), not in the picture.

## Setup flow
Principles:
- **Never block.** Keyboard and touch keep working; a controller with no setup yet gives no
  input but is never an error. Setup can be left and resumed.
- **Detect by moving.** The player moves the control; the game finds the channel, its kind
  (axis, button, hat, pair) and direction. Assign lists no channels to choose from.
- **Auto-advance.** A detected input that stays put for a few seconds moves on by itself
  (`useAutoNext`); Back always works.
- **Live everywhere.** The two virtual sticks and each control's value move as the player
  moves them, in setup and on the Raw tab.
- **Explain in flying words.** Each function shows its everyday name (pitch, roll, yaw,
  power), one line on what it does, and the usual choice for this controller type.
- **Ask once.** Stick mode is the pilot's, for all their controllers; asked once (radios and
  gamepads only).
- **Controller only.** Every step can be done with the controller being set up (see TODO,
  controller-first menus), since a TV or Steam Deck player may have nothing else.

Flow when a controller appears (the browser lists it only after a button or stick moves, so
the game says "press any button on your controller"):
1. Recognise it: name, type, connection. Wrong type: one tap to change.
2. Have a guess (above): show it live, ask for the quick sweep, offer Fly. Done.
3. No guess: guided calibration for its type. Sweep, rest, then each stick function; then
   offer the usual aux functions for the type (flight mode, arm for drones; flaps, gear for
   airplanes; reset, view), each skippable.
4. Save. The setup is saved per model key; another unit of the same model is ready at once.
   `controller_saved` telemetry feeds the community defaults.

Later changes: Settings > Controls (Controls, Setup and Raw tabs in the design): per function
Assign/Reassign, Invert, Press steps, Clear; Copy from another controller; export and import
(`ImportedController`); start again.

Guided calibration today: only radios have a wizard (sticks only); aux functions are assigned
one by one in `AuxControls.vue`. Gap: a guided calibration per type, and aux functions in the
guided flow.

## Telemetry
`controller_seen` (key, id, ids, detected type, relay) and `controller_saved` (type, name,
layout with hat, split and step details and rounded rest, browser and OS family, standard
mapping, axis and button counts). Anonymous; see ARCHITECTURE.md. These decide which
controllers get built-in profiles first and feed the community defaults.

## Gaps
In the code:
1. Wheel is not a `ControllerType`.
2. The four sticks must all be bound: a controller cannot supply only some functions
   (pedals, quadrant).
3. No nudge (lever or throttle from two buttons), no lever stops on a button, no switch from
   one button per position, no up/down stepping.
4. Split pairs of buttons do not ramp like keys and hats.
5. No dead zone.
6. Guided calibration only for radios, sticks only.
7. No built-in profiles, type templates or community defaults; `PRODUCTS` only names models.
8. A guessed setup is not looked up by browser and OS.

In the design (`Controller.dc.html`), for the design work to settle:
1. The live view draws each controller type (radio, gamepad, yoke, flight stick, wheel). Replace
   it with the two virtual sticks for every type (see Live view), with function labels on each
   axis and the aux switches beside them.
2. A control's source is shown as "Ch N". It should say what the input is, in the player's
   words: "Axis 3", "Button 5", "Hat, up and down", "Buttons 4 and 5", "Switch on axis 6
   (3 positions)". Channel numbers alone mean nothing to a player.
3. The wheel's hints use inputs the code cannot read yet for those functions: paddle
   shifters for rudder (a split pair of buttons: fine, but should ramp), d-pad up and down
   for elevator (a hat or a button pair), brake pedal for flaps (fine: a one-end axis), "two
   base buttons" or "D-pad up and down" for flaps (needs nudge or stops, planned).
4. Assign must show what was detected and allow the two-step case: a centred function on two
   one-way inputs ("now the other way"), as the guided calibration does.
5. Where a setup came from (own, built-in, community, template, none) and its confidence, with
   the quick sweep as the main action when a guess exists.
6. Functions a controller does not have ("No rudder on this controller") and setups spread over
   several controllers (yoke, pedals, quadrant).
7. Switch options beyond Press steps: which levels a 2-position flight mode switch picks,
   Easy too, up/down stepping, one button per position.
8. Dead zone per function (gamepads, sticks) in the Edit row.
9. Guided calibration screens per type, including the first-connect flow above.
10. The controller-only path through every screen.
