# Menu and welcome design

Live design (source of truth): https://claude.ai/artifact/W4BriBrXiS4UVtzbdSXTFp

`source/` is a snapshot of it (last updated 2026-12-13), including controller setup. It is a
reference for building the Vue screens, not code to import: the files need the
design viewer to run.

- `source/Main.dc.html`: mode select, aircraft and map selection, map picker
- `source/Welcome.dc.html`: first-run welcome message
- `source/Controller.dc.html`: controller setup (radio, gamepad, yoke, flight stick, wheel)
- `source/ControllerPedals.dc.html`, `source/ControllerNew.dc.html`: rig and not-set-up states
- `source/Guided.dc.html`: guided calibration (`Guided*.dc.html` are steps and sizes)
- Other `.dc.html` files: these screens at other sizes
- `source/canvas.json`: view sizes and titles

## Landing page of the test site (`landing/`)

Two directions for https://f-light-test.frank-orellana.com, for Frank to choose from (2026-12-30). Nothing is built yet.
Each is one file to open in a browser, with its fonts and pictures inside; `?as=quest` (`android`, `iphone`,
`windows`, `mac`, `linux`) shows it as on that device.

- `landing/a.html`, "At the field": the game's Ground view fills the first screen, the notice left of the radio and Play right.
- `landing/b.html`, "One runway open": a lit runway for the web version, closed ones (yellow X) for the stores and installers.
- Placeholders: `~NN MB`, `Build NNNN`, `DD Month, HH:MM`. A's big picture is a stand-in: the Grand Canyon is a draft
  map, not cleared for publishing.
- What the pages say about reports follows `docs/legal/PRIVACY.md`: change both together. "Download sizes and times" is
  true only once the game reports its whole download; today only the aircraft models' are sent.

## Decisions
- Flow: mode first, then aircraft and map.
- Landscape: aircraft left, map and assists right. Portrait: stacked, Fly pinned.
- Model turns on its own and by drag. Previous/next previews sit on its sides.
- Compact bars on phones. Small-screen baseline: Blackview BV4900 Pro.
- Fullscreen button from the first screen, hidden where unsupported.
- Welcome: continues after 10 s; stops on touch or when a controller is connected.
- Controller wheel on all sizes; aircraft fly-bys only on large screens, lower corners.
- Controller setup follows `docs/CONTROLLERS.md`. Every type shows two virtual
  sticks, laid out by stick mode and labelled Power, Yaw, Pitch and Roll, with
  switch positions below them. Controller type changes wording, not the picture.
- Live view beside (landscape) or above (portrait) the Controls, Setup and Raw
  tabs. Save and Cancel always visible. Row actions sit behind Edit.
- Bindings are named by what they are (Axis 3, Button 5, switch positions).
- A banner appears only for a guessed or missing setup. It asks the player to move
  everything as far as it goes (the range sweep, without that name). No banner for a
  saved setup; Start again is in the Setup tab.
- Small screens use smaller sticks, type and buttons.
- Guided calibration: one instruction per screen: find the controller, type and stick
  mode, full range, rest, Power, Yaw, Pitch, Roll, flight mode, arm, check and save.
  Detected inputs move on by themselves; Back always works.
- Assign shows what it found; two one-way inputs are asked for one at a time.
- Pedals prompt offers pedals only or radio and pedals. Saving then asks between
  these controllers together and this controller always.
- Every control has a ? help dialog with the usual choice for the controller type.
  Small screens hide the inline help and aircraft.
- Names are Power (throttle), Yaw (rudder), Pitch (elevator), Roll (aileron) in lists;
  the virtual sticks use the short flying word only.
- A controller missing a stick control can still fly, with keyboard or touch covering
  it. The code must make the four stick bindings optional.
- Gamepad power: right trigger first. A self-centring stick shows a warning and does
  not move on by itself.
- Arm motors is asked only for drones. An optional step adds more actions, by aircraft.
- The final check shows flight mode, arm and added actions reacting to presses.
- Guided flow can start with no controller (welcome screen, Settings); when one is
  already connected, skip "Press any button".
- Exit asks to save or discard once the four stick steps are done; before that it just leaves.

