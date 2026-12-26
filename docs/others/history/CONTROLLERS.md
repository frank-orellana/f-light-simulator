# History: docs/CONTROLLERS.md

Moved out of docs/CONTROLLERS.md on 2026-12-26. Not default reading.

## Functions table as it was (superseded: the full list is AUX_CONTROLS in input.ts)

## Functions
The four sticks plus `AUX_CONTROLS` in `input.ts`. Each aux function has a kind:

| Kind | Value | Functions today | Meaning |
|---|---|---|---|
| centred | -1..1 | roll, pitch, yaw | returns to centre when let go |
| lever | 0..1, stays where put | throttle, collective, flaps | a position along a range |
| switch | position `0..n-1` | gear (2), flightMode (3), arm (2), throttleHold (2), governor (2), turtle (2) | a choice that holds |
| press | an action on each move to on | reset, view, fastForward, menu | something that happens once |

Add a function there, by name, with its kind. Never add a channel number.


## Which input can drive which function: notes and planned Binding additions as they were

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

## Best guesses and built-in profiles as they were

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


Built-in profiles are made by setting up a real controller in the game and copying it (Settings
> Controls > Copy), then adding it to the data with its key, browser and OS.

## Gaps as they were (1, 3, 4 and 11 closed by 2026-12-26: unbound sticks, ramping button pairs, dead zone, wheel brakes and look around exist)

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
