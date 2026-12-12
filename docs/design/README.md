# Menu and welcome design

Live design (source of truth): https://claude.ai/artifact/W4BriBrXiS4UVtzbdSXTFp

`source/` is a snapshot taken 2026-12-11, including controller setup. It is a
reference for building the Vue screens, not code to import: the files need the
design viewer to run.

- `source/Main.dc.html`: mode select, aircraft and map selection, map picker
- `source/Welcome.dc.html`: first-run welcome message
- `source/Controller.dc.html`: controller setup (radio, gamepad, yoke, flight stick, wheel)
- `source/ControllerPedals.dc.html`, `source/ControllerNew.dc.html`: rig and not-set-up states
- `source/Guided.dc.html`: guided calibration (`Guided*.dc.html` are steps and sizes)
- Other `.dc.html` files: these screens at other sizes
- `source/canvas.json`: view sizes and titles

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

### In-game menu (page "In-game menu", `source/InGame.dc.html`, `Ig*.dc.html` views)
- Five quick buttons stay on screen during flight: Menu, Reset, View, Time speed (shown as
  1x, 2x, 4x) and Fullscreen. All are icons or short labels, no words. The View icon changes
  with the view (FPV goggles, cockpit wheel, chase arrow, ground tripod) and the same icons
  are used in the menu's View choices. Changing view or speed shows a short toast ("View:
  Chase") instead of a permanent readout. Key hints (Esc, R, V, T, F) show for keyboard
  players only. Built with U for fullscreen: F already lowers the flaps (keys are rebindable).
- Menu pauses the sim and opens a "Paused" panel: Resume first, then Flight (reset, view,
  time speed, fullscreen) and Aircraft and settings (aircraft setup, settings, change
  flight). Portrait panels slide up from the bottom. Controller: focus ring, A/B hints.
- "Aircraft" is renamed "Change flight" (aircraft, map or lesson); "Set up" is
  "Aircraft setup". Names are open to change.
- Screen zones in flight: quick buttons top left, flight data below them, attitude
  indicator top centre (top right on phones), controller and fps chips top right, touch
  sticks at the bottom. The Training HUD card also sits top centre; on phones the
  attitude indicator must stay right of it or hide during lessons.
- Selection screens opened from a flight show Back to flight (top right, discards any
  changes) in place of the close button. Fly becomes New flight. What the bottom bar shows
  depends on what the player changed:
  nothing changed: New flight only; another aircraft of the same category (airplane,
  helicopter, drone): Resume (swaps the aircraft, keeps position) and New flight; different
  map or category: New flight only, with a note that progress will be lost.
  Reset becomes Restart lesson in Training (not drawn).

## Open items
- Airplane and helicopter names and specs are placeholders.
- Recommended-radios and controller-setup links are placeholders.
- Settings is not designed. Guided calibration is a first pass: combined
  controllers and controller-only navigation are not designed. Where the full range
  step belongs is still undecided.
- Controller setup still needs: a controller-only navigation path, and Copy,
  Export and Import beyond placeholders.
- Controller setup: example bindings, devices and the "240 players" figure are
  placeholders. Press steps, up/down, one button per position and Easy too are
  planned features; do not treat their presence here as built.
- "Don't show this again" is not saved.
- iPhone and Quest need their own welcome wording.
- Mode screen could be skipped while only Free flight is available.
- Disclose paid placement next to the radios link if it applies.
- Export screenshots or PDFs from the live design if needed.
