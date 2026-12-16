# Done

Finished items, moved here from [TODO.md](../TODO.md) and kept in its section order.

## Bugs and checks
- [x] "Loading…" over the menu after Fly is tapped, until the flight is up (2026-12-16,
      `inGame.starting`).
- [x] The first preset on slow phones goes down sooner when far too slow (2026-12-16): under
      20 fps for 10 s steps the preset down without waiting the 20 s (`VERY_SLOW_SECONDS`), so
      about 15 s with the settling.
- [x] A better first preset guess when the browser does not tell the memory (2026-12-16): phones
      with a budget graphics chip start on Low (core `gpu.ts`).
- [x] A CI job for what does not need a GPU: tests, type checks, the smoke test (2026-12-16,
      `.github/workflows/check.yml`: `pnpm check --full` on pull requests and by hand, not on
      every push to main).
- [x] Window bands and roofs no longer show through the boundary wall from outside the flying
      area (2026-12-16): the wall has twice their depth bias (`boundary.ts`).

## Flight simulator
- [x] Realistic Tourer flap travel tapers from full to zero between 40 and 55 m/s equivalent airspeed (2026-12-15).
- [x] Realistic airplanes start parked and taxi with rudder steering and manual brakes by default (2026-12-15).
- [x] Realistic airplane ground starts use the engine switch, with a touch start button (2026-12-15).
- [x] Fresh realistic ground starts open a clean full-size checklist without interrupting resume (2026-12-15).
- [x] Free flight realism presets beside assists, with a separate flight-time override (2026-12-15).
- [x] Individual airplane spoilers (2026-12-15). In the first second at idle, full
      deployment adds about 1 m of drop on the Cadet at 13 m/s, 2.4 m on the Kestrel at
      16 m/s and 0.9 m on the Tourer at 40 m/s. Simulation targets, pending pilot feedback.
- [x] Component flight model step 6 (2026-12-15). Verified the shared rotorcraft
      physics interfaces and documented the remaining wind dependency in FLIGHT_MODEL.md.
- [x] Aircraft menu redesign: the start menu's aircraft choice includes the aircraft setup
      screen (`ui/AircraftSetup.vue`).
- [x] In-game menu and Settings (2026-12-14): quick buttons and toasts, redesigned Settings,
      and the Menu button / Esc opening the selection screens over a paused run. Back to the
      current flight, lesson or race and Resume / New choices follow `resumeKind`; Reset
      restarts a lesson or race. B goes back from the selection screens.
- [x] Back button (2026-12-14): it goes back a screen, as Esc does (closes a dialog or a setup,
      opens the menu in flight, back to the flight from the menu), or does nothing; it never
      leaves the game. The page keeps one extra history entry (`platform/backButton.ts`).
- [x] B on a standard gamepad (2026-12-14) goes back from the selection screens to the paused
      flight. Not in flight or in the setups, where its buttons are the player's.
- [x] First-visit graphics guess (2026-12-14): computers with 4 cores or less, or 4 GB of memory
      or less, start at Medium instead of High.
- [x] Controller setup feedback (2026-12-15): saving a setup no longer resets the flight; look
      around, levers and switches have pictures (`ui/AuxDemo.vue`); the guided setup shows the
      way to move with arrowheads; power on a springy stick is half and moves on by itself.
      Controllers app: Seen by players sorted, filtered and grouped by controller, with details;
      a live channel opens its input; layouts added from telemetry say their browser.
- [x] Raw channels mark the assigned inputs (2026-12-13): an outline and, under the value, the
      controls each drives (core `controlsByChannel`); green still means reading other than 0.
- [x] Whoop 75 fitted to the user's own whoop's blackbox; Blender model like theirs (4 mm ducts);
      FPV camera angle per aircraft, with the front ducts in view as on the real one.
- [x] Translations
- [x] Touch controls
- [x] Screen on screen: the radio screen shows the onboard camera in the Ground view.
- [x] On-screen sticks show the controls from any source; stick mode per pilot.
- [x] Graphics presets (low, medium, high) with a first-visit guess and automatic step-down.
- [x] Frame-rate telemetry (`performance` events).
- [x] Test field: 1 km perimeter, trees, hills beyond, distance from the start in the OSD.
- [x] Perimeter: 60 s countdown to fly back inside (30 s out of sight from the ground view),
      then the aircraft is reset. Chase and cockpit views fly as far as the world terrain is
      baked.
- [x] Stall warning on the OSD.
- [x] Saved controllers: copy as text, paste, use for another controller, delete.
- [x] Controls by aircraft (2026-12-13): the controller setup groups switches and levers into
      All aircraft, Drones, Airplanes, Helicopter and Simulator (core `auxGroups.ts`), and one
      input may drive controls of different aircraft, e.g. flaps and turtle mode.
- [x] Tourer: cabin with live instruments, 160 hp piston engine, flaps (F/G keys).
- [x] Assist levels (easy, trainer, sport, acro) for quads and airplanes, picked on the start
      screen or by a flight mode switch once moved; shown on the OSD.
- [x] Whoop 75: the first drone, flown through its FPV camera.
- [x] Controller icon (top right): set up, not set up, none.
- [x] Fast forward 1×, 2×, 4×; telemetry per view with the version each device ran.
- [x] Trees are solid (the share drawn at the scenery detail); controllers named by model,
      setup copied from another controller in the controller dialog.
- [x] Tree collision on airplane wings (2026-12-13): a hard point halfway out each wing
      (`tricycleContacts`), so a trunk between the tip and the fuselage is a crash.
- [x] Drones stuck in walls or the ground (2026-12-13). Reproduced headless, flying drones
      into gates and the town's structures: thin gate parts trapped 5" racers (a post between
      their contact points, points pushed out of opposite sides, a post's top under its beam),
      and a drone on its side sank into the ground. Fixed in core: a point leaves by the face
      it came in by, never into another solid; hard points ten times stiffer; a centre point
      on quads (FLIGHT_MODEL.md, Contacts).
