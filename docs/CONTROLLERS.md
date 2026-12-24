# Controller support

> **For agents.** How the game reads controllers and maps inputs to functions (code below). Reading
> and mapping: "Raw input kinds", "Functions", "Which input can drive which function". Guessing a
> setup: "Recognising a controller", "Best guesses". The setup screen: "Live view", "Setup flow".
> Remaining work: "Gaps" and todo/controllers.md. Known models and layouts: CONTROLLER_DB.md.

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
  The database, telemetry and portable controller files use this key.
- **Calibration key:** the model plus platform, OS, reported transport and input layout
  (mapping, axes and button counts). If USB and Bluetooth report identical data without
  naming the transport, the browser cannot distinguish them. A legacy model-only setup
  moves to the selected connection when first used. XR remotes have separate profile/hand keys.
- **Raw channel:** one number from the controller. Index `0..axes-1` are the axes, then the
  buttons (`readRaw`). A channel is just a number: what it is (stick, switch, button) is
  learned from how it moves.
- **Function:** something the game does: roll, pitch, yaw, throttle, or a named aux function
  (flaps, flight mode, reset…). Aircraft and the game read functions by name, never channels.
- **Binding:** how one function reads one or two raw channels (`Binding` in `input.ts`).
- **Mapping:** all bindings of one controller (`Mapping`).
- **Setup:** a controller's saved `ControllerProfile`: type, name, mapping, stick mode.

## Controller types
`ControllerType`: `radio`, `gamepad`, `flightstick`, `yoke`, `wheel`. The type picks the setup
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
All set-up controllers (and keyboard/touch) fly together through per-axis last-moved-wins
arbitration (`InputArbiter` in `input.ts`): whichever source moved a stick, lever (`throttle`,
`collective`, `flaps`) or switch most recently owns that function (past `AXIS_MOVE_THRESHOLD`
so potentiometer jitter is ignored). Before movement, centred axes prefer the source nearest
zero, levers take the highest, and selecting or calibrating a controller immediately claims
its bound functions. So a yoke plus pedals plus a throttle quadrant each drive their own bound
functions simultaneously, while an untouched second controller parked above zero throttle or
with stick drift never acts as a floor or pulls off-centre.

A stick control may be left unbound (`Mapping`), so pedals alone or a quadrant alone can be set
up for just their functions (only bound axes participate in arbitration); the guided
calibration offers "I have no … control" per stick. The top-right controller icon
(`ui/ControllerStatus.vue`) shows a compact count badge (highlighted when two or more
controllers are connected) so players always notice when multiple controllers are active.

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
a tap flicks the aircraft over. Built: keys, hats and split pairs of buttons (standard
d-pad, wheel paddles).

### Conditioning
Between the raw value and the function:
- **Range:** min, max and rest come from the calibration sweep (`Binding`). Re-sweeping is
  the quick check for a guessed setup.
- **Direction:** `sign`, set by the direction first moved when asked for it (`followBinding`:
  moving back and forth after does not change it); Invert flips it (a split pair swaps its two
  inputs).
- **Power on a stick that springs back:** the player picks what its middle means (`powerMiddle`): half power;
  none (`Binding.fromRest`), and all the way full; or as it was left (`Binding.stays`), for full-size airplanes
  only: up adds, down takes away (`KeptPower` in `power.ts`, slower for a small push). RC airplanes, drones and
  helicopters, whose power changes all the time, then fly with half. The middle is where the stick rests, however far off
  (`Binding.springs`, set by `asFlown`; a worn Xbox One pad rests at 0.64), and Centre the sticks sets it again. It is asked, and counts, only on a gamepad's
  stick (`powerSpringsBack`): a trigger, a lever or a radio's stick is the power as it stands. With the last two, down at no power brakes an airplane's wheels. Never flaps: cutting the power on
  approach would lower them unasked.
  The VR remotes' sticks have the same choices, or the trigger, their default (Settings, General: `Profile.vrPower`).
- **Power on two buttons, or a hat's up and down** (`isTwoWay`): held, it moves; let go, it stays, at the speed
  and with the spring for drones set for the power keys (`KeptPower.step`). A button pressed for power therefore asks
  for a second one; an input seen part way (a trigger) does not.
