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