- [x] Whoop crashes less strict (2026-12-13): crash speeds per quad (`QuadSpec.crash`); the
      Whoop 75 survives 10 m/s landings and 12 m/s frame hits, the Racer 5 keeps 6 and 7.
- [x] Restart where the crash happened (asked for 2026-12-13): already a setting, Settings >
      General, "After a crash, restart where it happened". Races keep their track's own rule.
- [x] Controller setup lights up what is used (2026-12-13): in the Controls tab, the row of the
      control whose input is being pressed or moved; in the Raw tab, that input (strongly, for
      a moment after it changes; `ui/movedInputs.ts`).
- [x] Guided calibration with a gamepad (2026-12-15, tried with an Xbox One controller): the
      picture follows a stick both ways, as the way first moved is kept (pushed down, it went up
      again); "It goes the wrong way" turns it round; the player picks what the middle of a stick
      that springs back means for power; See more actions. Look around and trim take both sides
      of a d-pad.
- [x] Crashing into water says so (2026-12-15), in flight, races and lessons.
- [x] Controller setup asks before leaving unsaved changes (2026-12-13): Back, Cancel or Esc
      offer Save and leave, Leave without saving or Keep going, as the guided calibration does.
- [x] Several controllers connected (2026-12-13): the welcome screen lists each with its own
      state and Set up button; the controller setup and the guided calibration's first screen
      can switch to another connected controller.
- [x] Connect screen hint (2026-12-13): a controller that is not found may need a driver or
      another connection, e.g. a Switch Pro over USB on Windows needs Steam's driver.
- [x] Controller setups record where they were made (2026-12-13): each save keeps `madeOn`, the
      coarse browser and OS ("Edge 143 Windows") and the controller as the browser reported it
      (id, mapping, axis and button counts), and exports carry it. The browser does not say USB
      or Bluetooth, but what it reports differs between them (CONTROLLERS.md, Gaps 8).
- [x] Flaps for touch players (2026-12-15): Flaps up and Flaps down buttons between the on-screen
      sticks for airplanes with flaps, a notch per press as the keys (`input/touch.ts`).
- [x] Parking brake in the airplane controls OSD (2026-12-15), as a red line while it is set.
- [x] A view that stays turned (2026-12-15): Settings > General, Flying, "Looking around: the view
      stays turned" (profile `lookStays`, off by default); off, it glides back as before.
- [x] Look modes (2026-12-15): back to the front after 3 s, stays turned, or MSFS-style quick
      views (left, right, back, up while held, back to the front when let go), in Settings >
      General, Flying (core `look.ts`, `lookMode` in the profile).
- [x] Cockpit or outside view (2026-12-15, key Y, `outsideView`): from the cockpit to the outside
      view used last, and back.
- [x] Engine stop and start (2026-12-15, key N, `engineStop`): the motor or engine stops and the
      prop windmills, to practise landing without power.
- [x] Rescue (2026-12-15, Backspace, `rescue`): held, any aircraft flies at the Easy level.
- [x] Battery capacity per aircraft and a flight-time setting (2026-12-15): Settings > General,
      off by default. A whoop lasts about 4 minutes, the racer 3, the 450 about 10, the cadet
      about 25. The tourer burns its 200 L of fuel at about 40 L an hour at full power, shown in
      the flight data; dry, the engine stops.
- [x] Developer debug screen (2026-12-15): `?debug=1` shows position, velocity, attitude, rates,
      sticks, stall, power, rotor and the aux controls in flight (`ui/DebugPanel.vue`).
- [x] Cockpit and onboard views shake in the wing's buffet before the stall (2026-12-15).
- [x] On-screen sticks take the mouse and touch again while a controller is connected
      (2026-12-15): since known controllers fly without setup, a connected radio had made the
      shown sticks display-only.
- [x] Fly with the mouse (2026-12-15): Settings > General, Flying, off by default; the pointer's
      place rolls and pitches, paused while a button is held (core `mouse.ts`, `input/mouse.ts`).
- [x] Flight timer in the flight data (2026-12-15): a Timer field, time flown with the throttle up.
- [x] FPV camera's field of view per aircraft (2026-12-15), in the aircraft setup, 60° to 120°.
- [x] Checklists for the full-size aircraft (2026-12-15, the key left of 1, core `checklists.ts`): before
      take-off to after landing, tickable, with the keys for each step.
- [x] WebXR: Reset view recentres the headset too (2026-12-15).
- [x] Dev server: a change to the render code reloads the page (2026-12-15), instead of
      hot-swapping modules under a running scene ("program is null").
- [x] A standard gamepad's Start (button 9) opens the menu by default (2026-12-15).
- [x] Stick mode moves only radio and gamepad setups (2026-12-15); flight sticks, yokes and
      wheels keep their axes, and the setup says so.
- [x] Rate switch (2026-12-15, `rates`): low/high rates on a controller switch.
- [x] Trim and other centred levers on two buttons in the controller setup (2026-12-15).
- [x] Pairs of buttons for roll, pitch or yaw ramp like keys (2026-12-15).
- [x] A radio switch sent as buttons with none for the middle (2026-12-15).
- [x] Step a switch or the flaps up and down on a hat (2026-12-15).
- [x] Nudge the collective on two buttons (2026-12-15).
- [x] Manifold pressure gauge in the helicopter cabin (2026-12-15).
- [x] Tourer cabin panel (2026-12-15): throttle and mixture knobs, a flap lever and switches.
- [x] Windsock on the town airfield (2026-12-15).
- [x] Controller chip only while a controller is the active input (2026-12-15).
- [x] Keyboard spring throttle for drones (2026-12-15): a Settings switch; the power goes back to half
      when the keys are let go.
- [x] Controller gaps (2026-12-15): nudge a lever from two buttons (the collective), up/down
      stepping on a hat, a radio switch sent as buttons with none for the middle, split pairs of
      buttons ramp like keys and hats.