- **Dead zone:** `Binding.dead`, per centred function, read by `readCentred`. Radios need none;
  gamepad sticks and worn potentiometers need some: a slider per stick in the setup, and
  gamepads start at 8 % (`DEAD_ZONE_GUESS` in `profile.ts`).
- **Rates and expo:** per aircraft (`setup.ts`), not per controller.

## Functions
The four sticks plus `AUX_CONTROLS` in `input.ts`. Each aux function has a kind:

| Kind | Value | Functions today | Meaning |
|---|---|---|---|
| centred | -1..1 | roll, pitch, yaw | returns to centre when let go |
| lever | 0..1, stays where put | throttle, collective, flaps | a position along a range |
| switch | position `0..n-1` | gear (2), flightMode (3), arm (2), throttleHold (2), governor (2), turtle (2) | a choice that holds |
| press | an action on each move to on | reset, view, fastForward, menu | something that happens once |

Add a function there, by name, with its kind. Never add a channel number.

## Which input can drive which function
Rows are what the game needs, columns what the controller has. ✓ built, ○ planned, – makes no
sense.

| Function kind | Centred axis | One-end axis | Two one-end axes (pedals, triggers) | Switch on an axis | One button | Two buttons | Hat axis |
|---|---|---|---|---|---|---|---|
| centred (roll, pitch, yaw) | ✓ | – one way only | ✓ as a pair | – | – one way only | ✓ as a pair, like the arrow keys (ramp ○) | ✓ ramps |
| throttle | ✓ (stick without spring) | ✓ | – | – | – holds no power by itself | ✓ nudge up and down | ✓ nudge up and down |
| lever (flaps, collective) | ✓ | ✓ | – | ✓ (2 or 3 stops) | ✓ full while held; ✓ flaps: each press steps to the next notch | ✓ flaps: down and up a notch | ○ up and down a stop |
| switch (gear, arm, flight mode…) | ✓ split into positions | ✓ | – | ✓ | ✓ held (on while pressed) or stepping | ✓ one steps up, one down; ✓ one per position | ○ one direction per position |
| press (reset, view, fast forward, menu) | ✓ on crossing the middle | ✓ | – | ✓ | ✓ | – each is a press of its own | ○ one direction |

Centred functions on buttons: one button can only push one way, so roll, pitch or yaw takes
two, one each way, as the arrow keys do. That works today (the calibration asks for "the other
way" and stores a split pair); it is less precise than an axis but some players want it (a
gamepad's shoulder buttons for yaw, a wheel's paddles). Gap: such a pair does not ramp yet.

Planned additions to `Binding` this needs, each optional, so old setups still read the same:
- **Nudge:** a lever or throttle moved by two buttons (or a hat axis): held, it moves at a set
  speed; let go, it stays.
- **Stops for levers:** flaps on a 3-position switch read as 0, ½, 1 (a switch on an axis).
  Built for flaps on buttons: `AUX_CONTROLS.flaps.notches` (4: up, 10°, 20°, 30°, as the flap
  keys), so a stepping button (`Binding.step`) goes a notch a press, round, and two buttons
  (`opposite`) go down and up a notch, stopping at the ends. In the controller database, flaps
  on two buttons make such a pair: the first in input order steps down, the second up.
- **One button per position** (built: `Binding.each`): the last pressed sets the switch. Some
  radios send a 3-position switch as buttons with none for the middle: not covered yet.
- **Before the first press** (built: `flownControls`): in flight a switch on a stepping button says
  nothing until it is pressed, as the keys do, so the game decides: a drone arms, Easy turns it back
  over, the governor is the assist level's. A reset starts them again; the flight mode always reads.
- **Up/down stepping** (built for two buttons: `Binding.step` with `opposite`); a hat axis
  stepping up and down is planned.

### Example: flight mode
`flightMode` is a 3-position switch. What each position means is the aircraft's (assist level
for drones and airplanes: `assistFromSwitch`). It can be driven by:
- a radio's 3-position switch (the usual choice): position = assist level;
- a radio's 2-position switch: its two positions map to two levels, chosen in the setup
  (`Binding.positions`: trainer and acro unless changed);
- one button that goes round: each press goes to the next level; "Easy too" adds
  Easy before Trainer in the rotation (`Binding.easy`);
