# To do: Controllers

Part of the to-do list: legend and the other areas in [TODO.md](../TODO.md). Decisions to keep to: [DECISIONS.md](../DECISIONS.md), section Controls. Finished items go to [DONE.md](../others/DONE.md).

- [ ] Controllers (setup, guided calibration for every type, dead zone, switches, built-in
      setups, rigs and suggestions): the known-controller database and maker-name labels are
      built (DONE.md); see docs/CONTROLLERS.md, Gaps for remaining work.
      - [ ] Xbox and other standard gamepads fly at once, with nothing to set up: a default setup
        from the browser's standard layout (docs/CONTROLLERS.md, "Type template").
      - [ ] The guided calibration says nothing when an input already used is moved; the setup's list names
        what uses it (`inUseText`). There a stick on its way back from the step before must not count.
      - [ ] In VR too: power that stays on a remote's stick (`vrStickThrottle` gives half when let go), with `KeptPower`
        (full-size airplanes only).
      - [ ] The controller setup tested with a pretend gamepad: its d-pad as buttons and as a hat
        (the sticks and the guided calibration are played by `pnpm playthrough screen`).
      - [ ] Virtual controllers for tests (Frank, 2026-12-23): devices the system itself sees, so
        the browser's own ids, axis order and mapping are tested. `pnpm playthrough` replaces
        `navigator.getGamepads` and skips them.
            - [ ] ViGEmBus on Frank's Windows PC (a driver: Frank approves the install): a virtual
              Xbox 360 pad, tried first on the `xinput` layout in Firefox. Keep `navigator.webdriver`
              hidden, or the game ignores controllers, and press a button first.
            - [ ] The Pico 2 W (`pnpm virtual-controller`, TOOLS.md) moved over Wi-Fi, to plug it into
              the phones and the Quest.
            - [ ] The Pico as other controllers: the HOTAS One and the Emax E8, from their own report
              descriptors.
            - [ ] Try Linux `uhid` on GitHub's machines, for a check on every push.
      - [ ] Verify on real hardware, each on its own:
            - [ ] Xbox One controller: the guided calibration again after the fixes of 2026-12-15.
            - [ ] RadioMaster Pocket over USB. Its pitch is reversed in the game's built-in setups
              (confirmed by Frank on the radio, 2026-12-24): channel 2 goes up with the stick forward.
              In the controller database it is inverted for USB in Chromium and Electron, and Bluetooth
              in Chromium on Windows. To test, each in its own browser, as they read it differently: USB in
              Firefox, Bluetooth in Electron and on Android (Chromium, Firefox). Steps:
              [to-test/controllers.md](to-test/controllers.md).
            - [ ] `pnpm virtual-controller capture record` on the Pico: only run with a pretend
              controller in the page so far, as the Pico was unplugged.
            - [ ] RadioMaster Pocket over Bluetooth.
            - [ ] HOTAS One over USB.
            - [ ] Switch Pro over Bluetooth.
            - [ ] Joy-Cons over Bluetooth.
            - [ ] Emax E8 over USB.
            - [ ] Emax E8 through Betaflight on a Tinyhawk.
            - [ ] Quest 3 remotes in WebXR.
      - [ ] A setup lost once in Firefox (2026-12-15, cause not proven; storage was not cleared and
            no error was reported). Suspect: the whole profile is one localStorage value, so a
            tab left open on older code can save its own over it. Since PR 60 (2026-12-19) a
            save merges what another tab stored first (`mergeForSave`, core `profileMerge.ts`).
            Close this if it does not happen again.
      - [ ] The generic Xbox-style controller (`xinput-gamepad`, Firefox on Windows) shipped
            straight into shipped.json on 2026-12-18, not from the dev screen.
            - [ ] Confirm its layout in Firefox with a real pad.
            - [ ] Ship it on the dev screen too, or the next `pnpm controllers:export` drops it.
      - [P] Vibration (Frank, 2026-12-22): `input/haptics.ts`, on any controller whose browser offers
            it (`pulse` or `playEffect`); gates, laps, countdowns, crashes, lesson steps, boards moved
            in VR; a switch in Settings. Tried with recorded calls only. Feel it and tune the strengths on:
            - [ ] Quest 3 remotes.
            - [ ] Switch Pro and Joy-Cons over Bluetooth, in Chrome.
      - [ ] Xbox One controller (Frank, 2026-12-22):
            - [ ] Y is the parking brake in Frank's local database only (2026-12-24): players get it
              with the export below.
            - [ ] Export its shipped layout for players (`pnpm controllers:export`; it has Firefox's
              `xinput` name since 2026-12-22), and update the core tests that name `xinput-gamepad`.
      - [ ] Upload an image for each controller.
      - [ ] Show known issues to players. The setup already lists the open ones for the
        controller, browser and system (`openIssues`), but only those marked shipped reach the
        game and none is.
            - [ ] Choose which issues to ship (confirmed ones only).
            - [ ] Word each for players, in every language.
            - [ ] Mark them shipped and export (`pnpm controllers:export`).
      - [ ] Ship the HOTAS One layouts that test well. Its Chromium/Electron layout on Windows
        is tested (all 15 buttons, stick, twist, throttle, rocker, hat).
            - [ ] Test the Edge copy (guessed) with Confirm.
            - [ ] In the owner's copy, before shipping: map the hat twice (its way x and y on
              Axis 10; one channel without a way is left out).
            - [ ] In the owner's copy: place B3 (9), B4 (10), Next (14) and B5 (15) on the
              drawing.
            - [ ] In the owner's copy: fix the short name "Prev (13".
            - [ ] In the owner's copy: make Button 1 a button (trigger means a one-way analog
              axis).
            - [ ] In the owner's copy: check "B2 (4)": its place is on the throttle but it says
              "Stick, thumb".
            - [ ] Axes 4, 5, 7 and 9 moved nothing: check them in the 5/8-axis mode (GUIDE),
              where the rocker separates.
            - [ ] Ship both layouts: `pnpm controllers:export`.
      - [ ] HOTAS One in Firefox: its layout is empty; capture it (Firefox orders the channels
        its own way and names it `044f-b68d-T.Flight Hotas One`).
      - [ ] Rudder from the twist or the rocker (the HOTAS One's 5/8-axis mode separates them):
            - [ ] Let the player pick a pedal-like rocker or the twist.
            - [ ] Suggest the rocker for rudder only when the twist is not mapped.
      - [P] Quest 3 remotes:
            - [ ] Record what they send.
            - [ ] Check it against the xr-standard mapping.
      - [ ] Remaining gaps from CONTROLLERS.md, Gaps (check each against the code first):
            - [ ] Lever stops on a button.
            - [ ] Built-in profiles (`PRODUCTS` only names models).
            - [ ] Type templates.
            - [ ] Community defaults.
            - [ ] Look up a guessed setup by browser and OS (`ControllerProfile.madeOn` is
              already recorded).
            - [ ] Rigs: a setup for controllers used together.
            - [ ] Suggestions from what the controller has, not only per type.
            - [ ] The setup's banner for a guessed setup and the pedals prompt.
- [ ] More controllers from free databases. Done 2026-12-16: names for vague pads from
      SDL_GameControllerDB (CONTROLLER_DB.md, "Names from SDL", with why its button maps and
      three npm projects were left out). The other four, checked in the cloud on 2026-12-23
      (licence from each file's own header; nothing imported yet, because using any of them
      changes what the controller screens show, which needs the controllers lane):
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
- [ ] Functions for HOTAS and flight stick buttons (what the T.Flight HOTAS One's buttons do in
      other simulators; each a game action in core `AUX_CONTROLS`, then a default action in the
      seed):
      - [ ] Give the HOTAS One's two buttons flaps in the seed, once the owner says which.

- [ ] RadioMaster Pocket over Bluetooth on Windows (2026-12-22, audit), with the radio in hand: the
      layout for browsers has pitch turned over by hand in the local database, the desktop app's and
      the built-in ones do not. Which is right for the desktop app: to-test/controllers.md, part 4. And neither has SB, so no flight mode switch: move it
      on the controller page.