- [x] Functions for HOTAS and flight stick buttons:
      - [x] Elevator trim (MSFS puts it on the throttle's rocker): `trim`, a centred lever; held
        off centre it moves the trim, centred it stays. Keys I and K. Shown in the airplane
        controls OSD.
      - [x] Trim on two buttons in the controller setup (2026-12-15): Other way, beside Assign.
      - [x] Flaps up and down on two buttons (MSFS: two buttons on the throttle's back): step the
        flaps lever a notch per press, as a split pair of buttons.
      - [x] Look around with the hat (`lookSide`, `lookUp`, core `look.ts`): held, the view turns,
        and 3 s after it is let go it glides back to the front; in the chase view
        the camera goes round and over the aircraft; the ground view still follows the aircraft.
        Keys Z/X and U/J. Three look modes in Settings > General, Flying: back to the front,
        stays turned, or MSFS-style quick views.
      - [x] Recentre the view (`resetView`, key C; MSFS: Reset Cockpit View); changing view and
        resetting recentre too.
      - [x] In WebXR, recentre the headset on `resetView` (untried on a headset).
      - [x] Parking brake toggle, separate from the held wheel brake (MSFS: button A). Key P.
        Shown in the airplane controls OSD.
      - [x] Spoilers or airbrake toggle, for gliders and jets (MSFS: button Y). Key O.
      - [x] Draw the spoilers on the wing: panels stand up 60° on the inner wing (3D models).
      - [x] The in-game menu or pause on MENU, as on a gamepad's Start (`menu`, a press).
      - [x] A standard gamepad's Start (button 9) as the default for `menu` (2026-12-15).
      - [x] Checklist display for full-size aircraft (the key left of 1, core `checklists.ts`).
      - [x] Checklists as training steps (2026-12-16): before the takeoff (Learn to fly a real
        plane) and the first lift-off (real helicopter), core `lessons/checklist.ts`.
- [x] Aircraft setup: a rate switch, low/high rates on a controller switch (2026-12-15, `rates`).

## Trees and vegetation
- [x] Tree draw-call readout: `?debug=1` shows draw calls, instances and triangles per pass
      (`render/treeStats.ts`).
- [x] Cheap wins: a tree view distance on High too, with a fade; trunks to 800 m; shadows
      from near trees only; the radio screen draws near trees only. See TREES.md, Step 2.
- [x] Fair trees: every tree solid on every device; full density near the camera and the
      aircraft, thinning only far away.
- [x] Tree models in tiles × levels of detail, with floating-origin safe shaders (for the
      models; `render/vegetation.ts`).
- [x] Trees solid as drawn (2026-12-15): trunk, thick limbs and leaf clusters, with air between
      them, instead of one cylinder for every species (core `trees.ts`; TREES.md, What is solid).
- [x] First tree model, an oak, end to end (TREES.md Step 3).
- [x] Trees kept off buildings and roads (2026-12-15): built places' trees off their
      `buildings.json` footprints (core `buildingCover`); the world's tree tiles off OSM buildings
      and road corridors from the cached OpenFreeMap tiles (core `treesClearOf`,
      geodata `place/treeClearings.ts`).
- [x] Trees measured on the budget phone, and other phones and laptops (2026-12-15:
      PERFORMANCE.md).
- [x] The tree fade on Low uses a smoother 8 × 8 pattern (2026-12-16, `distanceFade.ts`), for
      every preset.
- [x] The planting, leaf colours and tree file loading moved to `render/vegetation.ts`
      (2026-12-16); the old shapes were gone already.

## Aircraft and modes
- [x] Training progress sync (2026-12-15). Tested a stale second device against memory
      and D1. The retry keeps the first completion, best score, fastest time and awards.
- [x] Floating race poles count a pass above and below them, like a bar past its ends. The
      shared pole/bar/inclined-pole component remains a Race mode follow-up in TODO.md.
- [x] Racer 5 (five-inch, 4S): a second QuadSpec on the same model; open props, built by
      apps/tools/asset-pipeline/models/racer.py.
- [x] Training pursuit: moving 3D orb along a Catmull-Rom spline with adaptive pacing, halo
      progress ring, and ribbon trail (`packages/core/src/training.ts`, `render/training.ts`),
      integrated into `rc-plane-turns`, `fpv-drone-forward`, and `rc-heli-forward`.
- [x] Training telemetry (2026-12-13): `tutorial_start` and `tutorial_finish` (TRAINING.md,
      "Onboarding, progression, achievements & telemetry"), sent when a lesson starts or is
      replayed, and when it ends or is left, replayed or replaced before the end.
- [x] Brakes for airplanes: a wheel brake control (B key, a button, trigger, lever or pedal
      in the controller setup) and an automatic-brakes-at-idle choice in the aircraft setup.
- [x] Turtle mode for drones (flip back over after a crash, as Betaflight does): easy and trainer
      flip a quad lying on its back or side on their own; a `turtle` switch does it with the
      sticks in any level (`quadcopter.ts` turtle). A hard crash still waits for the reset.
- [x] Tips for first-time racers (race menu, loading screen or the results): tilt the drone
      camera up in the settings to fly faster (lower it to fly slower), acro is faster than
      angle or horizon, look at the next gate and not the aircraft, take wide turns into
      poles. Show one at a time; no string in code (all locales).
      Done: on the race results, one per race (`race.tips` in the locales, `ui/raceTips.ts`).
- [x] Race guide past a pole (2026-12-14): at half the pole's drawn height, beside it, not at the
      middle of the height a pass counts up to (three times the pole's).
- [x] Arming without a switch (2026-12-14): with no arm switch set, a drone arms on its own 3 s
      after a reset (props at idle), or when the throttle goes up; once flown, landing with the
      throttle down disarms it until the throttle goes up again (core `AUTO_ARM_SECONDS`). The
      keyboard's arm key (E) works too, even over a controller whose arm switch reads off (a
      radio that is charging): any input that arms the motors arms them (`combineInputs`).
- [x] Race gates without numbers (2026-12-14): in a race the course numbers above the gates are
      gone; the builder still shows them (`setRace(track, start, numbers)`).
- [x] Race loading screen (2026-12-14): the race and its countdown wait behind it until the
      frame rate settles near the start (30 frames in a row under 50 ms, or 8 s at most).
- [x] Track builder (2026-12-14): copy a gate (Ctrl+C) and paste it where the view looks
      (Ctrl+V), in this track or another; moves snap to a 0.5 m grid on the ground (G).
- [x] Race starts (2026-12-13): a new track has one start slot; a track may list several, and
      each pilot gets a free one at random (`race/runner.ts`, `slotOf`). Test flying from a slot
      in the track builder keeps that slot alone.
- [x] Spoiler strength per airplane (2026-12-15): `AirplaneSpec.spoilers` (lift spoiled, drag
      added); missing, the shared defaults.
- [x] The 450's rate overshoot (2026-12-15): a snapped stick in rate mode overshot 250°/s to
      about 318; a flybarless rate mode now eases the asked rate in, and it settles at 250 with
      no overshoot (core test). The full-size keeps its answer.
- [x] Ground view zoom (2026-12-15): the narrowest view narrows with the aircraft's size, so a
      whoop still fills about a tenth of the height 30 m out.
- [x] Views per aircraft (2026-12-15): the RC helicopter has ground, chase and onboard; the
      full-size one cockpit, chase and onboard (`AirplaneLook.views`).
- [x] Helicopter twist grip (2026-12-15, `twistGrip`): with the governor off (the full-size in
      Acro), held one way it rolls the throttle on or off the correlator's and stays there.
- [x] Drone ground effect and prop wash (2026-12-15): props close over the ground push up to
      about 15% harder (Cheeseman and Bennett), and sinking straight down into their own wash
      wobbles the frame. Both estimates.
- [x] Airplanes on Easy don't dive near the ground (2026-12-15): below 15 m the steepest
      nose-down eases to a 5° glide by 3 m.
- [x] Radio screen (2026-12-15): an airplane's telemetry along its bottom as EdgeTX shows it
      (pack volts and current, height, ground speed, timer), and analog snow over the video
      from 250 m out, mostly snow by 900 m.
- [x] Track builder (2026-12-15): drag a step in the course list onto another to move it there;
      a check for start slots floating above the ground or sunk into it.
- [x] Tourer cabin (2026-12-15): a turn coordinator, a magnetic compass on the glare shield, a
      fuel gauge, rudder pedals moving with the rudder, the pilot's seat and a rear bench,
      window frames, door panels with armrests and handles, carpet and a headliner.
- [x] Helicopter cabin (2026-12-15): a cyclic stick leaning with the rotor disc, a collective
      lever, and a dual engine and rotor tachometer, in place of the airplane's yoke and
      tachometer. A manifold pressure gauge is still to do.
- [x] Spoiler panels drawn on the wing (2026-12-15): they stand up 60° when the spoilers are up.
- [x] Radio screen gimbals (2026-12-15): the radio's two sticks move with the controls flown,
      in the pilot's stick mode.
- [x] Marshfield hangar doors (2026-12-15): hangars from footprints face their door to the
      nearest runway, taxiway or apron.
- [x] Already in, found while checking (2026-12-15): the 3D models' moving surfaces and prop
      from the mixer, and a prop disc when spinning (`render/movingParts.ts`), the tourer's
      included.
- [x] Tourer cockpit: a modelled panel (2026-12-15): throttle and mixture knobs, flap lever,
      master, avionics and magneto switches (the switches don't move yet: TODO.md).
- [x] A manifold pressure gauge in the helicopter cabin (2026-12-15).
- [x] Track builder: multi-select (2026-12-16): Shift+click, Ctrl+A; move, turn, delete.
- [x] The mission runner and its first trigger events (2026-12-16): core `mission/`, a versioned
      format with takeoff, landing, zone and gate triggers; nothing plays it yet (TODO.md).

## Screen and settings
- [x] Unassigned standard gamepad B opens the flight menu (2026-12-15).
- [x] The scenery's shadows reach farther (2026-12-15, `sceneryShade.ts`): trees' to 1 km and
      buildings' to at least 2 km (they were 400 m), from three kept maps that fade into each
      other. Same script time a frame; GPU 0.2 ms more; drawing a map again 1 to 2 ms. The maps
      no longer have Babylon's unused colour picture: about 120 MB in place of 320.
- [x] Tools in place of work by hand (2026-12-15, TOOLS.md): `pnpm check`, `ship`, `shot`, `prof`,
      `stats` and `bench --results`.
- [x] The most common error in the telemetry, "reading 'program'" of null (2026-12-15): the
      aircraft menu's preview was closed while its model was still being built. It lets that end
      first now (`preview.ts`).
- [x] The full-size cabins' still parts are one mesh per material (2026-12-15, `cabin.ts`):
      148 to 117 draw calls in the tourer's on Low.
- [x] Performance tests (2026-12-15, PERFORMANCE.md): `pnpm bench` runs fixed scenes and fails
      when draw calls, triangles, shadow maps redrawn or texture memory grow from the baseline;
      `--against` compares the times and pictures of two commits; `--serve` runs it on a phone or
      headset. The dev server keeps a log of stutters and shows what a frame costs.
- [x] The lessons' glow was drawn in every flight on Medium and High (2026-12-15), nothing in it:
      only with a marker or callout to show now. Chase view, High, 4 times
      slower CPU: 23.0 to 19.8 ms of script a frame.
- [x] The scenery's shadows are drawn once and kept (2026-12-15, `sceneryShade.ts`), in place of
      cascades every frame: one map of the 500 m round the camera, drawn again after 100 m or when
      the trees, buildings, sun or season change (about 1 ms). Not baked into ground tiles: this
      way walls and roofs are shaded too, and new trees or scenery need nothing made beforehand.
      High, 4 times slower CPU: 38 to 24 ms of script a frame, 24 to 37 fps; GPU 18.6 to 3.3 ms.
- [x] The frame rate shown is the average frame time's (2026-12-15); it read high when frames were
      uneven.
- [x] Automatic graphics preset on a device held at 30 fps, such as a phone in low-power mode
      (2026-12-15): when lowering it leaves the rate at 30, it goes back up and stays (core
      `heldAt30`). The 5 s after a change, while the scenery is built again, do not count.
- [x] High preset's shadows (2026-12-15): houses cast in the near cascades only, as trees do, and
      hidden tree tiles are left out of them; the radio's video leaves out houses past 600 m. On a
      4 times slower CPU: 52 to 42 ms of script a frame, 19 to 23 fps.
- [x] Shimmering 5 cm paving texture: closed (2026-12-15), no map uses one any more. Runways are
      drawn with mipmaps and the sharpest ground photo is 29 cm a pixel.
- [x] Marshfield's building list is fetched, not in the bundle (2026-12-15,
      `FieldMap.buildingsFile`): the script that starts the game is 280 KB smaller.
- [x] The view goes back to the front by itself 3 s after looking around (2026-12-15); Reset view
      (C) still does it at once. Cabins and cockpits are closed below the windows.
- [x] Ground view performance (2026-12-15): the radio screen's video refilled a mesh list Babylon
      watches, so every material in the scene was prepared again each frame, and it drew what its
      camera could not see. Desktop, High: 21.7 to 7.4 ms of script a frame. On a 4 times slower
      CPU: Low 28 to 60 fps, Medium 13 to 36. The screen's display camera no longer looks through
      the whole scene either, and house tiles out of reach are skipped as the trees' are.
- [x] Keys in the Controls settings (2026-12-14): grouped as in the controller setup (Sticks, All
      aircraft, Drones, Airplanes, Helicopter, Simulator; core `KEY_GROUPS`), with new keys that
      flip a switch: arm motors (E), turtle mode (Q), landing gear (L), throttle hold (H). Until
      pressed, a key leaves its switch unset. A saved key that already holds a new default
      leaves the new action with no key ("None").
- [x] Builder: Ctrl and drag on the arrows (or ring) or on the picked gate or slot turns it, left
      and right, in 15° steps; with Shift, freely (2026-12-14).
- [x] OSD layouts per kind of aircraft (2026-12-14): airplanes, helicopters and drones each keep
      their own layout and sizes; the layout editor shows which kind it lays out and can switch
      to another. A layout saved before this became each kind's own.
- [x] OSD for airplanes (2026-12-14): an "Airplane controls" element with the throttle lever,
      the rudder pedals, and the yoke (aircraft flown from a cabin) or the stick. Off by default;
      airplanes only.
- [x] Drone OSD like Betaflight's default (2026-12-14, the user's notes of 2026-12-13 and
      2026-12-14): drones get their own horizon in place of the attitude indicator. Artificial
      horizon (to ±20° pitch, ±40° roll), sidebars, crosshair, battery volts, flight mode (ANGL,
      HOR, ACRO), fly timer, and blinking CRASH FLIP (turtle mode) and LOW BATTERY warnings, in
      white with a black outline. Drawn on a canvas (`osd/droneOsd.ts`) so WebXR can reuse it;
      wider in landscape and narrower in portrait; placed and sized in the layout editor.
- [x] Battery and motor in the flight data (2026-12-14): battery volts and charge (orange under
      20 %), current and rpm, for aircraft whose model has them. Battery on by default.
- [x] Layout editor (2026-12-14): Exit leaves without saving and asks first when something
      changed (Esc too); tap an element to set its size in the editor's box. The Size card left
      Settings > OSD.
- [x] Race info as an OSD element (2026-12-14): the clock, lap, gate and lap times, above the left
      on-screen stick by default (bottom left without them), movable and sizable in the layout
      editor, and can be turned off in Settings > OSD. The countdown and the missed-gate warning
      stay in the middle.
- [x] Hide unreleased features (modes, aircraft, maps) in release builds; show them in dev.
- [x] Crash view circles the aircraft (2026-12-13): the chase camera shown after a crash goes
      slowly round it until the reset.
- [x] Radio screen shows a drone's FPV camera (2026-12-13), not the small view from above it.
- [x] OSD sizes (2026-12-13): each element can be drawn from 50 % to 300 % (Settings > OSD,
      Size), growing from its corner or edge; the radio screen's video follows its size.
- [x] Race guide from the pilot's own start slot (2026-12-13), on tracks with several slots.
- [x] "Don't show this again" on the welcome screen is saved (`showWelcome` in the profile).
- [x] Drone OSD craft name (2026-12-15): the aircraft's name in capitals on the top row, as
      Betaflight's default OSD shows it.
- [x] Drone OSD against Betaflight's default (2026-12-15): it had the sidebars, warnings and
      timer; current draw and mAh drawn added.
- [x] Welcome screen wording of its own on a VR headset and on an iPhone (2026-12-15).
- [x] Sounds (2026-12-15): a piston engine's own tone (a darker square wave), wheels rolling on
      the ground (low noise growing with ground speed, not for drones or skids), and a soft tick
      when a menu button is pressed.
- [x] Sounds (2026-12-15): a wing's buffet just before the stall, a helicopter's blade slap
      (descending or flaring at moderate speed), and the flap motor's whine when the flaps move.

## Controller database
- [x] Browser and controller quirks from the owner's tests recorded as known issues (checked
      2026-12-15); nothing to fix on our side: Pocket over USB-C in Edge
      (`pocket-edge-usb-switches`) and over Bluetooth (`pocket-ble-eight-channels`,
      `pocket-ble-firefox-android`, `pocket-ble-chrome-android`), Switch Pro over Bluetooth in
      Firefox (`firefox-switch-pro-bluetooth`), no yaw in Firefox on the Samsung S21 Ultra
      (`firefox-android-axes`).