- two buttons: one steps up, one steps down, stopping at the ends (a hat axis: ○);
- one button per position;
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
key alone only if the axis and button counts match. The known layouts behind this, with the
maker's input names, are in the controller database: [CONTROLLER_DB.md](CONTROLLER_DB.md).

## Best guesses
Being able to say "we know this controller" is what makes setup frictionless. Guesses come
from, best first:
1. **The player's own saved setup** for this calibration key (built).
2. **Built-in profiles** for popular controllers (planned, TODO): setups we made and tested
   ourselves, shipped as data.
3. **Community defaults** (planned): from `controller_saved` telemetry, once enough installs
   agree for the same key, browser and OS. The server serves them; built-in profiles are the
   seed and the fallback offline.
4. **Type template:** a gamepad the browser lays out as its standard one flies at once with the shipped
   Xbox-style layout's controls (`standardMatch` in `controllers/defaults.ts`), under its own name; the prompt
   asks to check them. Not a lone Joy-Con, nor a wheel or stick. For other types (planned), a template
   only fills what the counts make likely, and the rest goes to calibration.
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

## Rigs: setups for controllers used together
A controller may be wanted differently depending on what else is connected. A Logitech G920
alone has to fly everything: wheel for roll, gas for throttle, the other pedals for yaw. With a
radio, the radio flies and the pedals help: clutch and gas as rudder pedals (yaw), brake for
flaps. So a setup can belong to one controller (as today) or to a **rig**: a set of controller
models flown together, with a mapping for each.

- **Which applies:** when controllers connect, the game takes the saved rig whose models are
  all connected, the largest one if several fit. Controllers outside it use their own setup.
  G920 alone: its own setup. G920 and the radio: the "radio + G920" rig.
- **Saving:** with more than one controller connected, Save asks what the change is for: "this
  controller, always" or "these controllers together" (named after them, e.g. "RadioMaster
  Pocket + G920"; the player can rename it). The default is "together" when the setup gives up
  or shares a function another connected controller drives, else "always".
- **One picture:** the live view shows the whole rig combined (`InputArbiter`), and each
  function lists every input driving it ("Yaw: radio, left stick; G920, clutch and gas"). A
  function on two controllers is allowed (last-moved wins per axis), and shown, so it is a choice.
- **Switching:** Settings > Controls lists the rigs and single setups that fit what is
  connected; the player can pick one for this session.
- **Later:** more than one named setup for the same rig (e.g. "Drones" and "Airplanes", the
  pedals on collective for helicopters), chosen by aircraft category.
- **Data (planned):** `Profile.rigs`: `{ models: string[] (model keys, sorted), name?,
  mappings: Record<modelKey, Mapping> }[]`. Type stays per controller in `Profile.controllers`.
  Stick bindings are optional, so pedals alone can be set up. `controller_saved` adds the
  other models in the rig, so the community defaults can learn "pedals with a radio" too.

