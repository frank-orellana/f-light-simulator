# To test: controllers

What is left to check is in the controllers app, tab **To check**, for the browser it is open in
([CONTROLLER_DB.md](../../CONTROLLER_DB.md), "To check"). Agents: `pnpm controllers:checks`. Results are saved
there, so nothing is written here. This page only says how to connect each thing.

Run `pnpm dev`, then `pnpm --filter game-controllers dev`, and open http://localhost:5181 in the browser to
check. Press **Check** on a connected controller and do as it asks. Nothing is saved until the last screen.

- **RadioMaster Pocket, USB:** set the USB mode to Joystick (Classic), then move a switch until it shows.
- **RadioMaster Pocket, Bluetooth:** start the Bluetooth joystick from the ExpressLRS script on the radio, then pair it
  with the computer or phone.
- **Chrome or Firefox on Android:** phone on USB, `pnpm devices`, then open `localhost:5181` on the phone (not the
  PC's address: browsers give a page controllers only on https or localhost).
- **The desktop app:** the page does not open inside it, so check the Pocket's pitch over Bluetooth in the game.
  (Over USB it was right there: Frank, 2026-12-24.)
  1. Radio paired with the PC. `pnpm desktop`.
  2. Settings, Controls, Controller config, **Load its usual controls** (a setup saved before would hide the
     built-in one). Do not save.
  3. Push the right stick forward and read Pitch: below zero is right (nose down), above zero is reversed.
  4. Answer the question about it in **To check**, under "Other browsers and systems". If it was reversed: open the
     Pocket, Bluetooth, **Add mapping** for the platform "Desktop app (Electron)", click the cell of "Right stick
     (up/down)" and take inverted off.
- **Quest remotes:** the app in the Quest Browser, tab VR remotes, **Check in VR**.

Fails if: a move is not noticed or the wrong axis is, a stick you moved as asked is reported wrongly, or the
screen is hard to use on the phone.