- [x] Shared controller data model in `packages/core`: source and status on facts, validation,
      stable ids, browser/platform detection, layout matching, action mapping, SVG drawings and
      tests.
- [x] Server database in `apps/server`: D1 and memory stores, checked record and image routes,
      protected owner facts, shipped defaults, telemetry view and tests.
- [x] Looked-up controller seed and dev-screen import, covering the listed radios, gamepads and
      Quest remotes without overwriting owner edits.
- [x] Dedicated dev manager in `apps/tools/controller`: controller list and detail editing, images,
      telemetry, capture and mapping, known issues, shipping layouts, gamepad navigation and
      localized UI. Implementation landed in the recent controller-manager commits; testing
      each physical controller remains in TODO.md.
- [x] Runtime defaults: export shipped layouts with `pnpm controllers:export`, match known
      controllers and ask players to check uncertain mappings, show maker input names and
      applicable known issues.
- [x] Quest 3 WebXR input path and basic VR test: each hand remote is an input source, the
      Ground-view test flies with them and shows a raw-channel board. Secure development access
      options are documented in CONTROLLER_DB.md. Capturing real hardware and completing
      in-VR mapping remain in TODO.md.

## Decide early
- [x] **Slow-device timing**, closed for now (2026-12-15). Flown for a while, the sim always ran
      at 1.00× real time, and the check itself is right: slowed on purpose to 1.3 fps it read
      0.13×, as the 0.1 s frame cap gives. It only falls behind below 10 fps. Whether such runs
      count (accept, flag or exclude) is to be decided with online leaderboards.