### Training (page "Training", `source/Training.dc.html` and `Training*.dc.html` views)
- Menu follows Main: lessons left, setup right on landscape; stacked with Fly pinned on
  portrait. Five category tabs with done/total, or a tick when complete, or Soon.
- Lesson rows show completed, in progress (Step 2 of 4, from `bestStep`) or Coming soon.
  The first unfinished lesson is selected when a category opens.
- No assist selector: each lesson owns its assist level. Only Acro Basics shows a note,
  to set the flight mode switch to Acro.
- Aircraft picker only when the category has more than one aircraft. Change map only
  appears when a lesson allows more than one map (all lessons use Town airfield today).
- Sign in to sync is a quiet header button and never blocks play.
- Controller only: arrow or D-pad moves lessons and aircraft, LB/RB switch category,
  a button hint strip names every action. Keyboard arrows and PageUp/PageDown work in
  the interactive board.
- HUD card follows `TrainingHud.vue`: lesson, step pill, prompt, input cue, hint,
  warning, progress. States: running, good speed, warning, failed with countdown, step
  complete. Cue text follows the input device and stick mode. On-screen sticks show
  only for touch, radio and gamepad, with the asked-for stick highlighted.
- The HUD stays at the top centre; the OSD moves above the sticks on narrow portrait.
- A lesson is graded as a whole. 70% or more completes it. Example weights: boxes and
  gates 30, rings 40, final box 30 (placeholders; the developer sets them). The HUD
  shows no live score, only the lesson time.
- Completion card shows grade, pass mark, the three parts, time and attempts. Under 70%
  it says "Not quite yet", gives no achievements, and focuses Replay. The track-complete
  variant drops Next lesson and focuses Replay.
- Lesson rows show the best grade and time once completed ("Completed, 92%, 1:24"), or
  "Best 62%, needs 70%" when attempted but not passed. A leaderboard can reuse grade
  and time later; no screen is designed for it yet.
- Steering aid: like "Slow down" for power, a drift warning names the side and the fix
  ("Drifting left of the strip, steer right"), with the cue on the stick to move.
- VR board: the same HUD data drawn on an in-world board, no Restart or Skip buttons.
- Placeholders: aircraft previews are simple drawings, the OSD and scene are stand-ins,
  and aircraft descriptions in brackets are not written yet.
- Gaps for code: wheel and pedals have no input cue strings; some step prompts are over
  the 65-character limit in `TRAINING.md`; "Next lesson" shows the next lesson's name,
  which the summary does not have today.

### Guided calibration, second pass
- Footer has Back and Start over in words; the header keeps progress and Exit.
- Each stick, lever or pedal step shows an animation of the player's controller type
  with the part to move highlighted, beside the virtual sticks. Placeholder drawings.
- Missing controls: steps for yaw (and power on sticks and yokes) offer other ways:
  twist, two buttons, the hat, pedals or another controller. The last waits for a second
  controller and adds it to the setup. "Use keyboard or touch instead" skips, with a
  note that another controller can be added in Settings.
- Found step has a quiet "Copy from another controller / Load a file" row. Loading
  jumps to the final check.

### In flight and the selection screens (page "In flight", `source/InGame.dc.html`, `Ig*.dc.html` views)
There is no Paused panel and no Leave flight / Exit lesson confirmation: anything important is
on screen, the rest is on the selection screens.
- Five quick buttons stay on screen during flight: Menu, Reset, View, Time speed (1x, 2x, 4x) and
  Fullscreen. Icons or short labels only. The View icon changes with the view (FPV: plane with
  view lines, Cockpit: gauge, Chase: plane with trail, Remote/Ground: transmitter). Changing
  view, speed or flight mode (M) shows a short toast. Key hints (Esc, R, V, T) show for keyboard
  players only; fullscreen has no key (F is Flaps down). There is no fps readout in the mock:
  the app has its own OSD for it. The controller chip shows only when a controller is the
  active input.
- Menu (and Esc, or B on a controller) opens the selection screens and pauses the sim. Esc / B
  again goes back to the flight. Which screens: free flight the aircraft and map screens, a
  lesson the lesson list, a race or mission its own screen.
- This is also the way to the main menu: there is no separate Leave flight. The selection
  screens know a run is paused behind them and change their buttons (below). Back (‹, top
  left) goes on to the mode screen, which keeps Back to flight / lesson / race / mission in the
  header; picking another mode starts a new run there, and the progress is lost.
