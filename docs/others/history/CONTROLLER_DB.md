# History: docs/CONTROLLER_DB.md

Moved out of docs/CONTROLLER_DB.md on 2026-12-26. Not default reading.

## Names from SDL: why only names, in full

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

## Quest 3 remotes: what was seen, with dates

The real remotes send more than the registry lists (seen 2026-12-18, Quest browser 158): 13
buttons on the left and 12 on the right, not 8 and 7. Buttons 7 to 9 are analog finger sensors
that rise as the hand closes round the remote, so nothing that must not fire by itself goes on
them; the left Menu is button 12. The seed has these; the thumb rest is still a guess. The
left Menu pauses (the menu action, as in Quest apps); until 2026-12-21 the seed gave it reset,
so each press restarted a lesson step. The manager's database keeps the old action until
its **Looked-up data** is loaded.

## Seed: when it was looked up

every Xbox-style controller in Firefox on Windows, plus the known browser issues. Every
fact links where it was looked up (on 2026-12-14). What could not be confirmed is marked
`guessed` and says so in its notes.