- [x] **Input sources as a list.** `input/sources.ts`.
- [x] **More than four controls.** `Controls.aux` (collective, flaps, gear, flight mode, arm).
- [x] **Assist modes as a layer.** Core `assist.ts` (easy, trainer, sport, acro), flown by a
      quad's flight controller (`quadcopter.ts`) and an airplane's stabiliser (`stabiliser.ts`).
- [x] **Terrain in parts (streaming), part done.** Floating origin for the renderer, world
      tiles on a global grid streamed around the camera, physics on them (TERRAIN.md).
- [x] **Game rules outside the UI.** Core `session.ts` (`FlightSession`) owns the clock, the
      field and the crash and perimeter resets. New rules (missions, races) go there or beside
      it, never in Vue. Each UI only shows state and sends commands.

## Geodata
- [x] Made `data/index.sqlite` (`sources` table + `usable_imagery`/`needs_work` views) the single
      runtime source of truth, removed duplicate `catalog/imagery_sources*` CSV/schema files,
      verified licences for FAA NASR, MassGIS 2023/2025, Colorado, AWS Terrain Tiles, Poland GUGiK,
      NRW DOP, Ontario OGL, and NSW Spatial Services, verified MassGIS 2025 live up to z20, and
      renamed `data/tiles/README_FOR_CLAUDE_CODE.md` to `data/tiles/README.md`.