- Selection screens opened from a run show Back to flight / lesson / race / mission (top
  right, cancels any changes) in place of the close button, and the bottom bar has Resume
  (primary when allowed) and New flight / lesson / race / mission:

  | What the player changed | Free flight | Training, Race, Mission |
  |---|---|---|
  | Nothing | Resume, New flight | Resume, New lesson / race / mission |
  | Assists or flight mode | Resume (applies live), New flight | Resume, New race / mission (lessons set their own assists) |
  | Another aircraft, same category (airplane, helicopter, drone) | Resume (swaps the aircraft, keeps position), New flight | New only |
  | Map, category, mode, lesson or race | New only, progress lost note | New only, progress lost note |

  New leaves the paused run; with the same settings it is a restart, so there is no Restart
  or Exit item (race, lesson or flight). New becomes the primary button whenever Resume is not
  offered. The aircraft is fixed during
  lessons, races and missions, so swapping it only offers New. Flight mode is in the assists on
  the selection screen. Mocks: page "In flight" (Selection opened from a flight, small phones
  too) and page "Training" (Lessons opened from a lesson). Race and mission screens are not
  mocked yet; `Main.dc.html`'s `run` option (free, race, mission) previews their button rules
  on the aircraft and map screen.
- Reset (R, or a controller's reset button) restarts the run: Restart lesson in a lesson,
  Restart race in a race (`InGame.dc.html` options `lesson` and `race`).
- Lessons use the same quick buttons (no flight mode, the lesson sets it), loaded as an
  overlay on the lesson scene. The lesson card sits below the quick
  buttons so nothing blocks them, and the in-game readout and attitude indicator are hidden
  during lessons (the lesson OSD replaces them).

### Other changes in this pass
- Welcome: connected but not set up is orange with a main "Set up controller" button; green
  only when set up (`controller="ready"`). On phones the message is a suggestion (fly with
  touch, controller or radio is better) and the fallback line says touch sticks work great.
- Guided calibration: "Load a file" opens the file dialog directly.

### Settings (page "Settings", `source/Settings.dc.html`, `Settings*.dc.html` views)
- Built like the other screens: header with title and a main Done button, then tabs
  (General, Controls, Graphics, On-screen display) and the content as grouped cards with blue
  section titles. Wide screens: tabs as a left list with icons, cards in two columns. Phones
  upright: tabs as an icon row on top, one column. Phones sideways: tabs as a narrow left rail.
- Settings are controls, not form fields: toggles for on/off, chips for short choices (quality,
  resolution, frame-rate limit, season, units, stick mode, on-screen sticks), sliders for
  field of view and background strength. Only Language and Controller to set up stay as
  drop-downs. Every setting keeps its help line (shorter ones hide on the smallest screens
  only where noted in the mock: none are removed).
- Controls: stick mode shows what each mode means. The keyboard list now includes the in-game
  keys (reset, view, time speed, flight mode, menu). Fullscreen has no key (F is Flaps down).
- Frame rate is an on-screen display element (Settings > On-screen display).
- Done returns to wherever Settings was opened from (the selection screens).

### Built differently from the mocks (2026-12-12), to decide
- Views: the app has four views, Ground, Cockpit (FPV on drones and RC helicopters), Onboard (RC airplanes) and Chase. Ground keeps its
  name (the mock says Remote) and uses the transmitter icon.
- Flight mode lists the app's four levels: Easy, Trainer, Sport, Acro (the mock shows three).
  The note about the controller's mode switch shows only when such a switch is set up.
- Stick mode: the mock's descriptions of Modes 1, 3 and 4 are swapped around. The app keeps
  its own (Mode 1: elevator and rudder left, throttle and aileron right).
- Controller chip: in flight it shows only while a controller is the active input (the last
  source moved), not merely while one is connected.
- Key response (how far and fast keys move the controls) is not in the mock; it stays as its
  own card under Keyboard in Settings > Controls.
- Sound has a Volume card in Settings > General (not in the mock).
- The mocks' controller focus ring and A/B hints apply to the selection screens (the Paused
  panel they were drawn on is gone: "In flight and the selection screens").

## Open items
- See ../TODO.md