## Suggestions
The game tells the player how their controller is usually set up, and offers to do it. The
same suggestions feed the guided calibration (what each step proposes), the ? help ("Usual
choice on your wheel: …"), the type templates among the best guesses, and the messages when a
controller connects. They live in one table of data (planned: in core, next to
`controllerInfo.ts`), never as branches in code, and every one can be refused.

Suggestions use what we know, in this order:
1. **What the controller has.** Before calibration: type, standard mapping, axis and button
   counts. After the first sweep (done early for this reason): how many axes are centred, rest
   at one end (levers, pedals, triggers), or jump between levels (switches), and how many hats.
   A "flight stick" without a twist axis gets a different yaw suggestion than one with it.
2. **The type** (radio, gamepad, flight stick, yoke, wheel, pedals).
3. **What else is connected:** pedals next to a radio change what the pedals are for.
4. **The aircraft:** flight mode and arm matter for drones, flaps and gear for airplanes,
   collective and throttle hold for helicopters. Suggest those first, the rest on request.

Wording here is for us; the game's text goes in the locales.

### By what the controller has
| When | Suggest |
|---|---|
| Two self-centring sticks (gamepad, or 4+ centred axes) | Sticks by stick mode, as a radio. "Your controller has two sticks: we set them up like a radio in Mode 2." |
| A stick that rests at the bottom and stays (radio throttle) | Throttle on it. |
| Throttle would be on a self-centring stick (gamepad) | Its middle is half power; the player can make it no power, in the guide or later (built). Offer the right trigger instead (rests at off), or nudge with the stick (planned). |
| A third centred axis on a flight stick (twist) | Yaw on the twist. |
| No axis left for yaw | Yaw on two buttons (shoulder buttons, paddles, two base buttons) or on the hat's left and right. |
| Two axes resting at one end (pedals, triggers) and yaw not yet bound | Yaw on the pair, left one yaws left. |
| Pedals that are one centred axis (rudder pedals) | Yaw. Toe brakes: wheel brakes (planned function) or flaps. |
| A slider, knob or spare lever | Throttle if not bound, else flaps (airplanes) or collective (helicopters). |
| An axis that jumps between 3 levels (radio switch) | Flight mode (drones and airplanes), flaps. |
| An axis that jumps between 2 levels | Arm (a switch out of easy reach), gear, throttle hold. |
| A hat | Change view or look around (planned), or flaps up and down (planned nudge). |
| Buttons only left | Flight mode on one button with Press steps; reset and view on two more. |

### By type
The usual choice per function, shown in the ? help and proposed by the guided calibration.

| Function | Radio | Gamepad | Flight stick | Yoke | Wheel |
|---|---|---|---|---|---|
| Throttle | the stick that stays (by mode) | left stick up/down, or right trigger | slider or throttle lever | quadrant lever | gas pedal |
| Yaw | stick (by mode) | left stick left/right, or shoulder buttons | twist, else two base buttons | pedals, else the hat's left and right | clutch and brake as a pair (alone), else the paddles |
| Pitch | stick (by mode) | right stick up/down | push and pull | push and pull | paddles or d-pad up/down |
| Roll | stick (by mode) | right stick left/right | left and right | turn the yoke | turn the wheel |
| Flight mode | 3-position switch | shoulder button, Press steps | base button, Press steps | panel switch | wheel button, Press steps |
| Arm | 2-position switch out of easy reach | Start / Menu | base button away from the thumb | toggle switch | a button not hit while turning |
| Flaps | 3-position switch or knob | d-pad up/down (planned nudge) | two base buttons (planned) | flap lever | two wheel buttons (planned); the brake pedal when yaw is elsewhere |
| Gear | 2-position switch | a face button | base button | gear lever or switch | wheel button |
| Collective | the throttle stick | left stick up/down | slider | spare lever | gas pedal |
| Throttle hold | 2-position switch | shoulder button | base button | panel switch | wheel button |
| Reset | momentary switch or button | Back / View | base button | yoke button | wheel button |
| Change view | momentary button | top face button | hat | hat | d-pad |

### With other controllers
| Connected together | Suggest |
|---|---|
| Radio or gamepad + pedals | Yaw on the pedals; offer to clear yaw from the stick or keep both. Spare pedals (brake): flaps. Wheel pedals: clutch and gas as the yaw pair, brake for flaps. Save as a rig. |
| Flight stick + separate throttle | Throttle (and flaps, collective) on the throttle unit; the stick's own slider freed. |
| Yoke + pedals (+ quadrant) | Yaw on the pedals; throttle, flaps, collective on the quadrant's levers. |
| Anything + keyboard or touch | Nothing to set up: they keep working alongside. |

### When suggestions show
- **On connect:** one short line with the main suggestion and a button to apply it ("Wheel and
  pedals found. Fly with the wheel for roll, the gas for power, clutch and brake for yaw?
  [Set it up] [Later]").
- **When a companion connects:** "Pedals connected. Use them for yaw? [Yes] [No]", then offer
  to save the rig.
- **In the guided calibration:** each step names the usual choice ("Turn the wheel"), but
  accepts whatever the player moves.
- **In the ? help** of each function, for the controller's type.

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
   "Anything else?" lists the usual functions for the type (flight mode, arm for drones; flaps,
   gear for airplanes; reset, view), with those the setup already has. Every countdown stops with
   its ✕ or a click anywhere. Opened from the setup, it goes back there.
4. Save. The setup is saved per model key; another unit of the same model is ready at once.
   `controller_saved` telemetry feeds the community defaults.

Later changes: Settings > Controls (Controls, Setup and Raw tabs in the design): per function
Assign/Reassign, Invert, Press steps, Clear; Copy from another controller; export and import
(`ImportedController`); start again. Switches and levers are grouped by aircraft (All aircraft,
Drones, Airplanes, Helicopter, Simulator; core `auxGroups.ts`). One input may drive controls of
different aircraft (flaps on airplanes and turtle on drones); assigning skips only the inputs
the sticks use and those of the same aircraft, All aircraft or Simulator.

Guided calibration (`ui/GuidedCalibration.vue`) is the same for every type: controller type and
stick mode (or copy another controller's setup, or load a file, straight to the last check),
full range, rest, the four sticks, flight mode, arm (drones only), more actions by aircraft
(flaps, gear, collective, throttle hold, governor, view, reset, fast forward; See more actions
lists the rest), and a last check where switches react and sticks can be inverted. Once a stick
is found, the picture follows it both ways and "It goes the wrong way" turns it round. Each step shows the type's usual choice; stick
steps draw the controller type with the part to move (placeholder drawings) and offer other
ways (twist, two buttons, the hat, pedals, paddles). Gamepad power asks for the right trigger;
the middle of a stick that springs back is half power, for every aircraft, unless the player picks
no power there, or that it stays (or later, in the setup). While a control is asked for, its stick goes the way
asked and starts again, never back, with arrowheads running that way behind it (`askWave.ts`). Look around and trim take two
buttons, such as two sides of a d-pad: one way is asked, then the other. A skipped stick control is saved
as one the controller does not have (`ControllerProfile.none`). Exit asks to save or discard once
the sticks are done. A controller with no setup starts in it; with none connected (welcome
screen, Settings) it waits for one ("Press any button"). Still to build: "Another controller"
as a way (needs rigs), and suggestions from what the controller has (not only its type).

## Telemetry
`controller_seen` (key, id, ids, detected type, relay) and `controller_saved` (type, name,
layout with hat, split and step details and rounded rest, browser and OS family, standard
mapping, axis and button counts). Anonymous; see ARCHITECTURE.md. These decide which
controllers get built-in profiles first and feed the community defaults.

## Gaps
In the code:
1. A stick control can be left unbound (it reads as neutral; keys or touch cover it), and the
   guided calibration offers "I have no … control". Assign in the list adds one control by
   moving it (`mirrorHalf` gives a stick axis its other half). "My controller has no …" is
   saved (`ControllerProfile.none`) and not counted as not set.
2. No lever stops on a button, no up/down
   stepping on a hat, no radio switch sent as buttons with none for the middle.
3. Split pairs of buttons do not ramp like keys and hats.
4. Dead zone: a slider per stick in the setup; gamepads start at 8 % after a guided
   calibration (`DEAD_ZONE_GUESS`). Other types start at none.
5. Guided calibration: see Setup flow for what it still lacks.
6. Setup screen: the full-screen layout is built (sticks and switch chips beside the Controls,
   Setup and Raw tabs, Edit rows, ? help with the usual choice, Assign showing what it found,
   the no-setup banner, small aircraft that move with each stick control, two columns on wide
   screens, Export, Import and Start again). Not yet: the banner for a guessed setup (needs 7)
   and the pedals prompt (needs 9).
7. No built-in profiles, type templates or community defaults; `PRODUCTS` only names models.
8. A guessed setup is not looked up by browser and OS. Setups record them (`ControllerProfile.madeOn`,
   also in exported files), ready for that lookup.
9. No rigs: a setup belongs to one controller model only.
10. Suggestions: the usual choice per type for every function with one, in the locales; not yet
    from what the controller has.
11. Functions the suggestions need that do not exist yet: wheel brakes, look around (hat).

In the design (`Controller.dc.html`; its decisions and open items are in
`docs/design/README.md`). Already designed: two virtual sticks for every type, inputs named by
what they are (Axis 3, Button 5), where a setup came from with Quick sweep, Assign asking for
two one-way inputs one at a time, switch options, dead zone, the pedals prompt and the rig Save
choice, and the Suggestions' usual choices. Still to design:
1. Functions a controller does not have ("No rudder on this controller").
2. The list of rigs and setups that fit what is connected, and a function driven from two
   controllers.
3. Guided calibration screens per type, including the first-connect flow and its suggestion
   line ("Wheel and pedals found…").
4. The controller-only path through every screen.