- [x] Merged `data/tile-fetcher` and `geodata` into one TypeScript project: unified
      `data/index.sqlite` syncing tile download jobs into `assets`, OurAirports global search
      enriched with FAA NASR runways in the Web UI, and no-op `index.json` diff avoidance.
- [x] FAA NASR 28-day cycle indexer (`pnpm airports`) and R*Tree CLI search (`pnpm places`).
- [x] Zero-extra-dependency local Node server + Leaflet UI for airport search, source coverage
      probing, tile-grid footprint selection, size estimation, and resumable tile downloads with
      `manifest.json`, `tiles.jsonl`, `missing.jsonl`, and `ATTRIBUTION.txt`.
- [x] Dynamic port fallback when `8787` is already in use, plus `start.bat` (`--open`) opening the
      actual bound port.
- [x] Image magic-byte sniffing (`sniffImageType`) so sources returning `application/octet-stream`
      (like MassGIS ArcGIS tiles) preview, probe, estimate, and download properly.
- [x] Blank solid-color JPEG detection (`isBlankTile` via scan-data entropy) so out-of-coverage
      WMS white tiles aren't misreported as imagery.
- [x] Region bounding-box geofencing across probes, tile previews (with Leaflet `bounds`),
      estimates, and downloads, plus optional `sample_bbox` override support.
- [x] Hover tooltips across controls, labels, policy/coverage badges, and job stats.
- [x] Automatic live reload (`node --watch` + `/api/live` SSE) for `src/server.ts`,
      `public/index.html`, and `data/index.sqlite` without opening duplicate browser tabs.
- [x] Make `apps/web` load `place.json` (starting with KGHG) so the sim and geodata share one real
      format (`packages/core/src/place.ts`), replacing hard-coded map definitions over time.
- [x] Add Vite dev proxy from `apps/web` (`/places-dev/*` / `/places/*`) to `apps/tools/geodata` + an
      intuitive **Build Place** workflow and button in geodata's UI (draft → live test in sim
      without hand-copying files, plus Sync to app for bundled airports).
- [x] Add procedural runway overlays in `apps/web` driven by `place.json`'s `runways` array
      (crisp asphalt/concrete texture, markings, numbers, thresholds) rendered over the flattened
      terrain rather than baked into aerial imagery.
- [x] Add `places/index.json` catalog merge in `apps/web` (bundled + remote override when
      `remote.version > bundled.version`, cached locally with LRU eviction) and enforce the
      licence gate in `apps/tools/geodata` (filter out non-recommended sources by default, keeping them
      available via toggle for reference/future licensing; block non-commercial/unverified sources
      from bundling or publishing).
