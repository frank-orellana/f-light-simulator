# To do: Controllers

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Controls. Finished items go to [DONE.md](../others/DONE.md).

- [ ] **The internal controllers app from scratch** (Frank, 2026-12-28): requirements and stages in
      [CONTROLLER_SETUP.md](../CONTROLLER_SETUP.md). Items below about the old app wait for it. The game's own setup stays.
      - [ ] Frank corrects the requirements.
      - [ ] Design round, for Frank to pick from.
      - [ ] The flow with the Xbox, then the HOTAS and the Pocket, then the app's other screens; the old app deleted.
- [ ] Once the server of copy 0 has converted Frank's controller database (it does so by itself, on its first
      read after that copy pulls): delete `apps/server/src/d1/moveLayouts.ts`, its test and its call in
      `controllerStore.ts`. A copy from before: `~/.f-light/backups/` on Frank's PC.
- [ ] Controllers (setup, guided calibration for every type, dead zone, switches, built-in
      setups, rigs and suggestions; docs/CONTROLLERS.md):
      - [ ] Virtual controllers for tests (Frank, 2026-12-23): devices the system itself sees, so
        the browser's own ids, axis order and mapping are tested. `pnpm playthrough` replaces
        `navigator.getGamepads` and skips them.
            - [ ] ViGEmBus on Frank's Windows PC (installed 2026-12-28; it works after a restart, which is Frank's): a virtual
              Xbox 360 pad, tried first on the `xinput` layout in Firefox. Keep `navigator.webdriver`
              hidden, or the game ignores controllers, and press a button first.
            - [ ] The Pico 2 W (`pnpm controllers virtual`, TOOLS.md) moved over Wi-Fi, to plug it into
              the phones and the Quest.
            - [ ] The Pico as other controllers: the HOTAS One and the Emax E8, from their own report
              descriptors.
            - [ ] Try Linux `uhid` on GitHub's machines, for a check on every push.
      - [ ] Verify on real hardware, each on its own:
            - [ ] What the app's "To check" tab lists (`pnpm controllers checks`; CONTROLLER_DB.md, "To check"): the
              Xbox One controller and its guided calibration, the RadioMaster Pocket over USB and Bluetooth, the
              HOTAS One, the left Joy-Con, the Quest 3 remotes. How to connect each:
              [to-test/controllers.md](to-test/controllers.md).
            - [ ] RadioMaster Pocket's pitch over Bluetooth: right in Chromium on Windows, the other way round in
              Chrome on Android, so one of the two is likely wrong. Check both, Firefox on Android and the desktop
              app. Then an agent runs `pnpm controllers export`, takes the "Not pitch" exception out of `known` in
              `apps/tools/virtual-controller/src/play.ts`, and runs `pnpm controllers virtual known`.
            - [ ] Not on the list until Frank presses "I have this one" there: Switch Pro over Bluetooth, the
              right Joy-Con and the pair, Emax E8 over USB and through Betaflight on a Tinyhawk.
      - [ ] A setup lost once in Firefox (2026-12-15, cause not proven). Suspect: a tab on older code
            saved its whole profile over it; since PR 60 a save merges what another tab stored first
            (`mergeForSave`, core `profileMerge.ts`). Close this if it does not happen again.
      - [P] Vibration (`input/haptics.ts`; works on Frank's Xbox One pad). Tune the strengths from the answers to
        the questions in "To check": Quest 3 remotes, Switch Pro, Joy-Cons (Bluetooth, in Chrome).
      - [ ] Upload an image for each controller.
      - [ ] Show known issues to players. The setup already lists the open ones for the
        controller, browser and system (`openIssues`), but only those marked shipped reach the
        game and none is.
            - [ ] Choose which issues to ship (confirmed ones only).
            - [ ] Word each for players, in every language.
            - [ ] Mark them shipped and export (`pnpm controllers export`).
      - [ ] Ship the HOTAS One layouts that test well. Its Chromium/Electron layout on Windows
        is tested (all 15 buttons, stick, twist, throttle, rocker, hat).
            - [ ] Test the inputs still guessed in Edge (they are in "To check").
            - [ ] In the owner's copy, before shipping: map the hat twice (its way x and y on
              Axis 10; one channel without a way is left out).
            - [ ] In the owner's copy: place B3 (9), B4 (10), Next (14) and B5 (15) on the
              drawing.
            - [ ] In the owner's copy: fix the short name "Prev (13".
            - [ ] In the owner's copy: make Button 1 a button (trigger means a one-way analog
              axis).
            - [ ] Deal with the answers to the questions in "To check": where "B2 (4)" is, and which axes move in
              the 5/8-axis mode (GUIDE), where the rocker separates (4, 5, 7 and 9 moved nothing).
            - [ ] Ship both layouts: `pnpm controllers export`.
      - [ ] HOTAS One in Firefox: it has no mapping of its own; "To check" there records it (Firefox orders the
        channels its own way and names it `044f-b68d-T.Flight Hotas One`).
      - [ ] Rudder from the twist or the rocker (the HOTAS One's 5/8-axis mode separates them):
            - [ ] Let the player pick a pedal-like rocker or the twist.
            - [ ] Suggest the rocker for rudder only when the twist is not mapped.
      - [P] Quest 3 remotes:
            - [ ] Record what they send.
            - [ ] Check it against the xr-standard mapping.
      - [ ] The gaps still open in the code: CONTROLLERS.md, Gaps (2, 5 to 10).
- [ ] More controllers from free databases (names from SDL_GameControllerDB are in: CONTROLLER_DB.md,
      "Names from SDL"). Four more, checked 2026-12-23, licence from each file's header; none
      imported, because each changes what the controller screens show (the controllers lane's):
      - [ ] SDL's `src/joystick/controller_list.h` (zlib, Valve's notice in the file; the same
        terms as the names already taken): 629 vendor:product ids with a controller type, mostly
        Xbox 360 (194), Xbox One (195), PS3 (81), PS4 (62), PS5 (15) and Switch kinds. The most
        useful: face-button labels (A/B or cross/circle) and which drawing to show. Can use: import
        type by id with a script like `import-sdl-names.ts`, keep the zlib notice beside the data.
      - [ ] Chromium's `device/gamepad/gamepad_standard_mappings_{win,linux,mac}.cc` and
        `gamepad_id_list.cc` (BSD-3): about 38 pads remapped to the standard layout on Windows and
        67 on Linux, out of 550 known ids. The game already reads `mapping === 'standard'` live,
        so this only helps the controller tool guess for a pad nobody has tested in Chrome or Edge.
        Can use: ids and which pads are remapped, with the BSD notice in the credits.
      - [ ] Firefox's `dom/gamepad/GamepadRemapping.cpp` (MPL 2.0, with Chromium's BSD notice for
        the parts it took): 35 pads remapped. Same use as Chromium's, for Firefox. Can use the facts
        (ids, button order); copying its code would bring MPL's file-level terms, so don't.
      - [ ] The USB ID list (`usb.ids`, version 2026.11.25, from the usbids GitHub mirror; its
        maintainers give it as GPL-2.0-or-later or BSD-3, to confirm on linux-usb.org, which the
        cloud couldn't reach): 3,427 makers with their products. Useful for a maker name on an
        unknown device; STM's 0483:5710 "Joystick in FS Mode" (radios on OpenTX/EdgeTX firmware) is
        there, pid.codes' 1209:4f54 is not. Can use under BSD-3: maker names only would be small;
        product names mostly repeat SDL's.
- [ ] Multiplayer on one device: several controllers, split screen, up to four players
      (2026-12-18, Frank). See also Multiple simultaneous views in DECISIONS.md.
- [ ] **Audit the default action of every input** (Frank, 2026-12-27; the layout to-dos are folded in here).
      A default is the game action an input starts with. The seed (`packages/core/src/data/controllers/seed.json`)
      and the "By type" table in CONTROLLERS.md must say the same, and each default must say what it rests on:
      `tested`, `looked_up` or `guessed` (CONTROLLER_DB.md, "Seed").
      - [ ] Frank: settle the 15 places where the defaults disagree (CONTROLLER_DB.md, Default actions, "Where they disagree"). The short of it: bring
        the "By type" table and the game's "Usually: ..." hints to what ships; give the HOTAS One a reset and a throttle hold, and the
        Pocket a throttle hold (its SD has flaps in their place); drop the seed's old Xbox-style pad.
      - [ ] The standard gamepad layout is the reference, as it ships: flight mode on A, flaps on the bumpers, Y the
        parking brake. "By type" still says Gamepad: flight mode on a shoulder button, flaps on d-pad up and down, gear
        on a face button. Make the table and the layout agree, and change the layout only where it is wrong.
      - [ ] List the issues still open in that layout (Frank: some remain). Fix each one, or record it as a known issue.
      - [ ] Every pad in the standard layout starts with the same defaults, or says why not. Switch Pro and Joy-Cons
        follow it by position (CONTROLLERS.md, Switch Pro).
      - [ ] HOTAS One: the flaps. FRANK.md has B3 and B4 for them now; once the owner confirms (a question in "To check"), put them in the seed.
        Then the defaults for its other buttons and the stick's, each a game action in core `AUX_CONTROLS` first, using
        what other simulators do with the same button.
      - [ ] RadioMaster Pocket over Bluetooth on Windows (2026-12-22 audit): the browsers' layout has pitch turned over
        by hand in the local database; the desktop app's and the built-in ones do not. Decide which is right, with the
        radio in hand (a question in "To check"). Neither has SB, so no flight mode switch: move it on the
        controller page.
      - [ ] Quest 3 remotes: the defaults against the xr-standard mapping (see above).
      - [ ] Rudder: the default rudder input for each controller, and the suggestion (see Rudder above).
      - [ ] Defaults on guessed inputs stay marked as guesses until Record confirms them (HOTAS One in Edge or Chrome:
        12 of 22; Emax E8: all of it).
- [ ] Voice commands (Frank, 2026-12-26): the findings are in docs/VOICE_COMMANDS.md. Frank decides
      whether to build them; first the measurements its Performance section lists, on the kPad and in
      the desktop app.
