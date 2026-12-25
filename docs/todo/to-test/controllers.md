# To test: the RadioMaster Pocket, each browser on its own

Browsers can read the same radio differently, and only a test in one says whether pitch is the right way
round there. Already right (Frank, 2026-12-24): USB in Chromium and in the desktop app, Bluetooth in
Chromium on Windows. Over USB one mapping serves every browser; over Bluetooth, Android has two of its
own. Not tested: the four below. The two on Android do not turn pitch, the other two do, as Chromium's.

Run `pnpm dev`, then `pnpm --filter game-controllers dev` (http://localhost:5181). Nothing is saved
until the last screen of a recording, and the inputs you skip stay as they are.

## 1. USB, Firefox on Windows
1. Radio on USB, mode Joystick (Classic). In Firefox open http://localhost:5181 and move a switch until
   the Pocket shows under "Connected now".
2. Its card says "exact match". Press **Record**, let go of the sticks, throttle down, switches up,
   S1 in the middle, leave **Record it for** on the browser you are in, then **Start**.
3. Do the four sticks as asked; the switches too if you have a minute. Then **Finish here**.
4. Read the review. "Right stick (up/down): Axis 2, the other way round" means pitch was wrong in this
   browser and is now corrected. "All as it was" means it was already right.
5. **Save as tested**. Under "As the game reads it", stick forward moves the dot up on Pitch.

Fails if: a move is not noticed or the wrong axis is, a stick you moved as asked is reported wrongly, or
the dot goes down with the stick forward after saving.

## 2. Bluetooth, Chrome on Android
1. Phone on USB: `pnpm devices`. Radio: start the Bluetooth joystick from the ExpressLRS script, and pair
   it with the phone.
2. In Chrome on the phone open `localhost:5181` (not the PC's address: browsers give a page
   controllers only on https or localhost), then steps 2 to 5 of part 1.

Fails as in part 1, or if the recording screen is hard to use on the phone.

## 3. Bluetooth, Firefox on Android
As part 2, in Firefox. It has its own mapping, so what Chrome showed does not count here.

## 4. Bluetooth, the desktop app
The controller manager does not run inside the desktop app, so this one is checked in the game.
1. Radio paired with the PC. `pnpm desktop:build`, then `pnpm desktop`.
2. Settings, Controls, Controller config, **Load its usual controls** (a setup saved before would hide
   the built-in one). Do not save.
3. Push the right stick forward and read Pitch: below zero is right (nose down), above zero is reversed.
4. If it is reversed: in the controller manager, open the Pocket, Bluetooth, **Add mapping** for the
   platform "Desktop app (Electron)". In its column click the cell of "Right stick (up/down)" and take
   inverted off.

## After
Write here which of the four were reversed. Then an agent runs `pnpm controllers:export`, takes the
"Not pitch" exception out of `known` in `apps/tools/virtual-controller/src/play.ts`, and runs
`pnpm virtual-controller known`.