- [x] Stream imagery on world terrain tiles (two-tier ground, Web Mercator `z/x/y` tiles): add
      UVs and `tiles/imagery/<z>/<x>/<y>.jpg` streaming (with parent-tile fallback and Cache API /
      LRU reuse) to `apps/web/src/render/worldTerrain.ts` (plus `worldBase` blending beneath
      `groundMaterial.ts` so the 2.5–7.2 km band is textured seamlessly), and bake matching
      `z9–z13` (512 px from `z+1`) imagery tiles in `apps/tools/geodata` from open regional orthophotos
      (MassGIS, US NAIP, etc.) with global EOX Sentinel-2 cloudless 2016 (CC BY 4.0) fallback.
- [x] Distant trees on the shared `worldTiles` `z/x/y` grid (`packages/core/src/worldTrees.ts`
      `FLWT` v1 `z14` tiles with normalized tile coordinates and per-tile local origins for
      float32 precision under floating origin; baked in `apps/tools/geodata` via `world-trees` /
      `build-place --world`, streamed in `apps/web/src/render/worldTrees.ts` as single-draw-call
      impostors per tile). Global 10 m trees & water now work everywhere via ESA WorldCover 2021
      AWS S3 COG Range reader (`apps/tools/geodata/src/place/esaWorldCover.ts`, CC BY 4.0) alongside
      Massachusetts 1 m C-CAP.
- [x] Shipped / sync status tracking in geodata: compares each built place in `data/places/`
      against the bundled copy in `apps/web/public/places/` (version, builder version, file
      hashes, and `index.json`), surfacing `Bundled ✓`, `Needs sync`, or `Draft only` on map
      tooltips and the POI detail panel. *(Later: also compare against remote prod R2 `index.json`
      once prod hosting exists.)*
- [x] Batch rebuild & sync-all in geodata: **Built Places** panel (`Rebuild outdated (N)`,
      `Rebuild all`, `Sync needed / Sync all`, Stop button, auto-sync shippable toggle, live
      progress bar + log) and CLI `pnpm --filter geodata rebuild-places [--outdated] [--world]
      [--sync]` (`apps/tools/geodata/src/rebuildPlaces.ts`).
- [x] Airport lookup for all airports (Phase 1): `StartMenu.vue` searches supported/bundled/online
      POIs (`filterPlaces`) and worldwide OurAirports + FAA NASR airports (`PLACES_BASE_URL/airports`),
      spawning immediately on procedural runways via `fieldMapFromAirport()` + streamed world tiles
      when no built POI package exists; geodata also supports building worldwide airports via
      OurAirports `runways.csv` + US NAIP / EOX Sentinel-2 defaults.
- [x] Global coarse world fallback (`z3` bundled + `z6` server) & dynamic on-demand tile baking:
      `worldTerrain.ts` keeps `WORLD_TILES.minZoom = 9` and synthesizes missing `z9` terrain chunks
      (`sampleSubChunk`) and cropped imagery UVs from `COARSE_ZOOMS = [6, 3]`; `pnpm --filter geodata
      world-global` bakes global `z3` (~1.2 MB bundled in `apps/web/public/tiles/`) and `z6` (4,096
      tiles for server/R2). On cache miss in dev (`apps/tools/geodata/src/place/onDemandTiles.ts`),
      `/places/tiles/{terrain,imagery,trees,buildings}/` dynamically bakes and caches `z9–z13`
      terrain (AWS Terrarium), `z9–z13` imagery (MassGIS / US NAIP / EOX Sentinel-2), `z14` trees
      (ESA WorldCover 10 m), and `z14` 3D buildings (`FLWB` v1 from OpenFreeMap MVT with real
      heights, streamed in `apps/web/src/render/worldBuildings.ts`) on the fly for any airport on
      Earth. *(Next: replicate this write-through tile cache in prod behind R2/CDN, review ODbL
      compliance or add a public-domain/CC-BY building source for prod bundling, and host the
      airport search index.)*
- [x] Per-source `sample_bbox` overrides in `sources` (checked 2026-12-15): already a column in
      `data/index.sqlite` and a field of a source (`apps/tools/geodata/src/db.ts`, `sources.ts`).
- [x] Add sources and edit their verification date, licence notes and bounding boxes from the
      admin UI (2026-12-15), with checks on each field.
- [x] Test a source's endpoint from its editor (2026-12-15).
- [x] Coverage layer on the map (2026-12-15): job areas with their zoom range and m/px, and built
      places.
- [x] Archive a built place from the Places manager (2026-12-15).

## Accounts and online
- [x] Owner dashboard in controller manager → Telemetry. Per-view costs use the latest 500 performance events, grouped by browser, CPU cores, memory, GPU, preset and version (2026-12-15).
- [x] Owner telemetry report counts flight starts by aircraft and assist level (2026-12-15).
- [x] Owner telemetry report groups errors by code and version without raw messages (2026-12-15).
- [x] Controller manager Telemetry tab shows installs and saved layouts by controller key (2026-12-15).
- [x] Account policy decisions (2026-12-15). Agreed on explicit linking, canonical names,
      moderation and rename rules, profile scope, sign-out, platform sign-in and guest access.
      [TODO](../TODO.md#accounts-and-online) tracks implementation, mail setup and launch review.
- [x] P1 linking (2026-12-15). Disabled implicit Google linking and added English and Spanish
      collision guidance in Settings. Tested verified-email rejection, explicit linking,
      returning sign-in and preserved identity with a simulated Google provider.
- [x] P1 unlinking (2026-12-15). Send the internal account ID. Tested Steam account switching
      during linking, successful unlink and refusal to remove the last method against SQLite.

- [x] P2 profile scope. Kept graphics and flight local, partitioned touch and OSD by form
      factor, scoped gamepad calibrations by platform and reported connection, and made
      telemetry opt-out win conflicts. Preserved legacy layouts and model-only calibrations.
- [x] P2 shared devices. Clear the profile, sync cache, ghosts and linked install ID on
      sign-out or account switch. Tested conflict retries, offline edits, a delayed download
      after sign-out and an upload completing after another player signed in.

- [x] P3 public names. Shared English and Spanish moderation, reserved names and look-alike
      checks, registration fallback and localized feedback. Tested direct API validation.
- [x] P3 handle changes. Enforced atomic cooldowns and old-handle holds for 30 days in
      memory and D1. Tested clearing, unchanged handles, rollback, concurrent claims and
      exact expiry. Applied migration 0008 to an isolated local Wrangler database.

- [x] P4 registration. Added self-declared US and EU eligibility checks to account creation,
      guest fallback, and English and Spanish registration and telemetry notices. Tested
      email, simulated Google and Steam, and silent return for an existing Steam account.
- [x] P4 lifecycle. Added scheduling, cancellation, a seven-day default grace period, daily
      purge and a deadline in JSON exports. Tested both stores, cancellation boundaries,
      recent-session checks and export fields. Verified migration 0009 in isolated local D1.

- [x] P5 web preparation. Added Resend and Postmark senders, localized password reset,
      local OAuth callback routing, ignored Worker secret files and named staging and
      production templates. Verified local terminal OTP, export, deletion scheduling and
      cancellation, sign-out and Google redirect generation. Both remote targets passed
      dry runs with placeholder settings. Live integrations remain in TODO.

- [x] Server: better-auth in `apps/server`.
      - [x] Add better-auth (`better-auth/minimal`) with a D1 database adapter (`src/d1/authStore.ts`),
        kept behind the `Stores` seam (`src/stores/auth.ts`) so a move to Node/Postgres only swaps
        the adapter.
      - [x] Plain SQL migrations (`0005_auth.sql`, `0007_handles.sql`) for its tables (users +
        unique `handle`, sessions, linked accounts, verification codes), matching better-auth's schema.
      - [x] Mount its routes under `/v1/auth/*` in Hono (updated from `/api/auth/*`: Vite strips
        `/api` in dev so `/api/v1/auth/*` reaches it, matching every other `/v1/*` route and CORS).
      - [x] Make sure no IP address or full user agent reaches the database (`disableIpTracking`,
        session create hook, and D1 adapter sanitization; verified by tests).
      - [x] Rate limits on auth writes and Steam OpenID routes (`AUTH_RATE_LIMITER` in
        `wrangler.jsonc`, `allowAuthRequest` in `AppDeps`).
      - [x] Server tests for auth, email OTP + optional password, unique `@handle`, Google OAuth URL,
        Steam OpenID/linking/ticket, privacy, and rate limits (`apps/server/test/*.test.ts`).
      - [x] Document local setup (secrets, `.dev.vars`, routes, tests) in `apps/server/README.md`.
- [x] Email sign-in on the server: `emailOTP` 6-digit hashed codes, optional password via
      `POST /v1/account/password` & `change-password`, non-email default display name, server
      tests.
- [x] Resend and Postmark adapters with local terminal fallback. Password reset uses a
      single-use code. Remaining live checks are in the P5 staging checklist (TODO.md).
- [x] Mail wording in every locale (`en`, `es` in `apps/server/src/email.ts`).
- [x] A sign-in form in Settings > Account (`AccountPanel.vue`: OTP + optional password); the
      on-screen keyboard for controller-only entry is still in TODO.md.
- [x] Google sign-in flow in the web game (`startGoogleAuth` in `platform/account.ts`, redirects
      back to the current URL).
- [x] Steam sign-in on the web: Steam offers OpenID 2.0, not OAuth, and better-auth has no
      Steam provider (`src/steamPlugin.ts` + `AccountPanel.vue`).
      - [x] A small better-auth plugin (`/v1/auth/steam/start` and `/callback`): redirect to
        Steam with CSRF state cookie, verify with `check_authentication`, read the SteamID,
        and support explicit `?link=1` linking while signed in.
      - [x] Fetch the persona name and avatar with the Steam Web API (`GetPlayerSummaries`,
        `STEAM_WEB_API_KEY` secret); fallback placeholder email `steam-<id>@steam.invalid`.
- [x] Steam desktop ticket verified on the server with the Steam Web API
      (`AuthenticateUserTicket`, `POST /v1/auth/steam/ticket`); signs in to, or creates, the
      account for that SteamID.
- [x] Account screen in Settings (`AccountPanel.vue`, `en` + `es` locales):
      - [x] Sign in (email OTP, optional password, Google, Steam), sign out, and who is signed in.
      - [x] Linked sign-in methods: link and unlink Google and Steam, optional password (never
        unlink the last one; enforced both in UI and server-side via `allowUnlinkingAll: false`).
      - [x] Display name and unique `@handle` (`@f-light/core/account`, live availability check,
        `PATCH /v1/account/identity`).
      - [x] Schedule or cancel deletion (`POST /v1/account/deletion`), and export my data (`GET /v1/account/export`
        downloading `f-light-account.json`).
- [x] Profile sync: implement `ProfileStore` against the server (core `profile.ts` +
      `profileMerge.ts`; `platform/syncProfileStore.ts`):
      - [x] Server: get and save a profile per account (`GET`/`PUT /v1/profile`, `0006_profiles.sql`,
        `src/stores/profiles.ts`, `src/d1/profileStore.ts`), with `version`, `updatedAt`, and
        optimistic concurrency (`expectedUpdatedAt` → `409 conflict` with server `current`).
      - [x] Web: `syncingProfileStore` keeps the local profile, syncs on start, on sign-in,
        1.5 s after edits, and when returning online (`window.online`).
      - [x] Conflicts and guest first-sign-in merge through `mergeProfile` (`packages/core/src/profileMerge.ts`:
        monotonic `mergeProgress`, 3-way key-wise `controllers`/`setups`, 3-way field-wise preferences;
        see [profile scope](ACCOUNTS.md#profile-sync)).
      - [x] Error reporting for sync (`reportError` with `code: 'profile_sync'`).
- [x] Telemetry install id linked to the account on sign-in: server endpoint
      (`POST /v1/account/install`) and client call on sign-in / telemetry opt-in (privacy policy
      wording is in TODO.md).
